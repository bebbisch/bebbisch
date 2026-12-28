import test from 'node:test';
import assert from 'node:assert/strict';
import {
	alemannicSimilarity,
	expandAlemannicTokens,
	normalizeAlemannicPhonetic,
	normalizeAlemannicToken,
	trigramSimilarity
} from '../src/lib/shared/alemannicPhonetics.ts';
import {
	analyzeBaselLinguistics,
	convertBaselStyle
} from '../src/lib/shared/baselLinguistics.ts';
import { checkDialectOutput } from '../src/lib/shared/dialectCheck.ts';
import {
	rankEntriesForQuery,
	translateOffline,
	type GlossaryLikeEntry
} from '../src/lib/shared/offlineTranslator.ts';

const SAMPLE_POOL: GlossaryLikeEntry[] = [
	{
		id: 1,
		entryType: 'word',
		de: 'Kartoffeln',
		bsModern: 'Härdöpfel',
		bsTraditional: 'Häärdepfel',
		variantsModern: [],
		variantsTraditional: [],
		grammarTags: ['lexik', 'entrundung'],
		notes: 'Typisches Wort für Kartoffeln.',
		sourceName: 'Bebbisch.ch Kuratiert',
		sourceUrl: '',
		sourceLicense: 'CC BY-SA 4.0',
		upvotes: 6,
		downvotes: 0,
		status: 'verified'
	},
	{
		id: 2,
		entryType: 'word',
		de: 'Küche',
		bsModern: 'Chuchi',
		bsTraditional: 'Kuchi',
		variantsModern: [],
		variantsTraditional: [],
		grammarTags: ['k-anlaut'],
		notes: '',
		sourceName: 'Bebbisch.ch Kuratiert',
		sourceUrl: '',
		sourceLicense: 'CC BY-SA 4.0',
		upvotes: 5,
		downvotes: 0,
		status: 'verified'
	},
	{
		id: 3,
		entryType: 'word',
		de: 'Butter',
		bsModern: 'Anke',
		bsTraditional: 'Angge',
		variantsModern: [],
		variantsTraditional: [],
		grammarTags: ['lexik', 'lenisierung'],
		notes: 'Traditionelles Wort für Butter.',
		sourceName: 'Bebbisch.ch Kuratiert',
		sourceUrl: '',
		sourceLicense: 'CC BY-SA 4.0',
		upvotes: 5,
		downvotes: 0,
		status: 'verified'
	},
	{
		id: 4,
		entryType: 'phrase',
		de: 'Kannst du bitte Brot, Butter und Käse mitbringen?',
		bsModern: 'Chasch bitte Brot, Anke und Chääs mitbringe?',
		bsTraditional: 'Kasch bitte Broot, Angge und Kääs mitbringe?',
		variantsModern: [],
		variantsTraditional: [],
		grammarTags: ['lexik', 'k-anlaut'],
		notes: '',
		sourceName: 'Bebbisch.ch Kuratiert',
		sourceUrl: '',
		sourceLicense: 'CC BY-SA 4.0',
		upvotes: 8,
		downvotes: 0,
		status: 'verified'
	}
];

test('alemannicPhonetics: collapses Basel orthographic variants to identical phonetic keys', () => {
	const equivalentPairs: Array<[string, string]> = [
		['Härdöpfel', 'Häärdepfel'],
		['Härdöpfel', 'Herdöpfel'],
		['Chuchi', 'Kuchi'],
		['öppis', 'eppis'],
		['öppis', 'öbbis'],
		['goht', 'goot'],
		['Anke', 'Angge'],
		['Danggscheen', 'dankscheen'],
		['Baseldütsch', 'Baseldytsch'],
		['Stääge', 'Stäge'],
		['Chunsch', 'kunnsch'],
		['Velo', 'Veelo'],
		['Tram', 'Dram'],
		['hüt', 'hyt'],
		['nid', 'nit'],
		['kei', 'kai'],
		['ghai', 'kai'],
		['grüen', 'grien'],
		['Johr', 'Joor'],
		['Wuchenänd', 'Wuchenend']
	];

	for (const [a, b] of equivalentPairs) {
		assert.equal(
			normalizeAlemannicToken(a),
			normalizeAlemannicToken(b),
			`Expected phonetic equivalence for "${a}" and "${b}"`
		);
	}

	assert.notEqual(normalizeAlemannicToken('Chind'), normalizeAlemannicToken('Hund'));
	assert.notEqual(normalizeAlemannicToken('Mache'), normalizeAlemannicToken('Morge'));
	assert.equal(normalizeAlemannicPhonetic('Chunsch hüt in d Chuchi?'), normalizeAlemannicPhonetic('Kunnsch hyt in d Kuchi?'));
});

test('alemannicPhonetics: trigram similarity and contraction expansion handle typos and Klisis', () => {
	assert.ok(trigramSimilarity('Fasnacht', 'Fassnacht') > 0.55);
	assert.ok(alemannicSimilarity('Herdöpfel', 'Häärdepfel') >= 0.9);
	assert.ok(alemannicSimilarity('Wuchenend', 'Wuchenänd') >= 0.9);
	assert.equal(alemannicSimilarity('is', 'in'), 0);

	const expanded = expandAlemannicTokens('Hanis woni ases sott gseh');
	assert.ok(expanded.includes('hanis'));
	assert.ok(expanded.includes('habe'));
	assert.ok(expanded.includes('woni'));
	assert.ok(expanded.includes('ases'));
	assert.ok(expanded.includes('sollte'));
});

test('baselLinguistics: convertBaselStyle converts cleanly between Modern and Traditional without dialectCheck violations', () => {
	const modernSentence = 'Ich ha hüt kei Zyt und mir gön mit em Chind go Chueche und Chääs chaufe.';
	const toTrad = convertBaselStyle(modernSentence, 'traditional');

	assert.equal(
		toTrad,
		'Ych ha hyt kai Zytt und myr geen mit em Kind go Kueche und Kääs kaufe.'
	);
	const tradCheck = checkDialectOutput(toTrad, 'traditional');
	assert.equal(tradCheck.ok, true, `Unexpected violations: ${JSON.stringify(tradCheck.violations)}`);

	const backToModern = convertBaselStyle(toTrad, 'modern');
	assert.equal(
		backToModern,
		'Ich ha hüt kei Zyt und mir gön mit em Chind go Chueche und Chääs chaufe.'
	);
	const modernCheck = checkDialectOutput(backToModern, 'modern');
	assert.equal(modernCheck.ok, true, `Unexpected violations: ${JSON.stringify(modernCheck.violations)}`);

	// Should not wrongly convert standard German/Basel verb «kenne» (kennen) into «chönne»
	assert.equal(convertBaselStyle('Ych kenne dä Maa.', 'modern'), 'Ich kenne dä Maa.');
});

test('baselLinguistics: analyzeBaselLinguistics only reports observed features with zero hallucinations', () => {
	const tradAnalysis = analyzeBaselLinguistics({
		sourceText: 'Heute kommen die Kinder mit dem Tram.',
		targetText: 'Hyt kemme d Kinder mit em Dram.',
		direction: 'de-to-bs',
		style: 'traditional'
	});
	assert.ok(tradAnalysis.tags.includes('entrundung'));
	assert.ok(tradAnalysis.tags.includes('k-anlaut'));
	assert.ok(tradAnalysis.tags.includes('lenisierung'));
	assert.match(tradAnalysis.grammarNote, /Hyt/);
	assert.match(tradAnalysis.grammarNote, /Dram/);

	const klisisAnalysis = analyzeBaselLinguistics({
		sourceText: 'Hanis dir gsait, ases längt?',
		targetText: 'Habe ich es dir gesagt, dass es reicht?',
		direction: 'bs-to-de',
		style: 'modern'
	});
	assert.ok(klisisAnalysis.tags.includes('klisis'));
	assert.match(klisisAnalysis.grammarNote, /Hanis/);
	assert.match(klisisAnalysis.grammarNote, /ases/);

	// Plain neutral text with no Basel features must NOT hallucinate rules
	const neutralAnalysis = analyzeBaselLinguistics({
		sourceText: 'Basel 4001',
		targetText: 'Basel 4001',
		direction: 'de-to-bs',
		style: 'modern'
	});
	assert.equal(neutralAnalysis.features.length, 0);
	assert.equal(neutralAnalysis.grammarNote, '');
});

test('offlineTranslator & rankEntriesForQuery: phonetic spelling variants match exact and glossary entries', () => {
	// Single-word spelling variant «Herdöpfel» suggests «Härdöpfel / Häärdepfel» -> «Kartoffeln»
	const exactRes = translateOffline('Herdöpfel', 'bs-to-de', 'modern', SAMPLE_POOL);
	assert.equal(exactRes.source, 'offline-glossary');
 assert.equal(exactRes.suggestion,'Härdöpfel');

	// Sentence with traditional spelling «Angge» and «Kuchi» still retrieves glossary and related phrase
	const ranked = rankEntriesForQuery('Wo isch dr Angge in dr Kuchi?', SAMPLE_POOL);
	assert.equal(ranked.exact, null);
	assert.ok(ranked.matchedGlossary.some((e) => e.de === 'Butter'));
	assert.ok(ranked.matchedGlossary.some((e) => e.de === 'Küche'));
	assert.ok(ranked.relatedPhrases.some((e) => e.id === 4));

	// DE -> BS offline translation produces clean Traditional otherStyleTranslation and factual note
	const deToBs = translateOffline('Wir gehen heute einkaufen.', 'de-to-bs', 'modern', SAMPLE_POOL);
	assert.equal(deToBs.translation, 'Mir gön hüt poschte.');
	assert.equal(deToBs.otherStyleTranslation,undefined);
 assert.equal(translateOffline('Wir gehen heute einkaufen.','de-to-bs','traditional',SAMPLE_POOL).translation,'Myr geen hyt poschte.');
	assert.match(deToBs.grammarNotes, /Modernes Baseldütsch/);
});
