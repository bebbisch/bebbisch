import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLabel, hasSuspiciousFormArtifacts } from '../src/lib/shared/lexicon.ts';
import { computeTrainingReadiness, TRAINING_TARGET_POINTS } from '../src/lib/shared/trainingReadiness.ts';
import { checkRateLimit, resetRateLimitsForTest, resolveClientIp } from '../src/lib/server/rateLimit.ts';
import { ruleBasedFallback } from '../src/lib/shared/rules.ts';
import {
	countOppositeStylePrompts,
	filterDeckPrompts,
	promptMatchesStyleChoice,
	resolveCardStyle,
	type FilterableDeckPrompt
} from '../src/lib/shared/trainingDeckFlow.ts';
import type { GlossaryLikeEntry } from '../src/lib/shared/offlineTranslator.ts';

test('cleanLabel strips SDS outline prefixes (a), b), 1), II.) and trailing phonetic markers', () => {
	assert.equal(cleanLabel('a) irgendwas im Wörterbuch'), 'irgendwas im Wörterbuch');
	assert.equal(cleanLabel('b) die hochstenglige Schlüsselblume'), 'die hochstenglige Schlüsselblume');
	assert.equal(cleanLabel('(c) dritte Bedeutung'), 'dritte Bedeutung');
	assert.equal(cleanLabel('1) erste Variante'), 'erste Variante');
	assert.equal(cleanLabel('2. zweite Variante'), 'zweite Variante');
	assert.equal(cleanLabel("II. 'Eschtrich"), 'Eschtrich');
	assert.equal(cleanLabel('II. a) geschachtelte Gliederung'), 'geschachtelte Gliederung');
	assert.equal(cleanLabel("schon' –\u0301"), 'schon');
	// Ordinary words starting with letters or parentheses remain untouched
	assert.equal(cleanLabel('Abendessen'), 'Abendessen');
	assert.equal(cleanLabel('Basel (Stadt)'), 'Basel (Stadt)');
});

test('hasSuspiciousFormArtifacts detects leftover outline prefixes and phonetic notes for moderators', () => {
	assert.equal(
		hasSuspiciousFormArtifacts({
			de: 'a) irgendwas',
			bsModern: 'ebbis',
			bsTraditional: 'eppis',
			variantsModern: [],
			variantsTraditional: []
		}),
		true
	);
	assert.equal(
		hasSuspiciousFormArtifacts({
			de: 'Bruder',
			bsModern: 'Brueder',
			bsTraditional: 'Brueder',
			variantsModern: ['Plural: Brüeder'],
			variantsTraditional: []
		}),
		true
	);
	assert.equal(
		hasSuspiciousFormArtifacts({
			de: 'Regenschirm',
			bsModern: 'Bääräbli',
			bsTraditional: 'Baaräbli',
			variantsModern: ['Räägeschirm'],
			variantsTraditional: []
		}),
		false
	);
});

test('computeTrainingReadiness transitions cleanly across collecting, approaching, recommended, overdue, and checkpoints', () => {
	const base = {
		approvedWords: 10,
		approvedPhrases: 5,
		approvedAiCorrections: 1,
		releasedSentences: 0,
		inReviewSentences: 2,
		pendingModerationTotal: 4,
		lastTrainedAt: null,
		lastTrainedLabel: null,
		baselinePoints: 0,
		activeModelId: 'bebbisch-mt-v2'
	};

	// 10*1 + 5*2 + 1*3 = 23 pts -> collecting (< 40%)
	const collecting = computeTrainingReadiness(base, TRAINING_TARGET_POINTS);
	assert.equal(collecting.status, 'collecting');
	assert.equal(collecting.newPointsSinceBaseline, 23);
	assert.equal(collecting.progressPercent, 23);
	assert.match(collecting.moderationHint, /6 Beiträge warten/);

	// 20*1 + 15*2 + 2*3 = 56 pts -> approaching (40..99%)
	const approaching = computeTrainingReadiness({
		...base,
		approvedWords: 20,
		approvedPhrases: 15,
		approvedAiCorrections: 2
	});
	assert.equal(approaching.status, 'approaching');
	assert.equal(approaching.progressPercent, 56);

	// Fast-track when >= 20 AI corrections and >= 75% points before first checkpoint
	const fastTrack = computeTrainingReadiness({
		...base,
		approvedWords: 10,
		approvedPhrases: 5,
		approvedAiCorrections: 20 // 10 + 10 + 60 = 80 pts
	});
	assert.equal(fastTrack.status, 'recommended');

	// >= 100 pts -> recommended
	const recommended = computeTrainingReadiness({
		...base,
		approvedWords: 20,
		approvedPhrases: 25,
		releasedSentences: 8,
		approvedAiCorrections: 5 // 20 + 50 + 20 + 15 = 105 pts
	});
	assert.equal(recommended.status, 'recommended');
	assert.equal(recommended.progressPercent, 100);

	// >= 160 pts -> overdue
	const overdue = computeTrainingReadiness({
		...base,
		approvedWords: 40,
		approvedPhrases: 45,
		releasedSentences: 10,
		approvedAiCorrections: 5 // 40 + 90 + 25 + 15 = 170 pts
	});
	assert.equal(overdue.status, 'overdue');
	assert.equal(overdue.statusLabel, 'Training fällig');

	// After recording a model training checkpoint at 170 pts, delta resets to 0 (collecting)
	const afterCheckpoint = computeTrainingReadiness({
		...base,
		approvedWords: 40,
		approvedPhrases: 45,
		releasedSentences: 10,
		approvedAiCorrections: 5,
		baselinePoints: 170,
		lastTrainedAt: '2027-01-01T12:00:00.000Z',
		lastTrainedLabel: 'bebbisch-mt-v3'
	});
	assert.equal(afterCheckpoint.newPointsSinceBaseline, 0);
	assert.equal(afterCheckpoint.status, 'collecting');
});

test('checkRateLimit enforces sliding window limits and isolates keys', () => {
	resetRateLimitsForTest();
	const r1 = checkRateLimit('test:127.0.0.1', 2, 60_000, 1_000);
	const r2 = checkRateLimit('test:127.0.0.1', 2, 60_000, 2_000);
	const r3 = checkRateLimit('test:127.0.0.1', 2, 60_000, 3_000);
	assert.equal(r1.allowed, true);
	assert.equal(r2.allowed, true);
	assert.equal(r3.allowed, false);
	assert.ok(r3.retryAfterSeconds >= 57);

	// Different bucket unaffected
	assert.equal(checkRateLimit('test:10.0.0.2', 2, 60_000, 3_000).allowed, true);

	// Window expiry restores quota
	assert.equal(checkRateLimit('test:127.0.0.1', 2, 60_000, 61_500).allowed, true);

	// Client IP extraction uses SvelteKit's adapter-managed getClientAddress() with safe fallback
	assert.equal(resolveClientIp({ getClientAddress: () => '203.0.113.7' }), '203.0.113.7');
	assert.equal(
		resolveClientIp({
			getClientAddress: () => {
				throw new Error('prerendering');
			}
		}),
		'unknown'
	);
	resetRateLimitsForTest();
});

test('ruleBasedFallback preserves BS->DE subject pronouns, dative mir, gärn, core Kinder, and external proper nouns', () => {
	// Multi-word verb variant under 1-word German lemma ("haben" -> variantsModern: ["mir hän"]) must NOT swallow "Mir"
	const habenEntry: GlossaryLikeEntry = {
		id: 10,
		status: 'verified',
		entryType: 'word',
		de: 'haben',
		bsModern: 'haa',
		bsTraditional: 'haa',
		variantsModern: ['mir hän', 'ihr händ'],
		variantsTraditional: ['myr hän'],
		upvotes: 3,
		downvotes: 0,
		notes: '',
		sourceName: 'Test',
		sourceUrl: '',
		sourceLicense: 'CC BY-SA 4.0',
		grammarTags: []
	};

	const bsToDe = ruleBasedFallback('Mir hän gärn es Bääräbli.', 'bs-to-de', 'modern', [habenEntry]);
	assert.match(bsToDe.translation, /^Wir haben gerne\b/);

	const dative = ruleBasedFallback('Chönntsch mir das sage?', 'bs-to-de', 'modern', []);
	assert.match(dative.translation, /\bmir\b/);
	assert.doesNotMatch(dative.translation, /\bwir\b/i);

	// Unclassified import (e.g. Goof for Kinder) must not override core Basel pair Kinder -> Chinder/Kinder
	const unclassifiedGoof: GlossaryLikeEntry = {
		id: 99,
		status: 'community',
		entryType: 'word',
		de: 'Kinder',
		bsModern: 'Goofe',
		bsTraditional: 'Goofe',
		variantsModern: [],
		variantsTraditional: [],
		upvotes: 0,
		downvotes: 0,
		notes: '',
		sourceName: 'Open Import',
		sourceUrl: '',
		sourceLicense: 'CC BY-SA 4.0',
		grammarTags: ['unclassified']
	};
	const kinderMod = ruleBasedFallback('Die Kinder spielen heute.', 'de-to-bs', 'modern', [unclassifiedGoof]);
	assert.match(kinderMod.translation, /\bChinder\b/);

	// Proper noun Zürich must not undergo blind traditional Entrundung to "Zirich"
	const zuerichTrad = ruleBasedFallback('Wir fahren heute nach Zürich.', 'de-to-bs', 'traditional', []);
	assert.match(zuerichTrad.translation, /\bZürich\b/);
});

test('trainingDeckFlow prevents Modern input mismatch on cards missing only Traditional (Kochtopf regression)', () => {
	const deck: FilterableDeckPrompt[] = [
		{ id: 'tp-word-0088', entryType: 'word', category: 'essen', missing: 'traditional', existingForm: 'Chochtopf' },
		{ id: 'tp-word-0089', entryType: 'word', category: 'essen', missing: 'modern', existingForm: 'Kaffi' },
		{ id: 'tp-word-0090', entryType: 'word', category: 'essen' }
	];

	// 1. User chose "Modern": Kochtopf (missing: 'traditional') MUST NOT be shown!
	const modernFiltered = filterDeckPrompts(deck, {
		skippedIds: {},
		activeTab: 'word',
		category: 'all',
		styleChoice: 'modern'
	});
	assert.deepEqual(
		modernFiltered.map((p) => p.id),
		['tp-word-0089', 'tp-word-0090']
	);
	assert.equal(resolveCardStyle(modernFiltered[0], 'modern'), 'modern');

	// 2. User chose "Traditionell": tp-word-0089 (missing: 'modern') MUST NOT be shown, Kochtopf IS shown with traditional input
	const tradFiltered = filterDeckPrompts(deck, {
		skippedIds: {},
		activeTab: 'word',
		category: 'all',
		styleChoice: 'traditional'
	});
	assert.deepEqual(
		tradFiltered.map((p) => p.id),
		['tp-word-0088', 'tp-word-0090']
	);
	assert.equal(resolveCardStyle(tradFiltered[0], 'traditional'), 'traditional');

	// 3. User chose "Beide": all 3 cards appear, and half-completed cards resolve strictly to their missing style!
	const bothFiltered = filterDeckPrompts(deck, {
		skippedIds: {},
		activeTab: 'word',
		category: 'all',
		styleChoice: 'both'
	});
	assert.equal(bothFiltered.length, 3);
	assert.equal(resolveCardStyle(bothFiltered[0], 'both'), 'traditional');
	assert.equal(resolveCardStyle(bothFiltered[1], 'both'), 'modern');
	assert.equal(resolveCardStyle(bothFiltered[2], 'both'), 'both');

	// 4. When only opposite-style cards remain, countOppositeStylePrompts guides user to switch style
	const onlyTradMissing = [deck[0]];
	assert.equal(promptMatchesStyleChoice(deck[0], 'modern'), false);
	assert.deepEqual(
		countOppositeStylePrompts(onlyTradMissing, {
			skippedIds: {},
			activeTab: 'word',
			category: 'all',
			styleChoice: 'modern'
		}),
		{ oppositeStyle: 'traditional', count: 1 }
	);
});

