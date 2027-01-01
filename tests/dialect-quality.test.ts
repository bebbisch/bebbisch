import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	checkBsToDeOutput,
	checkDialectOutput,
	formatBsToDeRetryInstruction,
	formatDialectRetryInstruction
} from '../src/lib/shared/dialectCheck.ts';
import { bestChrF, computeChrF, isExactMatch } from '../src/lib/shared/evalMetrics.ts';
import { isHeading, repairHeadingForms } from '../src/lib/shared/lexicon.ts';
import { appendEntryToGoldenEval, toGoldenEvalRecord } from '../src/lib/server/evalSync.ts';

test('dialectCheck: catches forbidden non-Basel forms in both modern and traditional styles', () => {
	const badBoth = [
		['Das gaht nöd.', ['gaht', 'nöd']],
		['Mir händ kei Zyt zum stah.', ['händ', 'stah']],
		['Häsch ihm das chönne säge?', ['Häsch', 'säge']]
	] as const;

	for (const style of ['modern', 'traditional'] as const) {
		for (const [text, expectedFounds] of badBoth) {
			const res = checkDialectOutput(text, style);
			assert.equal(res.ok, false, `Expected failure for "${text}" (${style})`);
			for (const f of expectedFounds) {
				assert.ok(
					res.violations.some((v) => v.found.toLowerCase() === f.toLowerCase()),
					`Expected "${f}" to be flagged in "${text}" (${style}), got: ${JSON.stringify(res.violations)}`
				);
			}
		}
		// Zurich -nd plural forms forbidden in both styles
		const zurichPlurals = checkDialectOutput('Mir müend goh, wänd ihr gönd und stönd?', style);
		assert.equal(zurichPlurals.ok, false);
		assert.ok(zurichPlurals.violations.some((v) => v.ruleId === 'forbid-mueend'));
		assert.ok(zurichPlurals.violations.some((v) => v.ruleId === 'forbid-waend'));
		assert.ok(zurichPlurals.violations.some((v) => v.ruleId === 'forbid-goend'));
		assert.ok(zurichPlurals.violations.some((v) => v.ruleId === 'forbid-stoend'));
	}
});

test('dialectCheck: does not flag German noun Säge when present in source', () => {
	const res = checkDialectOutput('Gib mr bitte d Säge.', 'modern', 'Gib mir bitte die Säge.');
	assert.equal(res.ok, true);
});

test('dialectCheck: catches traditional-only violations and allows modern forms in modern style', () => {
	const tradCases = [
		{
			src: 'Er hat gesagt, dass er nicht kommen kann.',
			out: 'Är het gsait, dass är nit cho cha.',
			expectRules: ['trad-cho', 'trad-cha']
		},
		{
			src: 'Ich weiss nicht, ob ich morgen Zeit habe.',
			out: 'Ych weiss nid, ob ich morn Zytt ha.',
			expectRules: ['trad-mixed-ych-ich']
		},
		{
			src: 'Ich habe keine Lust, heute zu arbeiten.',
			out: 'Ych ha kei Luscht, hyt z schaffe.',
			expectRules: ['trad-kei']
		},
		{
			src: 'Das Kind kauft Kuchen.',
			out: 'S Chind chauft Chueche.',
			expectRules: ['trad-k-chind', 'trad-k-chaufe', 'trad-k-chueche']
		},
		{
			src: 'Sie sind noch nicht zurückgekommen und haben nichts gekauft.',
			out: 'Si sinn nonig zruggcho und hän nyt gchauft.',
			expectRules: ['trad-cho', 'trad-k-chaufe']
		}
	];

	for (const c of tradCases) {
		const res = checkDialectOutput(c.out, 'traditional', c.src);
		assert.equal(res.ok, false, `Expected traditional violation for "${c.out}"`);
		for (const ruleId of c.expectRules) {
			assert.ok(
				res.violations.some((v) => v.ruleId === ruleId),
				`Expected rule ${ruleId} in "${c.out}", got ${res.violations.map((v) => v.ruleId).join(', ')}`
			);
		}
	}

	// Modern style should accept valid modern forms (nid, kei, cho, cha, Chind, Chueche)
	assert.equal(
		checkDialectOutput('Är het gsait, dass är nid cho cha.', 'modern').ok,
		true
	);
	assert.equal(
		checkDialectOutput('Ich ha kei Luscht, hüt z schaffe.', 'modern').ok,
		true
	);
	assert.equal(
		checkDialectOutput('S Chind chauft Chääs und Chueche.', 'modern').ok,
		true
	);
});

test('dialectCheck: catches context-aware traps reported in evaluation table', () => {
	const r1 = checkDialectOutput(
		'Myr hän geschter an d Fasnacht gange.',
		'traditional',
		'Wir sind gestern an die Fasnacht gegangen.'
	);
	assert.equal(r1.ok, false);
	assert.ok(r1.violations.some((v) => v.ruleId === 'ctx-perfekt-sein-gange'));

	const r2 = checkDialectOutput(
		'Myyni Grossmuetter het mr es Stugg Chueche gäge.',
		'traditional',
		'Meine Grossmutter hat mir ein Stück Kuchen gegeben.'
	);
	assert.equal(r2.ok, false);
	assert.ok(r2.violations.some((v) => v.ruleId === 'ctx-gegeben-gaege'));
	assert.ok(r2.violations.some((v) => v.ruleId === 'trad-stueck-stigg'));
	assert.ok(r2.violations.some((v) => v.ruleId === 'trad-k-chueche'));

	const r3 = checkDialectOutput(
		'Myr go am Samschtig mit em Dram noch Rieh.',
		'traditional',
		'Wir gehen am Samstag mit dem Tram nach Riehen.'
	);
	assert.equal(r3.ok, false);
	assert.ok(r3.violations.some((v) => v.ruleId === 'ctx-wir-gehen'));
	assert.ok(r3.violations.some((v) => v.ruleId === 'ctx-riehen'));

	const retryMsg = formatDialectRetryInstruction(r3.violations);
	assert.match(retryMsg, /Verwende «myr geen» statt «Myr go»/);
	assert.match(retryMsg, /Verwende «Rieche» statt «Rieh»/);
});

test('evalMetrics: exact match and chrF scoring behave accurately', () => {
	assert.equal(computeChrF('Myr sinn gange.', 'Myr sinn gange.'), 100);
	assert.equal(computeChrF('abc', 'xyz'), 0);
	const partial = computeChrF('Myr sinn geschter gange.', 'Myr sinn geschter an d Fasnacht gange.');
	assert.ok(partial > 30 && partial < 90, `Unexpected partial chrF: ${partial}`);

	assert.equal(
		isExactMatch('Är het gsait, dass är nit koo ka!', [
			'Är het gsait, ass är nit koo kaa.',
			'Är het gsait, dass är nit koo ka.'
		]),
		true
	);
	assert.equal(
		bestChrF('Är het gsait, dass är nit koo ka.', [
			'Är het gsait, ass är nit koo kaa.',
			'Är het gsait, dass är nit koo ka.'
		]),
		100
	);
});

test('golden eval dataset (60 cases) and curated + expanded datasets pass dialectCheck and integrity checks', async () => {
	const norm = (s: string) =>
		s
			.toLowerCase()
			.replace(/[.,!?;:"'„“‚‘()[\]«»]/g, '')
			.replace(/\s+/g, ' ')
			.trim();

	const goldenRaw = await fs.readFile(path.resolve('data/eval/de-bs-golden.jsonl'), 'utf8');
	const golden = goldenRaw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => JSON.parse(l));

	assert.ok(golden.length >= 60, `Expected at least 60 golden eval sentences, got ${golden.length}`);
	const seenGoldenIds = new Set<string>();
	const goldenPhraseKeys = new Set<string>();
	for (const item of golden) {
		assert.ok(!seenGoldenIds.has(item.id), `Duplicate golden eval id: ${item.id}`);
		seenGoldenIds.add(item.id);
		if (item.de.includes(' ')) goldenPhraseKeys.add(norm(item.de));
		assert.equal(
			checkDialectOutput(item.bs_modern, 'modern', item.de).ok,
			true,
			`Golden modern failed check for ${item.id}: ${item.bs_modern}`
		);
		assert.equal(
			checkDialectOutput(item.bs_traditional, 'traditional', item.de).ok,
			true,
			`Golden traditional failed check for ${item.id}: ${item.bs_traditional}`
		);
	}

	const glossary = JSON.parse(await fs.readFile(path.resolve('data/core-glossary.json'), 'utf8'));
	const byDe = new Map(glossary.map((e: { de: string }) => [e.de, e]));
	for (const requiredDe of [
		'gegeben',
		'kann',
		'kommst',
		'kommt',
		'sind',
		'gegangen',
		'wir gehen',
		'Stück',
		'Riehen',
		'Marienkäfer',
		'Johannisbeere'
	]) {
		assert.ok(byDe.has(requiredDe), `Missing required glossary entry: ${requiredDe}`);
	}
	assert.equal((byDe.get('Stück') as { bs_traditional: string }).bs_traditional, 'Stigg');
	assert.equal((byDe.get('Riehen') as { bs_modern: string }).bs_modern, 'Rieche');
	assert.equal((byDe.get('sind') as { bs_modern: string }).bs_modern, 'sinn');
	assert.equal((byDe.get('gegeben') as { bs_traditional: string }).bs_traditional, 'gää');

	const phrases = JSON.parse(await fs.readFile(path.resolve('data/core-phrases.json'), 'utf8'));
	for (const p of phrases) {
		assert.equal(
			checkDialectOutput(p.bs_modern, 'modern', p.de).ok,
			true,
			`core-phrases modern failed for ${p.id}: ${p.bs_modern}`
		);
		assert.equal(
			checkDialectOutput(p.bs_traditional, 'traditional', p.de).ok,
			true,
			`core-phrases traditional failed for ${p.id}: ${p.bs_traditional}`
		);
	}

	// Validate expanded datasets: unique IDs, community status, zero dialect violations, phrases disjoint from golden eval
	const expandedFiles = [
		'data/expanded-verbs.json',
		'data/expanded-vocabulary.json',
		'data/expanded-phrases.json'
	];
	const allIds = new Set<string>([
		...glossary.map((e: { id: string }) => e.id),
		...phrases.map((e: { id: string }) => e.id)
	]);
	let expandedTotal = 0;
	for (const file of expandedFiles) {
		const entries = JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
		expandedTotal += entries.length;
		for (const e of entries) {
			assert.ok(!allIds.has(e.id), `Duplicate ID across datasets: ${e.id}`);
			allIds.add(e.id);
			assert.equal(e.status, 'community', `Expanded entry ${e.id} must have community review status`);
			assert.equal(e.source_license, 'CC BY-SA 4.0');
			if (e.entry_type === 'phrase') {
				assert.ok(
					!goldenPhraseKeys.has(norm(e.de)),
					`Expanded phrase ${e.id} overlaps held-out golden eval sentence: ${e.de}`
				);
			}
			assert.equal(
				checkDialectOutput(e.bs_modern, 'modern', e.de).ok,
				true,
				`${file} modern failed for ${e.id}: ${e.bs_modern}`
			);
			assert.equal(
				checkDialectOutput(e.bs_traditional, 'traditional', e.de).ok,
				true,
				`${file} traditional failed for ${e.id}: ${e.bs_traditional}`
			);
		}
	}
	assert.ok(expandedTotal >= 320, `Expected at least 320 expanded entries, got ${expandedTotal}`);
});

test('imported open-sources.json and wikipedia corpus are clean, valid CC BY-SA 4.0 data', async () => {
	const openSources = JSON.parse(
		await fs.readFile(path.resolve('data/imported/open-sources.json'), 'utf8')
	);
	assert.ok(openSources.length >= 450, `Expected >=450 open-source entries, got ${openSources.length}`);

	const ids = new Set<string>();
	let placeCount = 0;
	for (const e of openSources) {
		assert.ok(e.id && !ids.has(e.id), `Duplicate or missing open-source id: ${e.id}`);
		ids.add(e.id);
		assert.equal(e.source_license, 'CC BY-SA 4.0');
		assert.equal(e.status, 'community');
		assert.ok(!/[{}|\[\]=<>]/.test(e.de), `Wiki markup found in de for ${e.id}: ${e.de}`);
		assert.ok(
			!/[{}|\[\]=<>]/.test(e.bs_modern),
			`Wiki markup found in bs_modern for ${e.id}: ${e.bs_modern}`
		);
		assert.ok(
			![e.de, e.bs_modern, e.bs_traditional].some((v: string) => isHeading(v || '')),
			`SDS map heading leaked into ${e.id}: ${e.bs_modern} / ${e.bs_traditional}`
		);
		if (Array.isArray(e.grammar_tags) && e.grammar_tags.includes('ortsname')) {
			placeCount += 1;
			assert.ok(!/\d/.test(e.bs_modern), `Numeric artifact in place name ${e.id}: ${e.bs_modern}`);
		}
	}
	assert.ok(placeCount >= 70, `Expected >=70 regional BS/BL place names, got ${placeCount}`);
	assert.deepEqual(
		repairHeadingForms({
			bsModern: 'vereinzelte Worttypen',
			bsTraditional: 'vereinzelte Worttypen bzw. Varianten',
			variantsModern: ['Göiggel', 'Maschge'],
			variantsTraditional: ['Göiggel', 'Maschge']
		}),
		{
			bsModern: 'Göiggel',
			bsTraditional: 'Göiggel',
			variantsModern: ['Maschge'],
			variantsTraditional: ['Maschge']
		}
	);

	const wikiRaw = await fs.readFile(
		path.resolve('data/imported/wikipedia-baseldytsch-samples.jsonl'),
		'utf8'
	);
	const wikiRows = wikiRaw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => JSON.parse(l));
	assert.ok(wikiRows.length >= 500, `Expected >=500 Baseldytsch wiki corpus sentences, got ${wikiRows.length}`);
});

test('evalSync: appends and deduplicates verified entries in JSONL file', async () => {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bebbisch-eval-'));
	const tmpFile = path.join(tmpDir, 'golden.jsonl');

	try {
		const sampleEntry = {reviews:{},trainingApproved:false,sense:'',modelVersion:'',
			id: 999,
			slug: 'bs-test-eval-1',
			entryType: 'phrase',
			de: 'Wir fahren mit dem Tram nach Riehen.',
			bsModern: 'Mir fahre mit em Dram uf Rieche.',
			bsTraditional: 'Myr faare mit em Dram uff Rieche.',
			variantsModern: ['Mir fahre mit em Tram uf Rieche.'],
			variantsTraditional: [],
			grammarTags: ['ki-korrektur'],
			notes: 'Korrigierte KI-Ausgabe',
			sourceName: 'Bebbisch.ch Community',
			sourceUrl: '',
			sourceLicense: 'CC BY-SA 4.0',
			upvotes: 1,
			downvotes: 0,
			flags: 0,
			status: 'verified',
			authorName: 'Tester',
			createdAt: new Date()
		};

		const rec = toGoldenEvalRecord(sampleEntry);
		assert.equal(rec.category, 'ki-korrektur');
		assert.equal(rec.reviewed, true);

		const res1 = await appendEntryToGoldenEval(sampleEntry, tmpFile);
		assert.equal(res1.synced, true);
		assert.equal(res1.action, 'added');

		// Updating the same German sentence should deduplicate, not append a second line
		const res2 = await appendEntryToGoldenEval(
			{ ...sampleEntry, bsTraditional: 'Myr faare mit em Dram uff Rieche.' },
			tmpFile
		);
		assert.equal(res2.synced, true);
		assert.equal(res2.action, 'updated');

		const lines = (await fs.readFile(tmpFile, 'utf8')).trim().split('\n');
		assert.equal(lines.length, 1);
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
});

test('checkBsToDeOutput: catches untranslated Velo/Helvetisms and glossary terms without false positives on German verb stems', () => {
	const matchedGlossary = [
		{ de: 'Fahrrad', bsModern: 'Velo', bsTraditional: 'Veelo' },
		{ de: 'fahren', bsModern: 'fahre', bsTraditional: 'faare' },
		{ de: 'Treppe', bsModern: 'Stääge', bsTraditional: 'Stääge' }
	];

	// Reported bug: "Ich fahr gärn Velo." -> "Ich fahre gerne Velo."
	const bad = checkBsToDeOutput('Ich fahre gerne Velo.', 'Ich fahr gärn Velo.', matchedGlossary);
	assert.equal(bad.ok, false);
	assert.ok(
		bad.violations.some((v) => v.found === 'Velo' && v.expected === 'Fahrrad'),
		`Expected Velo -> Fahrrad violation, got: ${JSON.stringify(bad.violations)}`
	);
	const retry = formatBsToDeRetryInstruction(bad.violations);
	assert.match(retry, /Fahrrad/);
	assert.match(retry, /Velo/);

	// Proper High German output must pass cleanly even though "fahre" is in glossary for "fahren"
	const good = checkBsToDeOutput('Ich fahre gerne Fahrrad.', 'Ich fahr gärn Velo.', matchedGlossary);
	assert.equal(good.ok, true, `Unexpected violations: ${JSON.stringify(good.violations)}`);

	// Dynamic glossary term left untranslated ("Stääge" instead of "Treppe")
	const badGlossary = checkBsToDeOutput(
		'Pass auf der Stääge auf.',
		'Pass uf dr Stääge uf.',
		matchedGlossary
	);
	assert.equal(badGlossary.ok, false);
	assert.ok(badGlossary.violations.some((v) => v.found === 'Stääge' && v.expected === 'Treppe'));

	// Untranslated Billett / Dram / Zmittag
	const badHelvetisms = checkBsToDeOutput(
		'Ich habe mein Billett im Dram vor dem Zmittag verloren.',
		'Ich ha mis Billett im Dram vor em Zmittag verlore.'
	);
	assert.equal(badHelvetisms.ok, false);
	assert.ok(badHelvetisms.violations.some((v) => v.expected === 'Fahrkarte'));
	assert.ok(badHelvetisms.violations.some((v) => v.expected === 'Strassenbahn'));
	assert.ok(badHelvetisms.violations.some((v) => v.expected === 'Mittagessen'));
});

