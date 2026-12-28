// Measure only the fixed public fixtures on a local build. Never emit source or result texts.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4188');
const rounds = Number(process.argv[3] ?? 3);
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname));
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 100);
async function health() {
	const res = await fetch(new URL('/api/health', origin), { redirect: 'error' });
	const meta = await res.json();
	assert.ok(meta.ok && !meta.llmConfigured, 'Use a local build without third party translation APIs');
	return meta;
}
const samples = (await fs.readFile('data/eval/regressions.jsonl', 'utf8'))
	.trim()
	.split('\n')
	.map((s) => JSON.parse(s))
	.reverse();
samples.unshift({ de: 'Ich warte beim Kiosk.' });
const groups = new Map();
const build = await health();
for (let round = 0; round < rounds; round++)
	for (const sample of samples) {
		const state = await health();
		assert.equal(state.buildId, build.buildId);
		const length = sample.de.length < 40 ? 'short' : sample.de.length < 200 ? 'medium' : 'long';
		const start = performance.now();
		const res = await fetch(new URL('/api/translate', origin), {
			method: 'POST',
			redirect: 'error',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ text: sample.de, style: 'modern', direction: 'de-to-bs' })
		});
		assert.equal(res.status, 200);
		const result = await res.json();
		const elapsed = performance.now() - start;
		const timing = res.headers.get('server-timing') ?? '';
		const queue = Number(/queue;dur=(\d+)/.exec(timing)?.[1]);
		assert.ok(Number.isFinite(queue));
		const group = [
			state.localOnnxModel ?? 'rules',
			state.localOnnxConfigured ? (state.localOnnxState.ready ? 'warm' : 'cold') : 'n/a',
			length
		].join(' ');
		if (!groups.has(group)) groups.set(group, []);
		groups
			.get(group)
			.push({ elapsed, queue, fallback: result.source === 'glossary-fallback', source: result.source });
	}
const report = {
	build: build.buildId,
	revision: build.localOnnxRevision,
	database: build.database,
	groups: {}
};
for (const [key, records] of groups) {
	const n = records.length;
	const quantile = (field, q) =>
		Math.round(records.map((r) => r[field]).sort((a, b) => a - b)[Math.ceil(n * q) - 1]);
	report.groups[key] = {
		n,
		medianMs: quantile('elapsed', 0.5),
		p95Ms: quantile('elapsed', 0.95),
		queueP95Ms: quantile('queue', 0.95),
		ruleResponses: records.filter((r) => r.fallback).length,
		sources: [...new Set(records.map((r) => r.source))]
	};
}
console.log(JSON.stringify(report, null, 2));
