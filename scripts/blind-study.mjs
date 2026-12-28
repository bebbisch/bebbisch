// Usage: node scripts/blind-study.mjs prepare <dir> <local-url> [<second-local-url>]
// Reviewers receive only A.json or B.json. A third reviewer gets conflicts.json.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, randomInt } from 'node:crypto';
import assert from 'node:assert/strict';
const [action, dir, ...urls] = process.argv.slice(2);
const read = async (name) => JSON.parse(await fs.readFile(path.join(dir, name + '.json'), 'utf8'));
const write = (name, rows) =>
	fs.writeFile(path.join(dir, name + '.json'), JSON.stringify(rows, null, 2) + '\n', { flag: 'wx' });
const fields = ['criticalMeaning', 'omission', 'natural', 'styleAccepted'];
const shuffled = (items) => {
	const rows = [...items];
	for (let i = rows.length - 1; i > 0; i--) {
		const j = randomInt(i + 1);
		[rows[i], rows[j]] = [rows[j], rows[i]];
	}
	return rows;
};
if (action === 'prepare') {
	assert.ok(urls.length);
	await fs.mkdir(dir, { recursive: true });
	const base = (await fs.readFile('data/eval/blind-v1.jsonl', 'utf8'))
		.trim()
		.split('\n')
		.map((s) => JSON.parse(s));
	const cases = [],
		key = {};
	for (const url of urls) {
		assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
		const meta = await (await fetch(new URL('/api/health', url))).json();
		assert.ok(meta.ok && !meta.llmConfigured);
		for (const item of base)
			for (const style of item.de ? ['modern', 'traditional'] : ['modern']) {
				const input = { direction: item.de ? 'de-to-bs' : 'bs-to-de', style, text: item.de ?? item.bs };
				const response = await fetch(new URL('/api/translate', url), {
					method: 'POST',
					body: JSON.stringify(input),
					headers: { 'Content-Type': 'application/json' }
				});
				assert.ok(response.ok);
				const out = await response.json();
				const id = randomUUID();
				key[id] = {
					url,
					build: meta.buildId,
					model: out.modelName,
					revision: meta.localOnnxRevision,
					source: out.source,
					group: item.group,
					case: item.id,
					warnings: out.qualityWarnings ?? []
				};
				cases.push({
					id,
					text: input.text,
					target: item.de ? style : 'de-CH',
					translation: out.translation,
					...Object.fromEntries(fields.map((f) => [f, null]))
				});
			}
	}
	await write('key', key);
	for (const reviewer of ['A', 'B']) await write(reviewer, shuffled(cases));
	console.log(cases.length, 'outputs per reviewer');
} else {
	assert.ok(['compare', 'score'].includes(action));
	const key = await read('key');
	const load = async (f) => Object.fromEntries((await read(f)).map((row) => [row.id, row]));
	const a = await load('A'),
		b = await load('B'),
		third = action === 'score' ? await load('conflicts') : {};
	const conflicts = [],
		scores = {};
	for (const [id, meta] of Object.entries(key)) {
		for (const f of fields)
			assert.ok(
				[a[id]?.[f], b[id]?.[f]].every((v) => typeof v === 'boolean'),
				'Incomplete ratings: ' + id
			);
		let rating = a[id];
		if (fields.some((f) => a[id][f] !== b[id][f])) {
			if (action === 'compare') {
				conflicts.push({ ...rating, ...Object.fromEntries(fields.map((f) => [f, null])) });
				continue;
			}
			rating = third[id];
			assert.ok(
				fields.every((f) => typeof rating?.[f] === 'boolean'),
				'Missing adjudication: ' + id
			);
		}
		const score = (scores[meta.url] ??= {
			n: 0,
			critical: 0,
			omissions: 0,
			accepted: 0,
			natural: 0,
			errors: 0,
			warnedErrors: 0,
			warnings: 0
		});
		score.n++;
		score.accepted += Number(rating.styleAccepted);
		score.critical += Number(rating.criticalMeaning);
		score.natural += Number(rating.natural);
		score.omissions += Number(rating.omission);
		const error = rating.criticalMeaning || rating.omission;
		if (error) score.errors++;
		if (meta.warnings.length) {
			score.warnings++;
			if (error) score.warnedErrors++;
		}
	}
	if (action === 'compare') await write('conflicts', conflicts);
	else {
		for (const r of Object.values(scores)) {
			r.criticalPer100 = (100 * r.critical) / r.n;
			r.acceptance = r.accepted / r.n;
			r.warningRecall = r.errors ? r.warnedErrors / r.errors : null;
			r.warningPrecision = r.warnings ? r.warnedErrors / r.warnings : null;
		}
		console.log(JSON.stringify(scores, null, 2));
	}
}
