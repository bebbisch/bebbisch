import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeLookupText } from '../src/lib/shared/alemannicPhonetics.ts';
import { buildHoldoutKeySet, overlapsHoldout } from '../src/lib/shared/trainingData.ts';
import { checkForSensitiveData } from '../src/lib/shared/pii.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');

const VALID_CATEGORIES = new Set([
	'alltag',
	'essen',
	'unterwegs',
	'familie',
	'arbeit',
	'gefuehle',
	'redewendungen'
]);

async function readJsonl(filePath: string) {
	const raw = await fs.readFile(filePath, 'utf8');
	return raw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => JSON.parse(l));
}

test('training-prompts.json: contains clean, unique, PII-free prompts with zero held-out eval leakage', async () => {
	const prompts = JSON.parse(
		await fs.readFile(path.join(DATA_DIR, 'training-prompts.json'), 'utf8')
	) as Array<{ id: string; entryType: 'word' | 'phrase'; category: string; de: string }>;

	assert.ok(prompts.length >= 400, `Expected at least 400 prompts, got ${prompts.length}`);
	const words = prompts.filter((p) => p.entryType === 'word');
	const phrases = prompts.filter((p) => p.entryType === 'phrase');
	assert.ok(words.length >= 250, `Expected at least 250 word prompts, got ${words.length}`);
	assert.ok(phrases.length >= 120, `Expected at least 120 phrase prompts, got ${phrases.length}`);

	const [evalDeBs, evalBsDe] = await Promise.all([
		readJsonl(path.join(DATA_DIR, 'eval/de-bs-golden.jsonl')),
		readJsonl(path.join(DATA_DIR, 'eval/bs-de-golden.jsonl'))
	]);
	const holdoutKeys = buildHoldoutKeySet([...evalDeBs, ...evalBsDe]);

	const seenIds = new Set<string>();
	const seenDe = new Set<string>();

	for (const p of prompts) {
		assert.ok(!seenIds.has(p.id), `Duplicate prompt id: ${p.id}`);
		seenIds.add(p.id);
		assert.ok(p.entryType === 'word' || p.entryType === 'phrase', `Invalid entryType on ${p.id}`);
		assert.ok(VALID_CATEGORIES.has(p.category), `Invalid category ${p.category} on ${p.id}`);
		assert.ok(!p.de.includes('ß'), `Prompt contains ß instead of Swiss ss: ${p.de}`);

		const norm = normalizeLookupText(p.de);
		assert.ok(!seenDe.has(norm), `Duplicate prompt de text: ${p.de}`);
		seenDe.add(norm);

		assert.equal(
			overlapsHoldout(
				{ de: p.de, bsModern: '', bsTraditional: '', entryType: p.entryType },
				holdoutKeys
			),
			false,
			`Prompt overlaps held-out eval set: ${p.de}`
		);

		const pii = checkForSensitiveData(p.de);
		assert.equal(pii.ok, true, `PII detected in prompt ${p.id}: ${pii.reasons.join(', ')}`);
	}
});
