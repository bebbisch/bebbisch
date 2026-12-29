import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { groupedSplits, assertDisjoint, released, conflictsFor } from '../scripts/corpus-integrity.mjs';
import {
	overlapsHoldout,
	buildHoldoutKeySet,
	toByT5Samples,
	toChatSftSamples,
	toGrpoPrompts
} from '../src/lib/shared/trainingData.ts';
import { profiles } from '../src/lib/shared/profiles.ts';
const row = {
	id: 'sample',
	de: 'Beispiel',
	entryType: 'word',
	bsModern: 'Biispil',
	bsTraditional: '',
	variantsModern: [],
	variantsTraditional: [],
	sourceName: 'Test',
	sourceLicense: 'CC BY-SA 4.0',
	status: 'verified'
};
test('A versioned training release needs explicit permission and approval of each form', () => {
	const r = {
		schema_version: 2,
		training_approved: true,
		status: 'verified',
		source_name: row.sourceName,
		source_license: row.sourceLicense,
		de: row.de,
		bs_modern: row.bsModern,
		form_reviews: { 'modern:Biispil': 'editorial' }
	};
	assert.ok(released(r));
	for (const patch of [
		{ training_approved: false },
		{ status: 'community' },
		{ schema_version: 1 },
		{ bs_traditional: 'Byyspil' },
		{ variants: { bs_modern: ['Bispil'] } }
	])
		assert.equal(released({ ...r, ...patch }), false);
	for (const pair of [row, { ...row, bsModern: '', bsTraditional: 'Byyspil' }]) {
		assert.equal(toByT5Samples(pair).length, 2);
		assert.equal(toChatSftSamples(pair).length, 2);
		assert.equal(toGrpoPrompts(pair).length, 2);
	}
});
test('Transitive split, hidden variants and conflicting targets', () => {
	const rows = [
		row,
		{ ...row, de: 'Exempel', bsModern: 'Ebbi', variantsModern: ['Biispil'], family: 'x' },
		{ ...row, de: 'Drittes', bsModern: 'Nüüs', family: 'x' }
	];
	const split = groupedSplits(rows, 0.5);
	assert.equal(new Set(split.values()).size, 1);
	assert.ok(overlapsHoldout(rows[1], buildHoldoutKeySet([{ bs: 'Biispil' }])));
	assert.throws(() => assertDisjoint([row], [{ de: 'Beispiel!' }], (r) => r.de));
	assert.equal(
		conflictsFor([
			{ input: 'Dyyr', target: 'Tür' },
			{ input: 'dyyr', target: 'teuer' }
		]).length,
		1
	);
});
test('Style preferences agree with the curated primary forms', () => {
	const glossary = JSON.parse(fs.readFileSync('data/core-glossary.json', 'utf8'));
	for (const [lemma, p] of Object.entries(profiles)) {
		const e = glossary.find((e) => e.de.toLowerCase() === lemma);
		assert.equal(p.modern.preferred, e.bs_modern);
		assert.equal(p.traditional.preferred, e.bs_traditional);
	}
});
test('Blind candidates stay balanced and unreviewed', () => {
	const rows = fs
		.readFileSync('data/eval/blind-v1.jsonl', 'utf8')
		.trim()
		.split('\n')
		.map((l) => JSON.parse(l));
	assert.equal(new Set(rows.map((r) => r.de ?? r.bs)).size, 120);
	for (const name of new Set(rows.map((r) => r.group))) {
		for (const lang of ['de', 'bs'])
			assert.equal(rows.filter((r) => r.group === name && r[lang] && !r.reviewed).length, 10);
	}
});

test('Pilot direction, original and family are explicit in every format', () => {
	const tasks = JSON.parse(fs.readFileSync('data/sentence-tasks.json', 'utf8'));
	assert.equal(new Set(tasks.map((t) => t.id)).size, 60);
	assert.equal(new Set(tasks.map((t) => t.topic)).size, 6);
	for (const t of tasks) {
		const bsModern = t.first === 'traditional' ? '' : 'Mir gönd go singe.';
		const bsTraditional = t.first === 'modern' ? '' : 'Myr geen go singe.';
		const allowedTasks = t.first === 'de' ? ['de2bs_modern', 'de2bs_trad'] : ['bs2de'];
		const pair = {
			...row,
			bsModern,
			bsTraditional,
			de: 'Wir gehen singen.',
			entryType: 'phrase',
			allowedTasks
		};
		const r = {
			schema_version: 2,
			entry_type: 'phrase',
			source_name: 'Bebbisch.ch Satzwerkstatt',
			source_license: row.sourceLicense,
			training_approved: true,
			status: 'verified',
			id: 'pilot-' + t.id + '-1',
			template_family: 'pilot/' + t.family,
			task_id: t.id,
			topic: t.topic,
			original_language: t.first,
			allowed_tasks: allowedTasks,
			de: pair.de,
			bs_modern: bsModern,
			bs_traditional: bsTraditional,
			form_reviews: { ['modern:' + bsModern]: 'editorial', ['traditional:' + bsTraditional]: 'editorial' }
		};
		assert.ok(released(r));
		for (const patch of [
			{ allowed_tasks: undefined },
			{ template_family: 'other' },
			{ de: t.prompt },
			{ form_reviews: {} },
			{ source_license: '' }
		]) {
			assert.equal(released({ ...r, ...patch }), false);
		}
		assert.deepEqual(
			toByT5Samples(pair).map((r) => r.task),
			allowedTasks
		);
		assert.deepEqual(
			toChatSftSamples(pair).map((r) => r.task),
			allowedTasks
		);
		assert.deepEqual(
			toGrpoPrompts(pair).map((r) => r.direction),
			allowedTasks.map((x) => (x === 'bs2de' ? 'bs-to-de' : 'de-to-bs'))
		);
	}
});
