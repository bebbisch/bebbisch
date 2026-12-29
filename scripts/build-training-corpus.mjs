#!/usr/bin/env node
/**
 * Bebbisch.ch – Offene CC BY-SA 4.0 Data-Engine & Trainingsdaten-Pipeline.
 *
 * Erzeugt reproduzierbare, leakage-freie Trainings- und Validierungsdatensätze für:
 *   1. ByT5-small (Byte-Level Seq2Seq):  data/training/generated/byt5-{train,val}.jsonl
 *   2. Edge-SLM SFT (Qwen3-0.6B / LFM):  data/training/generated/chat-sft-{train,val}.jsonl
 *   3. GRPO / RLVR Reward-Training:      data/training/generated/grpo-prompts-{train,val}.jsonl
 *
 * Qualitäts- & Lizenz-Gates:
 *   - Strikter Ausschluss aller Held-Out-Eval-Sätze (DE→BS & BS→DE, inkl. phonetischer Varianten)
 *   - Lizenzprüfung (nur CC BY-SA 4.0 / CC BY / CC0 – kein NC/ND)
 *   - PII-Filter, Wiki-Markup-Filter, Längenverhältnis-Check
 *   - dialectCheck.ts (0 Verstösse für Modern & Traditionell) + checkBsToDeOutput (reines Hochdeutsch)
 *
 * Verwendung:
 *   npm run data:build-corpus
 *   node scripts/build-training-corpus.mjs --val-ratio=0.10
 *   node scripts/build-training-corpus.mjs --backtranslate-wiki --limit=200
 *   node scripts/build-training-corpus.mjs --distill-de=tatoeba-de.tsv --distill-license="CC BY 2.0 FR" --limit=500
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	buildHoldoutKeySet,
	isOpenCompatibleLicense,
	overlapsHoldout,
	toByT5Samples,
	toChatSftSamples,
	toGrpoPrompts,
	validateTrainingTriple,
	verifyRoundTrip
} from '../src/lib/shared/trainingData.ts';
import { normalizeLookupText } from '../src/lib/shared/alemannicPhonetics.ts';
import { convertBaselStyle } from '../src/lib/shared/baselLinguistics.ts';

import { groupedSplits, assertDisjoint, conflictsFor, released } from './corpus-integrity.mjs';
import { cleanLabel, cleanVariants, isHeading } from '../src/lib/shared/lexicon.ts';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const SYNTHETIC_DIR = path.join(DATA_DIR, 'training/synthetic');
const OUT_DIR = path.join(DATA_DIR, 'training/generated');

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const getStringFlag = (name, fallback = '') => {
	const prefix = `--${name}=`;
	const hit = args.find((a) => a.startsWith(prefix));
	return hit ? hit.slice(prefix.length) : fallback;
};
const getNumberFlag = (name, fallback) => {
	const raw = getStringFlag(name, '');
	if (!raw) return fallback;
	const n = Number(raw);
	return Number.isFinite(n) ? n : fallback;
};

if (hasFlag('help') || hasFlag('h')) {
	console.log(`Bebbisch.ch Trainingsdaten-Pipeline (CC BY-SA 4.0)

Optionen:
  --approved-export=<Pfad>    Zusätzlicher JSON-Export v2 mit Trainingsfreigaben
  --val-ratio=<0..0.5>        Anteil Validierungs-Split (Standard: 0.08)
  --out-dir=<Pfad>            Zielverzeichnis (Standard: data/training/generated)
  --backtranslate-wiki        Optionale Offline-Back-Translation (BS→DE) für wikipedia-baseldytsch-samples.jsonl
  --distill-de=<Pfad>         Optionale Offline-Distillation für freie DE-Satzdatei (.txt oder Tatoeba .tsv)
  --distill-license=<Lizenz>  Lizenz der DE-Quelldatei (erforderlich)
  --limit=<N>                 Max. Sätze pro Offline-Synthese-Lauf (Standard: 100)
  --dry-run                   Prüft & zählt ohne Dateien zu schreiben

Umgebungsvariablen für optionale Offline-Synthese (--backtranslate-wiki / --distill-de):
  TEACHER_API_URL             OpenAI-kompatible Basis-URL (z. B. lokales vLLM/Ollama oder Apertus)
  TEACHER_API_KEY             API-Key (bei lokalem Ollama z. B. "ollama")
  TEACHER_MODEL               Offenes Apache-2.0-Teacher-Modell (Standard: swiss-ai/apertus-v1.5-70b)
`);
	process.exit(0);
}

const valRatio = Math.max(0.02, Math.min(0.4, getNumberFlag('val-ratio', 0.08)));
const outDir = path.resolve(ROOT, getStringFlag('out-dir', path.relative(ROOT, OUT_DIR)));
const runBacktranslateWiki = hasFlag('backtranslate-wiki');
const distillDePath = getStringFlag('distill-de', '');
const distillLicense = getStringFlag('distill-license', '');
const synthLimit = Math.max(1, Math.floor(getNumberFlag('limit', 100)));
const dryRun = hasFlag('dry-run');

async function readJsonFile(relPath) {
	try {
		const raw = await fs.readFile(path.resolve(ROOT, relPath), 'utf8');
		return JSON.parse(raw);
	} catch {
		return [];
	}
}

async function readJsonlFile(absPath) {
	try {
		const raw = await fs.readFile(absPath, 'utf8');
		return raw
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean)
			.map((l) => JSON.parse(l));
	} catch (err) {
		if (err.code === 'ENOENT') return [];
		throw err;
	}
}

async function writeJsonlFile(absPath, rows) {
	const content = rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
	await fs.writeFile(absPath, content, 'utf8');
}

async function callTeacherJson(systemPrompt, userText) {
	const apiUrl = (process.env.TEACHER_API_URL || process.env.LLM_API_URL || '').trim();
	const apiKey = (process.env.TEACHER_API_KEY || process.env.LLM_API_KEY || '').trim();
	const model = (process.env.TEACHER_MODEL || process.env.LLM_MODEL || 'swiss-ai/apertus-v1.5-70b').trim();

	if (!apiUrl || !apiKey) {
		throw new Error(
			'TEACHER_API_URL und TEACHER_API_KEY (oder LLM_API_URL / LLM_API_KEY) müssen für Offline-Synthese gesetzt sein.'
		);
	}

	const endpoint = apiUrl.endsWith('/chat/completions')
		? apiUrl
		: `${apiUrl.replace(/\/$/, '')}/chat/completions`;

	const res = await fetch(endpoint, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${apiKey}`,
			'User-Agent': 'Bebbisch.ch-DataEngine/1.0 (CC-BY-SA-4.0)'
		},
		body: JSON.stringify({
			model,
			temperature: 0.1,
			messages: [
				{ role: 'system', content: systemPrompt },
				{ role: 'user', content: userText }
			]
		}),
		signal: AbortSignal.timeout(45_000)
	});

	if (!res.ok) {
		const preview = await res.text().catch(() => '');
		throw new Error(`Teacher HTTP ${res.status}: ${preview.slice(0, 160)}`);
	}
	const data = await res.json();
	const raw = String(data?.choices?.[0]?.message?.content ?? '').trim();
	const cleaned = raw
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/\s*```$/i, '')
		.trim();
	const match = cleaned.match(/\{[\s\S]*\}/);
	return JSON.parse(match ? match[0] : cleaned);
}

/**
 * Optional offline Back-Translation for real CC BY-SA 4.0 Wikipedia Baseldytsch sentences.
 * Uses strict dialectCheck + round-trip verification before accepting any triple.
 */
async function runWikiBackTranslation(holdout) {
	const wikiPath = path.join(DATA_DIR, 'imported/wikipedia-baseldytsch-samples.jsonl');
	const wikiRows = await readJsonlFile(wikiPath);
	const outPath = path.join(SYNTHETIC_DIR, 'wiki-backtranslated.jsonl');
	const existing = await readJsonlFile(outPath);
	const seenBs = new Set(existing.map((r) => normalizeLookupText(r.bs_traditional || r.bs_modern)));

	console.log(
		`[Back-Translation] ${wikiRows.length} Wikipedia-Baseldytsch-Sätze gefunden (${existing.length} bereits verarbeitet).`
	);

	const bsToDeSystem = `Übersetze den gegebenen baseldeutschen Satz präzise in klares, allgemeines Hochdeutsch (mit «ss» statt «ß», ohne schweizerische Dialektwörter). Erstelle zusätzlich eine natürliche moderne Baseldütsch-Form und eine traditionelle Baseldytsch-Form. Antworte NUR als JSON:
{"de":"...","bs_modern":"...","bs_traditional":"..."}`;

	const roundTripSystem = `Übersetze den folgenden hochdeutschen Satz ins moderne Baseldütsch. Antworte NUR als JSON: {"bs_modern":"..."}`;

	await fs.mkdir(SYNTHETIC_DIR, { recursive: true });
	let processed = 0;
	let accepted = 0;
	let rejected = 0;

	for (const row of wikiRows) {
		if (processed >= synthLimit) break;
		const bsText = String(row.bs_text || '').trim();
		if (!isOpenCompatibleLicense(row.license) || !bsText || seenBs.has(normalizeLookupText(bsText))) continue;
		seenBs.add(normalizeLookupText(bsText));
		processed += 1;

		try {
			const parsed = await callTeacherJson(bsToDeSystem, bsText);
			const de = String(parsed.de || '')
				.trim()
				.replace(/ß/g, 'ss');
			const bsModern = String(parsed.bs_modern || convertBaselStyle(bsText, 'modern')).trim();
			const bsTraditional = String(
				parsed.bs_traditional || convertBaselStyle(bsModern, 'traditional')
			).trim();

			const triple = {
				id: `wiki-bt-${existing.length + accepted + 1}`,
				entryType: 'phrase',
				de,
				bsModern,
				bsTraditional,
				sourceName: row.source_name || 'Alemannische Wikipedia (Back-Translation)',
				sourceLicense: row.license,
				status: 'synthetic',
				weight: 0.85
			};

			if (overlapsHoldout(triple, holdout)) {
				rejected += 1;
				continue;
			}
			const check = validateTrainingTriple(triple);
			if (!check.ok) {
				rejected += 1;
				continue;
			}

			// Round-trip consistency check (DE -> BS must stay close to original BS sentence)
			const rt = await callTeacherJson(roundTripSystem, de);
			const rtBs = String(rt.bs_modern || '').trim();
			const rtEval = verifyRoundTrip(bsText, rtBs, { minChrF: 52, minSimilarity: 0.45 });
			if (!rtEval.ok) {
				rejected += 1;
				continue;
			}

			const record = {
				id: triple.id,
				entry_type: 'phrase',
				de,
				bs_modern: bsModern,
				bs_traditional: bsTraditional,
				source_name: triple.sourceName,
				source_url: row.als_url || '',
				source_license: triple.sourceLicense,
				status: 'synthetic',
				round_trip_chrf: rtEval.chrF,
				original_wiki_bs: bsText
			};
			if (!dryRun) {
				await fs.appendFile(outPath, JSON.stringify(record) + '\n', 'utf8');
			}
			accepted += 1;
		} catch (err) {
			rejected += 1;
			console.warn(`  [Skip] ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	console.log(
		`[Back-Translation] Fertig: ${processed} geprüft, ${accepted} akzeptiert, ${rejected} verworfen.`
	);
}

/**
 * Optional offline Forward-Distillation for open-licensed German sentence lists (e.g. Tatoeba DE CC BY).
 */
async function runForwardDistillation(filePath, license, holdout) {
	if (!isOpenCompatibleLicense(license)) {
		throw new Error(`Quelldatei-Lizenz "${license}" ist nicht CC BY-SA 4.0-kompatibel!`);
	}
	const raw = await fs.readFile(path.resolve(ROOT, filePath), 'utf8');
	const lines = raw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((line) => {
			// Support Tatoeba TSV (id \t lang \t text) or plain 1-sentence-per-line .txt
			const parts = line.split('\t');
			return (parts.length >= 3 ? parts[2] : line).trim().replace(/ß/g, 'ss');
		})
		.filter((s) => s.length >= 12 && s.length <= 180);

	const outPath = path.join(SYNTHETIC_DIR, 'distilled-de.jsonl');
	const existing = await readJsonlFile(outPath);
	const seenDe = new Set(existing.map((r) => normalizeLookupText(r.de)));

	const forwardSystem = `Übersetze den hochdeutschen Satz in authentisches Baseldeutsch (sowohl Modernes Baseldütsch als auch Traditionelles Baseldytsch mit Entrundung, k-Anlaut, Lenisierung, nit/kai/hän/sinn/goot; NIEMALS Zürcher nöd/gaht/händ). Antworte NUR als JSON:
{"bs_modern":"...","bs_traditional":"..."}`;

	const backSystem = `Übersetze den baseldeutschen Satz exakt ins allgemeine Hochdeutsch (mit «ss» statt «ß»). Antworte NUR als JSON: {"de":"..."}`;

	await fs.mkdir(SYNTHETIC_DIR, { recursive: true });
	let processed = 0;
	let accepted = 0;
	let rejected = 0;

	for (const de of lines) {
		if (processed >= synthLimit) break;
		const normDe = normalizeLookupText(de);
		if (!normDe || seenDe.has(normDe)) continue;
		seenDe.add(normDe);
		processed += 1;

		try {
			const fwd = await callTeacherJson(forwardSystem, de);
			const bsModern = String(fwd.bs_modern || '').trim();
			const bsTraditional = String(fwd.bs_traditional || convertBaselStyle(bsModern, 'traditional')).trim();

			const triple = {
				id: `distill-de-${existing.length + accepted + 1}`,
				entryType: 'phrase',
				de,
				bsModern,
				bsTraditional,
				sourceName: `Offene Distillation (${path.basename(filePath)})`,
				sourceLicense: license,
				status: 'synthetic',
				weight: 0.75
			};

			if (overlapsHoldout(triple, holdout)) {
				rejected += 1;
				continue;
			}
			if (!validateTrainingTriple(triple).ok) {
				rejected += 1;
				continue;
			}

			// Round-trip verification (DE -> BS -> DE must preserve meaning)
			const back = await callTeacherJson(backSystem, bsTraditional);
			const rtDe = String(back.de || '')
				.trim()
				.replace(/ß/g, 'ss');
			const rtEval = verifyRoundTrip(de, rtDe, { minChrF: 65, minSimilarity: 0.55 });
			if (!rtEval.ok) {
				rejected += 1;
				continue;
			}

			const record = {
				id: triple.id,
				entry_type: 'phrase',
				de,
				bs_modern: bsModern,
				bs_traditional: bsTraditional,
				source_name: triple.sourceName,
				source_license: triple.sourceLicense,
				upstream_license: license,
				status: 'synthetic',
				round_trip_chrf: rtEval.chrF
			};
			if (!dryRun) {
				await fs.appendFile(outPath, JSON.stringify(record) + '\n', 'utf8');
			}
			accepted += 1;
		} catch (err) {
			rejected += 1;
			console.warn(`  [Skip] ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	console.log(
		`[Forward-Distillation] Fertig: ${processed} geprüft, ${accepted} akzeptiert, ${rejected} verworfen.`
	);
}

// In Everyday v2 the question tag spans unrelated constructions.
// Keep e.g. both "Kannst du …" prompts together without holding out all questions.
function syntheticFamily(row) {
	const tags = row.grammar_tags?.join('/');
	return tags === 'question/everyday' ? tags + '/' + row.de.trim().split(/\s+/).slice(0, 2).join(' ') : tags;
}

async function loadAllSourceTriples() {
	const jsonSources = [
		{ file: 'data/examples/starter-phrases.json', status: 'verified', weight: 1.6 },
		{ file: 'data/core-phrases.json', status: 'verified', weight: 1.6 },
		{ file: 'data/core-glossary.json', status: 'verified', weight: 1.4 },
		{ file: 'data/expanded-phrases.json', status: 'community', weight: 1.2 },
		{ file: 'data/expanded-verbs.json', status: 'community', weight: 1.1 },
		{ file: 'data/expanded-vocabulary.json', status: 'community', weight: 1.0 },
		{ file: 'data/imported/open-sources.json', status: 'community', weight: 0.9 }
	];

	const triples = [];
	const snapshot = getStringFlag('approved-export');
	if (snapshot)
		jsonSources.unshift({ file: path.resolve(snapshot), approved: true, status: 'verified', weight: 1.5 });

	for (const src of jsonSources) {
		const rows = src.approved
			? JSON.parse(await fs.readFile(src.file, 'utf8'))
			: await readJsonFile(src.file);
		if (!Array.isArray(rows) || (!src.approved && !rows.length))
			throw Error('Leere oder ungültige Quelle ' + src.file);
		for (const r of rows) {
			if (src.approved && !released(r)) {
				if (r?.task_id || r?.source_name === 'Bebbisch.ch Satzwerkstatt')
					throw Error('Ungültige Satzfreigabe: ' + r.id);
				continue;
			}
			if (src.file.includes('/imported/') && r.bs_modern === r.bs_traditional) continue; // legacy mirrored forms carry no independent profile labels
			if (
				!r?.de ||
				(!r.bs_modern && !r.bs_traditional) ||
				[r.de, r.bs_modern, r.bs_traditional].filter(Boolean).some(isHeading)
			)
				continue;
			const entryType =
				r.entry_type === 'word' || r.entry_type === 'idiom' || r.entry_type === 'phrase'
					? r.entry_type
					: r.de.includes(' ')
						? 'phrase'
						: 'word';
			triples.push({
				id: String(r.id || `src-${triples.length + 1}`),
				entryType,
				de: cleanLabel(String(r.de)).replace(/ß/g, 'ss'),
				bsModern: String(r.bs_modern ?? '').trim(),
				bsTraditional: String(r.bs_traditional ?? '').trim(),
				variantsModern: Array.isArray(r.variants?.bs_modern) ? r.variants.bs_modern : [],
				variantsTraditional: Array.isArray(r.variants?.bs_traditional) ? r.variants.bs_traditional : [],
				sourceName: String(r.source_name || path.basename(src.file)),
				sourceLicense: String(r.source_license || ''),
				family: r.template_family,
				allowedTasks: src.approved ? r.allowed_tasks : undefined,
				topic: r.topic,
				status: r.status === 'verified' ? 'verified' : src.status,
				weight: src.weight
			});
		}
	}

	// Load any synthetic / back-translated JSONL files under data/training/synthetic/
	try {
		const files = await fs.readdir(SYNTHETIC_DIR);
		for (const f of files.filter((x) => x.endsWith('.jsonl')).sort()) {
			const rows = await readJsonlFile(path.join(SYNTHETIC_DIR, f));
			for (const r of rows) {
				if (!r?.de || !r?.bs_traditional) continue;
				const bsTrad = String(r.bs_traditional).trim();
				const bsMod = r.bs_modern ? String(r.bs_modern).trim() : convertBaselStyle(bsTrad, 'modern');
				if (!bsMod) continue;
				triples.push({
					id: String(r.id || `syn-${triples.length + 1}`),
					entryType: r.entry_type === 'word' || r.entry_type === 'idiom' ? r.entry_type : 'phrase',
					de: cleanLabel(String(r.de)).replace(/ß/g, 'ss'),
					bsModern: bsMod,
					bsTraditional: bsTrad,
					variantsModern: Array.isArray(r.variants?.bs_modern) ? r.variants.bs_modern : [],
					variantsTraditional: Array.isArray(r.variants?.bs_traditional) ? r.variants.bs_traditional : [],
					sourceName: String(r.source_name || f),
					sourceLicense: String(r.source_license || ''),
					status: 'synthetic',
					family:
						r.template_family ??
						(r.id?.startsWith('everyday-v2-') && !r.grammar_tags?.includes('gold')
							? syntheticFamily(r)
							: undefined),
					weight: 0.8
				});
			}
		}
	} catch (err) {
		if (err.code !== 'ENOENT') throw err;
		// Synthetic directory optional
	}

	return triples;
}

async function main() {
	// 1. Load BOTH held-out eval sets to guarantee zero data leakage
	const deBsGolden = await readJsonlFile(path.join(DATA_DIR, 'eval/de-bs-golden.jsonl'));
	const bsDeGolden = await readJsonlFile(path.join(DATA_DIR, 'eval/bs-de-golden.jsonl'));
	const excluded = await Promise.all(
		['de-bs-regressions', 'blind-v1', 'regressions'].map((f) =>
			readJsonlFile(path.join(DATA_DIR, 'eval/' + f + '.jsonl'))
		)
	);
	if (!deBsGolden.length || !bsDeGolden.length) throw Error('Referenzdaten fehlen');
	const holdout = buildHoldoutKeySet([...deBsGolden, ...bsDeGolden, ...excluded.flat()]);

	console.log(
		`Bebbisch.ch Data-Engine · Held-Out Guard aktiv (${deBsGolden.length} DE→BS + ${bsDeGolden.length} BS→DE Eval-Sätze).`
	);

	// 2. Optional offline synthesis steps
	if (runBacktranslateWiki) {
		await runWikiBackTranslation(holdout);
	}
	if (distillDePath) {
		await runForwardDistillation(distillDePath, distillLicense, holdout);
	}

	// 3. Load, deduplicate, leak-filter, and quality-validate all triples
	const rawTriples = await loadAllSourceTriples();
	const dedupByKey = new Map();
	const statusRank = { verified: 3, community: 2, synthetic: 1 };

	let duplicateCount = 0;
	let holdoutBlocked = 0;
	let rejectedCount = 0;
	const rejectionReasons = {};

	for (const triple of rawTriples) {
		triple.variantsModern = cleanVariants(triple.variantsModern);
		triple.variantsTraditional = cleanVariants(triple.variantsTraditional);
		if (overlapsHoldout(triple, holdout)) {
			holdoutBlocked += 1;
			continue;
		}

		const validation = validateTrainingTriple(triple);
		if (!validation.ok) {
			rejectedCount += 1;
			const topReason = validation.reasons[0] || 'unbekannt';
			rejectionReasons[topReason] = (rejectionReasons[topReason] ?? 0) + 1;
			continue;
		}

		const dedupKey = `${triple.entryType}:${normalizeLookupText(triple.de)}`;
		const prev = dedupByKey.get(dedupKey);
		if (prev) {
			duplicateCount += 1;
			if ((statusRank[triple.status] ?? 0) > (statusRank[prev.status] ?? 0)) {
				dedupByKey.set(dedupKey, triple);
			}
		} else {
			dedupByKey.set(dedupKey, triple);
		}
	}

	const candidates = Array.from(dedupByKey.values());
	const conflicts = conflictsFor(candidates.flatMap((t) => toByT5Samples(t)));
	const ambiguous = new Set(conflicts.map((x) => x.input));
	// Without context, don't train one of several different meanings as the sole correct answer.
	const cleanTriples = candidates.filter(
		(t) =>
			t.entryType === 'phrase' || !toByT5Samples(t).some((r) => ambiguous.has(normalizeLookupText(r.input)))
	);
	const splitByRow = groupedSplits(cleanTriples, valRatio);

	// 4. Deterministic train / val split + multi-format export
	const byt5Train = [];
	const byt5Val = [];
	const chatTrain = [];
	const chatVal = [];
	const grpoTrain = [];
	const grpoVal = [];

	const pilot = [];
	const countsByType = { phrase: 0, word: 0, idiom: 0 };
	const countsByStatus = { verified: 0, community: 0, synthetic: 0 };

	for (const t of cleanTriples) {
		countsByType[t.entryType] = (countsByType[t.entryType] ?? 0) + 1;
		countsByStatus[t.status] = (countsByStatus[t.status] ?? 0) + 1;

		const split = splitByRow.get(t);
		const byt5Rows = toByT5Samples(t);
		if (t.allowedTasks)
			pilot.push({ id: t.id, topic: t.topic, family: t.family, split, tasks: byt5Rows.map((r) => r.task) });
		const chatRows = toChatSftSamples(t);
		const grpoRows = t.entryType === 'phrase' ? toGrpoPrompts(t) : [];

		if (split === 'val') {
			byt5Val.push(...byt5Rows);
			chatVal.push(...chatRows);
			grpoVal.push(...grpoRows);
		} else {
			byt5Train.push(...byt5Rows);
			chatTrain.push(...chatRows);
			grpoTrain.push(...grpoRows);
		}
	}

	assertDisjoint(byt5Train, byt5Val, (r) => r.input);
	assertDisjoint(chatTrain, chatVal, (r) => r.messages[1].content);
	assertDisjoint(grpoTrain, grpoVal, (r) => r.prompt);
	if (!byt5Val.length || !grpoVal.length) throw Error('Empty validation set');
	const stats = {
		ambiguousHeldBack: candidates.length - cleanTriples.length,
		conflictingInputs: conflicts.length,
		generatedAt: new Date().toISOString(),
		license: 'CC BY-SA 4.0',
		valRatio,
		holdoutEvalCount: {
			deToBs: deBsGolden.length,
			bsToDe: bsDeGolden.length
		},
		pilot,
		inputTriples: rawTriples.length,
		acceptedTriples: cleanTriples.length,
		duplicatesMerged: duplicateCount,
		holdoutBlocked,
		rejectedCount,
		topRejectionReasons: Object.entries(rejectionReasons)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 12),
		countsByType,
		countsByStatus,
		exports: {
			byt5Train: byt5Train.length,
			byt5Val: byt5Val.length,
			chatSftTrain: chatTrain.length,
			chatSftVal: chatVal.length,
			grpoTrain: grpoTrain.length,
			grpoVal: grpoVal.length
		}
	};

	if (!dryRun) {
		await fs.mkdir(outDir, { recursive: true });
		await Promise.all([
			writeJsonlFile(path.join(outDir, 'ambiguous.jsonl'), conflicts),
			writeJsonlFile(path.join(outDir, 'byt5-train.jsonl'), byt5Train),
			writeJsonlFile(path.join(outDir, 'byt5-val.jsonl'), byt5Val),
			writeJsonlFile(path.join(outDir, 'chat-sft-train.jsonl'), chatTrain),
			writeJsonlFile(path.join(outDir, 'chat-sft-val.jsonl'), chatVal),
			writeJsonlFile(path.join(outDir, 'grpo-prompts-train.jsonl'), grpoTrain),
			writeJsonlFile(path.join(outDir, 'grpo-prompts-val.jsonl'), grpoVal),
			fs.writeFile(path.join(outDir, 'stats.json'), JSON.stringify(stats, null, 2) + '\n', 'utf8')
		]);
	}

	console.log('\nErgebnis der Trainingsdaten-Pipeline:');
	console.log(`  Eingelesene Tripel:      ${stats.inputTriples}`);
	console.log(
		`  Akzeptiert (sauber):     ${stats.acceptedTriples} (${countsByType.phrase} Sätze, ${countsByType.word} Wörter, ${countsByType.idiom} Idiome)`
	);
	console.log(
		`  Held-Out geblockt:       ${stats.holdoutBlocked} (Übereinstimmung mit reservierten Beispielen)`
	);
	console.log(`  Qualitäts-Gate verworfen:${stats.rejectedCount}`);
	console.log(`  ByT5 Seq2Seq Samples:    ${byt5Train.length} train / ${byt5Val.length} val`);
	console.log(`  Chat SFT Samples:        ${chatTrain.length} train / ${chatVal.length} val`);
	console.log(`  GRPO RLVR Prompts:       ${grpoTrain.length} train / ${grpoVal.length} val`);
	if (!dryRun) {
		console.log(`  Exportiert nach:         ${path.relative(ROOT, outDir)}/`);
	}
}

main().catch((err) => {
	console.error('Fehler in build-training-corpus:', err);
	process.exit(1);
});
