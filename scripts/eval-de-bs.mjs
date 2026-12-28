#!/usr/bin/env node
/**
 * Bebbisch.ch – Regressionstest & Evaluation für DE → BS Übersetzungen.
 *
 * Sendet die goldenen Testsätze aus `data/eval/de-bs-golden.jsonl` an `/api/translate`
 * und misst:
 *   - Treffer bei verbotenen / stilfremden Formen (gemäss `dialectCheck.ts`)
 *   - Exakte Übereinstimmung (inkl. akzeptierter Varianten)
 *   - Mittlere Zeichen-Ähnlichkeit (chrF, Popović 2015)
 *   - Anteil `community-exact` vs. `server-llm` vs. `glossary-fallback`, Retries & `uncertain`
 *
 * Verwendung:
 *   npm run eval
 *   npm run eval -- --url=http://localhost:5173
 *   npm run eval -- --url=https://bebbisch.ch --style=traditional
 *   npm run eval -- --out=eval-before.json
 *   npm run eval -- --compare=eval-before.json --out=eval-after.json
 *   npm run eval -- --sync-from=https://bebbisch.ch
 *   npm run eval -- --fail-on-forbidden
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBsToDeOutput, checkDialectOutput } from '../src/lib/shared/dialectCheck.ts';
import { bestChrF, isExactMatch, normalizeForExactMatch } from '../src/lib/shared/evalMetrics.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_GOLDEN = path.join(ROOT, 'data/eval/de-bs-golden.jsonl');
const DEFAULT_BS_DE_GOLDEN = path.join(ROOT, 'data/eval/bs-de-golden.jsonl');

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const getStringFlag = (name, fallback = '') => {
	const prefix = `--${name}=`;
	const hit = args.find((a) => a.startsWith(prefix));
	return hit ? hit.slice(prefix.length) : fallback;
};

if (hasFlag('help') || hasFlag('h')) {
	console.log(`Bebbisch.ch DE↔BS Evaluation

Optionen:
  --url=<URL>           Basis-URL der laufenden Bebbisch-Instanz (Standard: EVAL_BASE_URL oder http://localhost:5173)
  --direction=<Richt.>  de-to-bs | bs-to-de | both (Standard: de-to-bs)
  --file=<Pfad>         Pfad zur DE→BS JSONL-Testsatz-Datei (Standard: data/eval/de-bs-golden.jsonl)
  --bs-de-file=<Pfad>   Pfad zur BS→DE JSONL-Testsatz-Datei (Standard: data/eval/bs-de-golden.jsonl)
  --style=<Stil>        modern | traditional | both (Standard: both, gilt für DE→BS)
  --out=<Pfad>          Vollständigen JSON-Bericht in Datei schreiben
  --compare=<Pfad>      Aktuellen Lauf mit früherem JSON-Bericht vergleichen
  --sync-from=<URL>     Verifizierte Einträge von <URL>/api/export?format=eval-jsonl&status=verified in die getrennte Regressionsdatei übernehmen
  --raw                 Lokales ByT5 direkt ohne Wörterbuch und Verarbeitung auswerten
  --expect-model=<ID>   Modell und Anzahl mit --expect-count und --expect-revision prüfen
  --fail-on-forbidden   Mit Exit-Code 1 abbrechen, wenn verbotene Formen gefunden werden
`);
	process.exit(0);
}

const directionArg = getStringFlag('direction', 'de-to-bs');
const goldenPath = path.resolve(ROOT, getStringFlag('file', DEFAULT_GOLDEN));
const bsDeGoldenPath = path.resolve(ROOT, getStringFlag('bs-de-file', DEFAULT_BS_DE_GOLDEN));
const baseUrl = getStringFlag('url', process.env.EVAL_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const styleArg = getStringFlag('style', 'both');
const outPath = getStringFlag('out', '');
const comparePath = getStringFlag('compare', '');
const syncFrom = getStringFlag('sync-from', '').replace(/\/$/, '');
const failOnForbidden = hasFlag('fail-on-forbidden');

async function loadJsonl(filePath) {
	const raw = await fs.readFile(filePath, 'utf8');
	return raw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((line, idx) => {
			try {
				return JSON.parse(line);
			} catch (err) {
				throw new Error(`Ungültiges JSON in ${filePath}, Zeile ${idx + 1}: ${err.message}`);
			}
		});
}

async function syncFromRemote(remoteBaseUrl, targetFile) {
	const exportUrl = `${remoteBaseUrl}/api/export?format=eval-jsonl&status=verified&only=ki-korrektur`;
	console.log(`Lade geprüfte Korrekturen von ${exportUrl} …`);
	const res = await fetch(exportUrl, {
		headers: { Accept: 'application/x-ndjson, text/plain' },
		signal: AbortSignal.timeout(20000)
	});
	if (!res.ok) {
		throw new Error(`Export fehlgeschlagen: HTTP ${res.status} (${res.statusText})`);
	}
	const body = await res.text();
	const incoming = body
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => JSON.parse(l));

	const existing = await loadJsonl(targetFile).catch(() => []);
	const existingByKey = new Map();
	for (const rec of existing) {
		existingByKey.set(normalizeForExactMatch(rec.de), rec);
	}

	let added = 0;
	for (const rec of incoming) {
		if (!rec?.de || (!rec?.bs_modern && !rec?.bs_traditional)) continue;
		const key = normalizeForExactMatch(rec.de);
		if (existingByKey.has(key)) continue;
		existing.push(rec);
		existingByKey.set(key, rec);
		added += 1;
	}

	if (added > 0) {
		const out = existing.map((r) => JSON.stringify(r)).join('\n') + '\n';
		await fs.writeFile(targetFile, out, 'utf8');
	}
	console.log(
		`Sync abgeschlossen: ${added} neue Sätze hinzugefügt (gesamt ${existing.length} in ${path.relative(ROOT, targetFile)}).`
	);
}

function summarize(results) {
	const total = results.length;
	if (total === 0) {
		return {
			cases: 0,
			exactMatches: 0,
			exactMatchRate: 0,
			avgChrF: 0,
			casesWithForbidden: 0,
			totalForbiddenHits: 0,
			uncertainCount: 0,
			retriedCount: 0,
			sources: {}
		};
	}

	let exactMatches = 0;
	let chrFSum = 0;
	let casesWithForbidden = 0;
	let totalForbiddenHits = 0;
	let uncertainCount = 0;
	let retriedCount = 0;
	const sources = {};

	for (const r of results) {
		if (r.exactMatch) exactMatches += 1;
		chrFSum += r.chrF;
		if (r.violations.length > 0) {
			casesWithForbidden += 1;
			totalForbiddenHits += r.violations.length;
		}
		if (r.qualityStatus === 'uncertain') uncertainCount += 1;
		if (r.retried) retriedCount += 1;
		sources[r.source] = (sources[r.source] ?? 0) + 1;
	}

	return {
		cases: total,
		exactMatches,
		exactMatchRate: Math.round((exactMatches / total) * 10000) / 100,
		avgChrF: Math.round((chrFSum / total) * 100) / 100,
		casesWithForbidden,
		totalForbiddenHits,
		uncertainCount,
		retriedCount,
		sources
	};
}

function formatDelta(current, previous, suffix = '', lowerIsBetter = false) {
	if (typeof previous !== 'number') return '';
	const diff = Math.round((current - previous) * 100) / 100;
	if (diff === 0) return ' (±0)';
	const sign = diff > 0 ? '+' : '';
	const good = lowerIsBetter ? diff < 0 : diff > 0;
	return ` (${sign}${diff}${suffix} ${good ? '✓' : '!'})`;
}

async function main() {
	if (syncFrom) {
		await syncFromRemote(syncFrom, path.join(ROOT, 'data/eval/de-bs-regressions.jsonl'));
		return;
	}

	const raw = hasFlag('raw');
	const health = raw ? null : await (await fetch(baseUrl + '/api/health')).json();
	const expected = getStringFlag('expect-model');
	const revision = getStringFlag('expect-revision');
	if (revision && (raw ? process.env.LOCAL_ONNX_REVISION : health.localOnnxRevision) !== revision)
		throw Error('Unerwartete Modellrevision');
	const predict = async (input) => {
		if (raw) {
			const { rawByT5 } = await import('../src/lib/server/localOnnxTranslator.ts');
			const out = await rawByT5(input);
			return { ...out, source: 'raw-onnx', qualityWarnings: out.warnings };
		}
		const res = await fetch(baseUrl + '/api/translate', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(input),
			signal: AbortSignal.timeout(90000)
		});
		if (!res.ok) throw Error('HTTP ' + res.status);
		return res.json();
	};
	const runDeToBs = directionArg === 'de-to-bs' || directionArg === 'both';
	const runBsToDe = directionArg === 'bs-to-de' || directionArg === 'both';

	const styles =
		styleArg === 'modern'
			? ['modern']
			: styleArg === 'traditional'
				? ['traditional']
				: ['modern', 'traditional'];

	const records = [];
	const buckets = [];

	if (runDeToBs) {
		const dataset = await loadJsonl(goldenPath);
		console.log(
			`Bebbisch.ch Eval (DE→BS) · ${dataset.length} Testsätze × ${styles.join(' + ')} → ${baseUrl}/api/translate`
		);
		for (const s of styles) buckets.push(`de→bs:${s}`);

		for (const item of dataset) {
			for (const style of styles) {
				const primaryRef = style === 'traditional' ? item.bs_traditional : item.bs_modern;
				if (!primaryRef) continue;
				const variantRefs =
					style === 'traditional' ? (item.variants?.bs_traditional ?? []) : (item.variants?.bs_modern ?? []);
				const references = [primaryRef, ...variantRefs].filter(Boolean);

				let payload;
				try {
					payload = await predict({
						text: item.de,
						direction: 'de-to-bs',
						style
					});
				} catch (err) {
					console.error(
						`\nFehler beim Aufruf von ${baseUrl}/api/translate für ${item.id} (${style}):`,
						err.message
					);
					console.error(
						'Hinweis: Läuft die App lokal? Starte sie z. B. mit `npm run dev` oder gib `--url=https://...` an.'
					);
					process.exit(2);
				}

				const actual = String(payload.translation ?? '').trim();
				const check = checkDialectOutput(actual, style, item.de);
				const exact = isExactMatch(actual, references);
				const chrf = bestChrF(actual, references);

				records.push({
					id: item.id,
					direction: 'de-to-bs',
					bucket: `de→bs:${style}`,
					category: item.category ?? '',
					style,
					sourceText: item.de,
					de: item.de,
					expected: primaryRef,
					actual,
					source: payload.source ?? 'unknown',
					model: payload.modelName,
					checks: payload.checks,
					warnings: payload.qualityWarnings,
					corrected: payload.corrected,
					qualityStatus: payload.qualityStatus ?? 'unknown',
					retried: Boolean(payload.retried),
					exactMatch: exact,
					chrF: chrf,
					violations: check.violations.map((v) => ({
						ruleId: v.ruleId,
						found: v.found,
						expected: v.expected,
						hint: v.hint
					}))
				});
			}
		}
	}

	if (runBsToDe) {
		const bsDataset = await loadJsonl(bsDeGoldenPath);
		console.log(`Bebbisch.ch Eval (BS→DE) · ${bsDataset.length} Testsätze → ${baseUrl}/api/translate`);
		buckets.push('bs→de');

		for (const item of bsDataset) {
			const references = [item.de, ...(item.variants?.de ?? [])].filter(Boolean);
			const style = item.bs_style === 'traditional' ? 'traditional' : 'modern';

			let payload;
			try {
				payload = await predict({
					text: item.bs,
					direction: 'bs-to-de',
					style
				});
			} catch (err) {
				console.error(
					`\nFehler beim Aufruf von ${baseUrl}/api/translate für ${item.id} (bs-to-de):`,
					err.message
				);
				console.error(
					'Hinweis: Läuft die App lokal? Starte sie z. B. mit `npm run dev` oder gib `--url=https://...` an.'
				);
				process.exit(2);
			}

			const actual = String(payload.translation ?? '').trim();
			const check = checkBsToDeOutput(actual, item.bs, payload.matchedGlossary, 'ch');
			const exact = isExactMatch(actual, references);
			const chrf = bestChrF(actual, references);

			records.push({
				id: item.id,
				direction: 'bs-to-de',
				bucket: 'bs→de',
				category: item.category ?? '',
				style,
				sourceText: item.bs,
				de: item.de,
				expected: item.de,
				actual,
				source: payload.source ?? 'unknown',
				model: payload.modelName,
				checks: payload.checks,
				warnings: payload.qualityWarnings,
				corrected: payload.corrected,
				qualityStatus: payload.qualityStatus ?? 'unknown',
				retried: Boolean(payload.retried),
				exactMatch: exact,
				chrF: chrf,
				violations: check.violations.map((v) => ({
					ruleId: v.ruleId,
					found: v.found,
					expected: v.expected,
					hint: v.hint
				}))
			});
		}
	}

	const summaryByBucket = {};
	for (const b of buckets) {
		summaryByBucket[b] = summarize(records.filter((r) => r.bucket === b));
	}
	const overall = summarize(records);

	let baseline = null;
	if (comparePath) {
		baseline = JSON.parse(await fs.readFile(path.resolve(ROOT, comparePath), 'utf8'));
	}

	// Print compact summary table
	console.log('\nErgebnis-Übersicht:');
	console.log('─'.repeat(92));
	console.log(
		`${'Modus'.padEnd(18)} ${'Fälle'.padStart(6)} ${'Exakt %'.padStart(10)} ${'chrF Ø'.padStart(10)} ${'Verboten'.padStart(10)} ${'Unsicher'.padStart(10)} ${'Retries'.padStart(9)}`
	);
	console.log('─'.repeat(92));
	for (const b of buckets) {
		const m = summaryByBucket[b];
		console.log(
			`${b.padEnd(18)} ${String(m.cases).padStart(6)} ${(m.exactMatchRate.toFixed(1) + '%').padStart(10)} ${m.avgChrF.toFixed(2).padStart(10)} ${String(m.totalForbiddenHits).padStart(10)} ${String(m.uncertainCount).padStart(10)} ${String(m.retriedCount).padStart(9)}`
		);
	}
	console.log('─'.repeat(92));
	console.log(
		`${'GESAMT'.padEnd(18)} ${String(overall.cases).padStart(6)} ${(overall.exactMatchRate.toFixed(1) + '%').padStart(10)} ${overall.avgChrF.toFixed(2).padStart(10)} ${String(overall.totalForbiddenHits).padStart(10)} ${String(overall.uncertainCount).padStart(10)} ${String(overall.retriedCount).padStart(9)}`
	);
	console.log('─'.repeat(92));

	const sourceSummary = Object.entries(overall.sources)
		.map(([k, v]) => `${k}: ${v}`)
		.join(' · ');
	console.log(`Quellen: ${sourceSummary}`);

	if (baseline?.overall) {
		const b = baseline.overall;
		console.log('\nVergleich zu Baseline:');
		console.log(
			`  Exakt:    ${overall.exactMatchRate.toFixed(1)}%${formatDelta(overall.exactMatchRate, b.exactMatchRate, '%', false)}`
		);
		console.log(
			`  chrF Ø:   ${overall.avgChrF.toFixed(2)}${formatDelta(overall.avgChrF, b.avgChrF, '', false)}`
		);
		console.log(
			`  Verboten: ${overall.totalForbiddenHits}${formatDelta(overall.totalForbiddenHits, b.totalForbiddenHits, '', true)}`
		);
	}

	const issues = records.filter((r) => r.violations.length > 0 || !r.exactMatch);
	if (issues.length > 0) {
		console.log(`\nAuffällige / nicht-exakte Fälle (${issues.length}):`);
		for (const r of issues) {
			const flag = r.violations.length > 0 ? '[VERBOTEN]' : '[ABWEICHUNG]';
			console.log(`- ${flag} ${r.id} (${r.bucket}, ${r.source}, chrF ${r.chrF.toFixed(1)}):`);
			console.log(`    Eingabe:  ${r.sourceText}`);
			console.log(`    Erwartet: ${r.expected}`);
			console.log(`    Ausgabe:  ${r.actual}`);
			if (r.violations.length > 0) {
				console.log(`    Regeln:   ${r.violations.map((v) => v.hint).join(' | ')}`);
			}
		}
	}

	if (outPath) {
		const report = {
			health,
			raw,
			revision: raw ? process.env.LOCAL_ONNX_REVISION : health.localOnnxRevision,
			timestamp: new Date().toISOString(),
			baseUrl,
			direction: directionArg,
			goldenFile: path.relative(ROOT, goldenPath),
			bsDeGoldenFile: path.relative(ROOT, bsDeGoldenPath),
			overall,
			byBucket: summaryByBucket,
			results: records
		};
		const absOut = path.resolve(ROOT, outPath);
		await fs.writeFile(absOut, JSON.stringify(report, null, 2) + '\n', 'utf8');
		console.log(`\nBericht gespeichert: ${path.relative(ROOT, absOut)}`);
	}

	if (expected) {
		const count = records.filter(
			(r) => r.source === (raw ? 'raw-onnx' : 'server-local-onnx') && r.model === expected
		).length;
		if (!count || count !== Number(getStringFlag('expect-count', String(records.length))))
			throw Error('Unerwarteter Modellanteil: ' + count + '/' + records.length);
	}
	if (failOnForbidden && overall.totalForbiddenHits > 0) {
		process.exit(1);
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
