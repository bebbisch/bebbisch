import test from 'node:test';
import assert from 'node:assert/strict';
import {
	buildCausalSftMessages,
	cleanModelTranslation,
	decodeByT5,
	encodeByT5,
	formatByT5Input,
	inferLocalModelArch,
	isCollapsedTranslation,
	restoreLenitedProperNames,
	splitClausesForRetry,
	splitSentencesForModel
} from '../src/lib/shared/localModelProtocol.ts';

test('localModelProtocol: infers ByT5, fine-tuned Bebbisch Causal SFT, and generic fallback models accurately', () => {
	assert.equal(inferLocalModelArch('bebbisch/bebbisch-byt5-small-onnx'), 'byt5');
	assert.equal(inferLocalModelArch('google/byt5-small'), 'byt5');
	assert.equal(inferLocalModelArch('bebbisch/bebbisch-mt-v1-onnx'), 'byt5');
	assert.equal(inferLocalModelArch('bebbisch/bebbisch-qwen3-0.6b-onnx'), 'causal-sft');
	assert.equal(inferLocalModelArch('bebbisch/bebbisch-mt-v1-onnx', 'causal'), 'causal-sft');
	assert.equal(inferLocalModelArch('onnx-community/Qwen2.5-0.5B-Instruct'), 'causal-generic');
	assert.equal(inferLocalModelArch('custom-model', 'causal'), 'causal-sft');
});

test('localModelProtocol: encodeByT5 and decodeByT5 match Hugging Face ByT5 UTF-8 byte offsets', () => {
	const prompt = '<de2bs_mod> Grüezi, gön mir hüt uff Basel?';
	const { inputIds, attentionMask } = encodeByT5(prompt);
	assert.equal(inputIds.length, attentionMask.length);
	// '<' is ASCII 60 -> 60 + 3 = 63, trailing EOS = 1
	assert.equal(inputIds[0], 63n);
	assert.equal(inputIds[inputIds.length - 1], 1n);
	assert.equal(attentionMask[inputIds.length - 1], 1n);

	// Round-trip including leading decoder_start_token_id=0 and trailing pad=0 after EOS=1
	const generated = [0n, ...inputIds, 0n, 99n];
	assert.equal(decodeByT5(generated), prompt);
});

test('localModelProtocol: formats ByT5 prefixes and compact SFT chat messages matching Python training scripts', () => {
	assert.equal(
		formatByT5Input('Wir gehen heute einkaufen.', 'de-to-bs', 'modern'),
		'<de2bs_mod> Wir gehen heute einkaufen.'
	);
	assert.equal(
		formatByT5Input('Wir gehen heute einkaufen.', 'de-to-bs', 'traditional'),
		'<de2bs_trad> Wir gehen heute einkaufen.'
	);
	assert.equal(
		formatByT5Input('Myr geen hyt go poschte.', 'bs-to-de', 'traditional'),
		'<bs2de> Myr geen hyt go poschte.'
	);

	const msgs = buildCausalSftMessages('Kommst du morgen?', 'de-to-bs', 'traditional');
	assert.equal(msgs.length, 2);
	assert.equal(msgs[0].role, 'system');
	assert.equal(msgs[1].content, '[DE→BS:trad] Kommst du morgen?');
});

test('localModelProtocol: sentence splitter preserves Swiss ordinals and abbreviations', () => {
	const text =
		'Im 14. Joorhundert isch Basel stark gwaggse. Das isch z.B. am Rhy guet sichtbar! Chunsch morn au?';
	const parts = splitSentencesForModel(text);
	assert.equal(parts.length, 3);
	assert.equal(parts[0], 'Im 14. Joorhundert isch Basel stark gwaggse.');
	assert.equal(parts[1], 'Das isch z.B. am Rhy guet sichtbar!');
	assert.equal(parts[2], 'Chunsch morn au?');
});

test('localModelProtocol: cleanModelTranslation strips <think> blocks, fences, prefixes, and stray quotes', () => {
	assert.equal(
		cleanModelTranslation('<think>reasoning here</think>\nÜbersetzung: «Ych reed Baseldytsch.»'),
		'Ych reed Baseldytsch.'
	);
	assert.equal(
		cleanModelTranslation('```text\nMir gön hüt go poschte.\n```\nExtra Hinweis'),
		'Mir gön hüt go poschte.'
	);
});

test('localModelProtocol: detects ByT5 single-word collapses and splits complex em-dash/& clauses for retry', () => {
	const src =
		'Open-Source-Community-Übersetzer für Baslerdütsch & traditionelles Baseldytsch — von allen, für alle.';
	assert.equal(isCollapsedTranslation(src, 'Bützgi'), true);
	assert.equal(isCollapsedTranslation(src, ''), true);
	assert.equal(
		isCollapsedTranslation(
			'Mit Bewertungen, Grammatik und Vision für offene Mundart-Sprachmodelle (STT/TTS).',
			'Mit Bewärtige, Grammatik und Vision für offeni Mundart-Sprachmodell (STT/TTS).'
		),
		false
	);

	const clauses = splitClausesForRetry(src);
	assert.equal(clauses.length, 3);
	assert.equal(clauses[0].text, 'Open-Source-Community-Übersetzer für Baslerdütsch');
	assert.equal(clauses[0].joiner, ' & ');
	assert.equal(clauses[1].text, 'traditionelles Baseldytsch');
	assert.equal(clauses[1].joiner, ' — ');
	assert.equal(clauses[2].text, 'von allen, für alle.');
});

test('localModelProtocol: restores lenited person names without touching ordinary Basel nouns', () => {
	assert.equal(
		restoreLenitedProperNames('Hallo mein name ist Patrick', 'Hallo mi namm isch Batrigg'),
		'Hallo mi namm isch Patrick'
	);
	assert.equal(
		restoreLenitedProperNames('Ich heisse Thomas und wohne hier.', 'Ich haiss Domas und wohn do.'),
		'Ich haiss Thomas und wohn do.'
	);
	assert.equal(
		restoreLenitedProperNames('Hallo Peter!', 'Sali Beter!'),
		'Sali Peter!'
	);
	// Must NOT revert genuine Basel nouns like Tram -> Dram
	assert.equal(
		restoreLenitedProperNames('Das ist das Tram nach Riehen.', 'Daas isch s Dram uff Rieche.'),
		'Daas isch s Dram uff Rieche.'
	);
});

