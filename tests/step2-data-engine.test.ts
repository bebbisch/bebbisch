import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
	assignSplit,
	buildHoldoutKeySet,
	isOpenCompatibleLicense,
	overlapsHoldout,
	toByT5Samples,
	toChatSftSamples,
	toGrpoPrompts,
	validateTrainingTriple,
	verifyRoundTrip,
	type ParallelTriple
} from '../src/lib/shared/trainingData.ts';
import { checkBsToDeOutput } from '../src/lib/shared/dialectCheck.ts';
import { checkForSensitiveData } from '../src/lib/shared/pii.ts';

test('bs-de-golden.jsonl (40 cases) passes integrity, PII, and High German purity checks', async () => {
	const raw = await fs.readFile(path.resolve('data/eval/bs-de-golden.jsonl'), 'utf8');
	const rows = raw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => JSON.parse(l));

	assert.ok(rows.length >= 40, `Expected at least 40 BS->DE eval sentences, got ${rows.length}`);
	const ids = new Set<string>();
	for (const r of rows) {
		assert.ok(r.id && !ids.has(r.id), `Duplicate or missing id: ${r.id}`);
		ids.add(r.id);
		assert.ok(r.bs && r.de, `Missing bs/de in ${r.id}`);
		assert.ok(r.bs_style === 'modern' || r.bs_style === 'traditional', `Invalid bs_style in ${r.id}`);
		assert.equal(checkForSensitiveData(r.bs, r.de).ok, true, `PII detected in ${r.id}`);
		const deCheck = checkBsToDeOutput(r.de, r.bs);
		assert.equal(
			deCheck.ok,
			true,
			`BS->DE reference failed High German purity for ${r.id}: ${JSON.stringify(deCheck.violations)}`
		);
	}
});

test('trainingData: license gate strictly enforces CC BY-SA 4.0 compatibility', () => {
	assert.equal(isOpenCompatibleLicense('CC BY-SA 4.0'), true);
	assert.equal(isOpenCompatibleLicense('CC BY 4.0'), true);
	assert.equal(isOpenCompatibleLicense('CC BY 2.0 FR'), true);
	assert.equal(isOpenCompatibleLicense('CC0 1.0'), true);
	assert.equal(isOpenCompatibleLicense('CC BY-NC 4.0'), false);
	assert.equal(isOpenCompatibleLicense('CC BY-NC-SA 4.0'), false);
	assert.equal(isOpenCompatibleLicense('CC BY-ND 4.0'), false);
	assert.equal(isOpenCompatibleLicense('Proprietary'), false);
	assert.equal(isOpenCompatibleLicense(''), false);
});

test('trainingData: holdout guard blocks exact and phonetic eval overlaps', () => {
	const holdout = buildHoldoutKeySet([
		{
			de: 'Wir gehen am Samstag mit dem Tram nach Riehen.',
			bs_modern: 'Mir gön am Samschtig mit em Dram uf Rieche.',
			bs_traditional: 'Myr geen am Samschtig mit em Dram uff Rieche.'
		}
	]);

	// Exact German match blocked
	assert.equal(
		overlapsHoldout(
			{
				entryType: 'phrase',
				de: 'Wir gehen am Samstag mit dem Tram nach Riehen!',
				bsModern: 'Mir gön am Samschtig mit em Tram uf Rieche!',
				bsTraditional: 'Myr geen am Samschtig mit em Dram uff Rieche!'
			},
			holdout
		),
		true
	);

	// Phonetic dialect variant match blocked (Tram vs Dram, uf vs uff)
	assert.equal(
		overlapsHoldout(
			{
				entryType: 'phrase',
				de: 'Unrelated text',
				bsModern: 'Mir gön am Samschtig mit em Tram uff Rieche.',
				bsTraditional: 'Myr geen am Samschtig mit em Tram uf Rieche.'
			},
			holdout
		),
		true
	);

	// Distinct phrase passes cleanly
	assert.equal(
		overlapsHoldout(
			{
				entryType: 'phrase',
				de: 'Heute regnet es in Basel.',
				bsModern: 'Hüt rägnet es z Basel.',
				bsTraditional: 'Hyt rägnet es z Baasel.'
			},
			holdout
		),
		false
	);
});

test('trainingData: validateTrainingTriple rejects dialect leaks, Helvetisms, NC licenses, and PII', () => {
	const good: ParallelTriple = {
		id: 'test-1',
		entryType: 'phrase',
		de: 'Ich fahre gerne mit dem Fahrrad an den Rhein.',
		bsModern: 'Ich fahr gärn mit em Velo an dr Rhy.',
		bsTraditional: 'Ych faar gäarn mit em Veelo an dr Rhy.',
		sourceName: 'Test',
		sourceLicense: 'CC BY-SA 4.0',
		status: 'verified'
	};
	const okRes = validateTrainingTriple(good);
	assert.equal(okRes.ok, true, `Expected valid triple, got: ${JSON.stringify(okRes.reasons)}`);
	assert.equal(okRes.score, 100);

	// Zurich leak ("nöd") rejected
	const badZurich = validateTrainingTriple({
		...good,
		bsModern: 'Ich fahr nöd gärn Velo.'
	});
	assert.equal(badZurich.ok, false);
	assert.ok(badZurich.score < 100);

	// Traditional k-Anlaut leak ("Chind") rejected
	const badTrad = validateTrainingTriple({
		...good,
		de: 'Das Kind kommt heute.',
		bsModern: 'S Chind chunnt hüt.',
		bsTraditional: 'S Chind kunnt hyt.'
	});
	assert.equal(badTrad.ok, false);

	// Untranslated Helvetism ("Velo") in Standard German reference rejected
	const badDe = validateTrainingTriple({
		...good,
		de: 'Ich fahre gerne mit dem Velo an den Rhein.'
	});
	assert.equal(badDe.ok, false);

	// Non-commercial license rejected
	const badLicense = validateTrainingTriple({
		...good,
		sourceLicense: 'CC BY-NC 4.0'
	});
	assert.equal(badLicense.ok, false);

	// PII rejected
	const badPii = validateTrainingTriple({
		...good,
		de: 'Schreib mir an max@example.ch bitte.'
	});
	assert.equal(badPii.ok, false);
});

test('trainingData: verifyRoundTrip and multi-format exporters (ByT5, Chat SFT, GRPO) work deterministically', () => {
	const goodRt = verifyRoundTrip(
		'Wir gehen heute Abend am Rhein spazieren.',
		'Wir gehen heute Abend am Rhein spazieren!'
	);
	assert.equal(goodRt.ok, true);
	assert.ok(goodRt.chrF >= 95, `Expected chrF >= 95, got ${goodRt.chrF}`);

	const badRt = verifyRoundTrip(
		'Wir gehen heute Abend am Rhein spazieren.',
		'Das Wetter im Winter ist meistens sehr kalt.'
	);
	assert.equal(badRt.ok, false);

	const triple: ParallelTriple = {
		id: 'ex-1',
		entryType: 'phrase',
		de: 'Kannst du mir helfen?',
		bsModern: 'Chasch mir hälfe?',
		bsTraditional: 'Kasch mr hälfe?',
		variantsModern: ['Chasch mr hälfe?'],
		sourceName: 'Curated',
		sourceLicense: 'CC BY-SA 4.0',
		status: 'verified'
	};

	const byt5 = toByT5Samples(triple);
	assert.ok(byt5.some((s) => s.task === 'de2bs_modern' && s.input === '<de2bs_mod> Kannst du mir helfen?'));
	assert.ok(byt5.some((s) => s.task === 'de2bs_trad' && s.target === 'Kasch mr hälfe?'));
	assert.ok(byt5.some((s) => s.task === 'bs2de' && s.input === '<bs2de> Kasch mr hälfe?'));
	assert.ok(byt5.some((s) => s.task === 'modern2trad'));
	assert.ok(byt5.some((s) => s.task === 'trad2modern'));

	const chat = toChatSftSamples(triple);
	assert.equal(chat.length, 4);
	assert.equal(chat[0].messages.length, 3);
	assert.equal(chat[0].messages[1].content, '[DE→BS:mod] Kannst du mir helfen?');

	const grpo = toGrpoPrompts(triple);
	assert.equal(grpo.length, 4);
	assert.ok(grpo[0].references.includes('Chasch mir hälfe?'));

	// Deterministic split assignment
	assert.equal(assignSplit(triple.de, 0.08), assignSplit(triple.de, 0.08));
});
