import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSegments, readGenerated, sameLiterals, translateSegments } from '../src/lib/shared/segments.ts';
import { encodeByT5 } from '../src/lib/shared/localModelProtocol.ts';
import { reviewForms, reviewOf, wordsInText } from '../src/lib/shared/lexicon.ts';
import { assess } from '../src/lib/shared/quality.ts';
import { TranslationSession } from '../src/lib/shared/requests.ts';
import { translateOffline } from '../src/lib/shared/offlineTranslator.ts';
import { checkDialectOutput } from '../src/lib/shared/dialectCheck.ts';
const p = { text: 'Hallo', engine: 'server', style: 'modern', direction: 'de-to-bs' } as const;
const word = {
	id: 1,
	status: 'community',
	de: 'heute',
	entryType: 'word',
	bsModern: 'hüt',
	bsTraditional: 'hyt',
	variantsModern: [],
	variantsTraditional: [],
	upvotes: 1,
	downvotes: 0,
	notes: '',
	sourceName: '',
	sourceUrl: '',
	sourceLicense: '',
	grammarTags: []
};
test('Every source byte is accounted for, including blank lines, emoji and oversized tokens', () => {
	for (const text of [
		'Sali!\r\n\r\nWie goots?\n',
		'🧀 Öpfel. '.repeat(200),
		'ä'.repeat(2000),
		'3. Mai 2027. Dienstag!',
		'a '.repeat(1000)
	]) {
		const parts = planSegments(text);
		assert.equal(parts.map((v) => v.text).join(''), text);
		for (const v of parts) if (!v.literal) assert.ok(Buffer.byteLength(v.text) <= 136);
	}
	assert.throws(() => encodeByT5('ä'.repeat(160)), RangeError);
	assert.equal(readGenerated([0, 78]), null);
	assert.equal(readGenerated(encodeByT5('ü').inputIds), 'ü');
});
test('Numbers, links and postal references are preserved or trigger a smaller retry', async () => {
	const text = 'Bestelle AB-4711 bis 03.04.2027 über https://example.org/ab-4711.\nUm 14:37 am Brunnen 83.';
	const out = await translateSegments({ ...p, text }, async (input) =>
		input.replace(/^\S+ /, '').replace(/\d/g, 'X')
	);
	assert.ok(out.retried);
	assert.ok(sameLiterals(text, out.translation));
	assert.match(out.translation, /\n/);
	assert.ok(!sameLiterals('Gleis 7, nicht 17', 'Gleis 17, nicht 7'));
	const failed = await translateSegments({ ...p, text: 'sehr langer Abschnitt' }, async () => null);
	assert.ok(failed.warnings.length);
	assert.equal(failed.translation, 'sehr langer Abschnitt');
});
test('Cancellation stops between segments', async () => {
	const c = new AbortController();
	let count = 0;
	await assert.rejects(
		translateSegments(
			{ ...p, text: 'Sali. Sali.' },
			async () => {
				count++;
				c.abort();
				return 'Hallo';
			},
			c.signal
		),
		{ name: 'AbortError' }
	);
	assert.equal(count, 1);
});
test('Reversed arrival, single-character input, change of mode and style cannot revive previous actions', async () => {
	const s = new TranslationSession<string>();
	for (const next of [
		{ ...p, text: 'X' },
		{ ...p, engine: 'browser' as const },
		{ ...p, style: 'traditional' as const },
		{ ...p, direction: 'bs-to-de' as const }
	]) {
		const first = s.begin(p);
		const late = Promise.resolve().then(() => first.commit(next, 'alt'));
		assert.ok(s.begin(next).commit(next, 'neu'));
		assert.equal(await late, false);
	}
	const initial = s.begin(p);
	assert.ok(initial.commit(p, 'modern'));
	s.begin({ ...p, style: 'traditional' });
	assert.equal(s.begin(p).cached, 'modern');
	s.invalidate(true);
	assert.equal(s.begin(p).cached, undefined);
});
test('Dictionary identity, source language, per-form status and ordered chips', () => {
	const w = { ...word, reviews: reviewForms(word, 'open') };
	w.reviews['modern:hüt'] = 'community';
	assert.equal(reviewOf(w, 'traditional', 'hyt'), 'open');
	assert.equal(translateOffline('heute', 'de-to-bs', 'modern', [w]).qualityStatus, 'verified');
	assert.equal(translateOffline('heute', 'de-to-bs', 'traditional', [w]).qualityStatus, 'unverified');
	assert.equal(translateOffline('hyt', 'de-to-bs', 'modern', [w]).source, 'offline-glossary');
	assert.equal(
		translateOffline('heute', 'de-to-bs', 'modern', [{ ...w, bsModern: '' }]).source,
		'offline-glossary'
	);
	assert.deepEqual(
		wordsInText('Ych bi hyt do', 'bs-to-de', 'modern', [w, w]).map((v) => v.matchedForm),
		['hyt']
	);
	assert.deepEqual(wordsInText('nicht', 'de-to-bs', 'modern', [{ ...w, de: 'Nichte' }]), []);
	assert.ok(checkDialectOutput('S Kind goot hyt nid in d Schuel.', 'traditional').ok);
});
test('Semantic guards distinguish context, Swiss vocabulary, repetition and missing negation', () => {
	assert.equal(
		assess({ ...p, text: 'Wenn das Tram ausfällt' }, 'Wenn s Tram uffallt', []).translation,
		'Wenn s Tram uusfallt'
	);
	assert.equal(assess({ ...p, text: 'Wenn es auffällt' }, 'Wenn s uffallt', []).translation, 'Wenn s uffallt');
	assert.ok(assess({ ...p, text: 'Heute nicht' }, 'Hüt', []).checks.meaning.length);
	assert.ok(assess({ ...p, text: 'hell und warm' }, 'warm und warm', []).checks.completeness.length);
	const rev = { ...p, direction: 'bs-to-de' as const, text: 'S Veelo het e Blatte.' };
	assert.equal(assess(rev, 'Das Velo hat ein Blatt.', []).translation, 'Das Velo hat einen Platten.');
	assert.equal(
		assess({ ...rev, text: 'E Blatt Papier' }, 'Ein Blatt Papier', []).translation,
		'Ein Blatt Papier'
	);
	assert.deepEqual(assess(rev, 'Das Velo hat einen Platten.', []).checks.style, []);
});

test('Numbers keep their object and punctuation even when the model refuses numerals', async () => {
	const text = 'Treffen um 14:37 Uhr beim Brunnen Nummer 83. Auf Gleis 7, nicht auf Gleis 17.';
	const out = await translateSegments({ ...p, text }, async (v) =>
		v.replace(/^\S+ /, '').replace(/\d+/g, '').replace('nicht', 'nid')
	);
	assert.match(out.translation, /14:37 Uhr bim Brunne Nummer 83/);
	assert.match(out.translation, /Gläis 7, nid uf Gläis 17/);
});
test('Open and editorial forms do not share trust, omitted modality prompts review', () => {
	const mixed = { ...word, status: 'verified', reviews: reviewForms(word, 'open') };
	mixed.reviews['modern:hüt'] = 'editorial';
	assert.equal(
		assess({ ...p, text: 'heute', style: 'traditional' }, 'hyt', [], [], mixed).qualityStatus,
		'unverified'
	);
	assert.ok(assess({ ...p, text: 'Wir möchten einkaufen.' }, 'Mir poschte.', []).checks.meaning.length);
});
