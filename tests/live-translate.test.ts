import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLiveTranslatePlan } from '../src/lib/shared/liveTranslate.ts';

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
