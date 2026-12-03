#!/usr/bin/env node
/**
 * End-to-End Node.js CPU verification for our packaged ByT5 ONNX INT8 model
 * using the exact @huggingface/transformers v4 + encodeByT5/decodeByT5 code path
 * that runs on Cloudron.
 *
 * Usage:
 *   node scripts/verify-local-onnx.mjs --model ml/artifacts/bebbisch-mt-v2-onnx
 *   node scripts/verify-local-onnx.mjs --model patattzel/bebbisch-mt-v2-onnx
 */

import path from 'node:path';
import { AutoModelForSeq2SeqLM, Tensor, env } from '@huggingface/transformers';
import {
	cleanModelTranslation,
	decodeByT5,
	encodeByT5,
	formatByT5Input
} from '../src/lib/shared/localModelProtocol.ts';

function getArg(flag, fallback) {
	const idx = process.argv.indexOf(flag);
	if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
	const pref = `${flag}=`;
	const hit = process.argv.find((a) => a.startsWith(pref));
	return hit ? hit.slice(pref.length) : fallback;
}

const modelArg = getArg('--model', process.env.LOCAL_ONNX_MODEL || 'patattzel/bebbisch-mt-v2-onnx');
const dtype = getArg('--dtype', 'q8');
const isLocal =
	modelArg.startsWith('/') ||
	modelArg.startsWith('./') ||
	modelArg.startsWith('../') ||
	modelArg.startsWith('ml/');

env.allowLocalModels = isLocal;
env.allowRemoteModels = !isLocal;
env.cacheDir = path.resolve('.cache/models');

const modelRef = isLocal ? path.resolve(modelArg) : modelArg;
console.log(`[Verify Node.js ONNX] Lade ${modelRef} (dtype=${dtype}, device=cpu) ...`);

const tLoad = performance.now();
const model = await AutoModelForSeq2SeqLM.from_pretrained(modelRef, {
	dtype,
	device: 'cpu'
});
console.log(`[Verify Node.js ONNX] Modell geladen in ${Math.round(performance.now() - tLoad)} ms.\n`);

const samples = [
	{ text: 'Hallo ich bin Patrick', direction: 'de-to-bs', style: 'modern' },
	{ text: 'Hallo ich bin Patrick', direction: 'de-to-bs', style: 'traditional' },
	{ text: 'Wir gehen am Samstag mit dem Tram nach Riehen.', direction: 'de-to-bs', style: 'modern' },
	{
		text: 'Wir gehen am Samstag mit dem Tram nach Riehen.',
		direction: 'de-to-bs',
		style: 'traditional'
	},
	{
		text: 'Meine Grossmutter hat mir ein Stück Kuchen gegeben.',
		direction: 'de-to-bs',
		style: 'modern'
	},
	{
		text: 'Meine Grossmutter hat mir ein Stück Kuchen gegeben.',
		direction: 'de-to-bs',
		style: 'traditional'
	},
	{
		text: 'Ych ha myy Billett im Dram vor em Zmiddaag verloore.',
		direction: 'bs-to-de',
		style: 'traditional'
	}
];

for (const s of samples) {
	const prompt = formatByT5Input(s.text, s.direction, s.style);
	const t0 = performance.now();
	const { inputIds, attentionMask } = encodeByT5(prompt, 320);
	const output = await model.generate({
		inputs: new Tensor('int64', inputIds, [1, inputIds.length]),
		attention_mask: new Tensor('int64', attentionMask, [1, attentionMask.length]),
		max_new_tokens: 200,
		num_beams: 2,
		do_sample: false
	});
	const raw = output?.data ? decodeByT5(output.data) : decodeByT5(output.tolist()[0]);
	const clean = cleanModelTranslation(raw);
	const ms = Math.round(performance.now() - t0);
	console.log(`[${s.direction}:${s.style}] (${ms} ms)`);
	console.log(`  IN : ${s.text}`);
	console.log(`  OUT: ${clean}\n`);
}
