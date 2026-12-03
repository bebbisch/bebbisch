import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLiveTranslatePlan, detectDirectionHint } from '../src/lib/shared/liveTranslate.ts';

test('liveTranslate: skips empty and 1-character fragments', () => {
	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: '',
			lastTranslatedKey: '',
			currentKey: 'server|de-to-bs|modern|'
		}),
		{ shouldTranslate: false, delayMs: 0 }
	);

	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: 'H',
			lastTranslatedKey: '',
			currentKey: 'server|de-to-bs|modern|H'
		}),
		{ shouldTranslate: false, delayMs: 0 }
	);

	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: 'H ',
			lastTranslatedKey: '',
			currentKey: 'server|de-to-bs|modern|H'
		}),
		{ shouldTranslate: false, delayMs: 0 }
	);
});

test('liveTranslate: waits for longer pause mid-word and triggers faster on word boundary or paste', () => {
	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: 'Hall',
			lastTranslatedKey: '',
			currentKey: 'server|de-to-bs|modern|Hall',
			inputType: 'insertText'
		}),
		{ shouldTranslate: true, delayMs: 950 }
	);

	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: 'Hallo ',
			lastTranslatedKey: '',
			currentKey: 'server|de-to-bs|modern|Hallo',
			inputType: 'insertText'
		}),
		{ shouldTranslate: true, delayMs: 350 }
	);

	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: 'Hallo ich bin Patrick.',
			lastTranslatedKey: '',
			currentKey: 'server|de-to-bs|modern|Hallo ich bin Patrick.',
			inputType: 'insertText'
		}),
		{ shouldTranslate: true, delayMs: 350 }
	);

	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: 'Hallo ich bin Patrick',
			lastTranslatedKey: '',
			currentKey: 'server|de-to-bs|modern|Hallo ich bin Patrick',
			inputType: 'insertFromPaste'
		}),
		{ shouldTranslate: true, delayMs: 120 }
	);
});

test('liveTranslate: skips redundant request when trimmed text is already translated', () => {
	assert.deepEqual(
		computeLiveTranslatePlan({
			rawText: 'Hallo ',
			lastTranslatedKey: 'server|de-to-bs|modern|Hallo',
			currentKey: 'server|de-to-bs|modern|Hallo',
			inputType: 'insertText'
		}),
		{ shouldTranslate: false, delayMs: 0 }
	);
});

test('detectDirectionHint: suggests switching direction for Basel words typed in DE box (including Nastuch ≈ Nastuech)', () => {
	const sampleEntries = [
		{
			de: 'Taschentuch',
			bsModern: 'Naselümpe',
			bsTraditional: 'Naaseduech',
			variantsModern: ['Täschlituech', 'Nastuech'],
			variantsTraditional: ['Naaseduech', 'Nastuech']
		},
		{
			de: 'Regenschirm',
			bsModern: 'Schirm',
			bsTraditional: 'Baaräbli',
			variantsModern: ['Barabli'],
			variantsTraditional: ['Barabli', 'Schirm']
		}
	];

	assert.deepEqual(detectDirectionHint('Nastuch', 'de-to-bs', 'modern', sampleEntries), {
		suggestedDirection: 'bs-to-de',
		matchedTerm: 'Nastuech',
		translatedTerm: 'Taschentuch'
	});

	assert.deepEqual(detectDirectionHint('Baaräbli', 'de-to-bs', 'modern', sampleEntries), {
		suggestedDirection: 'bs-to-de',
		matchedTerm: 'Baaräbli',
		translatedTerm: 'Regenschirm'
	});

	// Already in the right direction -> no hint
	assert.equal(detectDirectionHint('Taschentuch', 'de-to-bs', 'modern', sampleEntries), null);

	// High German word typed in BS -> DE box -> suggests DE -> BS
	assert.deepEqual(detectDirectionHint('Regenschirm', 'bs-to-de', 'traditional', sampleEntries), {
		suggestedDirection: 'de-to-bs',
		matchedTerm: 'Regenschirm',
		translatedTerm: 'Baaräbli'
	});
});
