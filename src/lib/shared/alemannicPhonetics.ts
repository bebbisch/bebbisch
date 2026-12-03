/**
 * Alemannic / Basel German phonetic normalization & fuzzy trigram matching.
 *
 * Bridges orthographic variation in unwritten Swiss German dialects
 * (e.g. «Härdöpfel» ↔ «Häärdepfel» ↔ «Herdöpfel», «Chuchi» ↔ «Kuchi»,
 * «öppis» ↔ «eppis» ↔ «öbbis», «goht» ↔ «goot», «Anke» ↔ «Angge»)
 * without requiring any external ML model.
 */

const PUNCTUATION_RE = /[.,!?;:"'„“‚‘()[\]«»–—]/g;

/**
 * Basic lookup normalization: lowercase, Swiss «ss», strip punctuation, collapse spaces.
 */
export function normalizeLookupText(text: string): string {
	return text
		.toLowerCase()
		.replace(/ß/g, 'ss')
		.replace(PUNCTUATION_RE, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Reduces a single German / Alemannic token to a Basel-aware phonetic key.
 * Collapses systematic dialect orthography differences:
 *   - Entrundung: üe → ie, ü/y → i, ö/ä → e, eu/äu/ei → ai
 *   - Word-initial ch-/gh- ↔ k- (Chuchi/Kuchi, Chind/Kind, ghai/kai)
 *   - Basel lenition: p → b, t → d, ngg → nk, gg/ck → k
 *   - Vowel lengthening & consonant gemination: oo/oh → o, aa/ah → a, nn → n, etc.
 */
export function normalizeAlemannicToken(token: string): string {
	const raw = normalizeLookupText(token).replace(/\s+/g, '');
	if (!raw) return '';

	// Protect «sch» digraph so ch- and s- rules do not alter it
	const SCH = '\u0001';
	let s = raw.replace(/sch/g, SCH);

	// Word-initial dialect consonants
	s = s.replace(/^(?:ch|gh)/, 'k');
	s = s.replace(/^(?:ph|v)/, 'f');

	// Systematic vowel & umlaut folding
	s = s
		.replace(/üe/g, 'ie')
		.replace(/ue/g, 'u')
		.replace(/äu|eu|ei|ey|ay/g, 'ai')
		.replace(/[üy]/g, 'i')
		.replace(/[öä]/g, 'e')
		// Silent lengthening «h» after vowels (goht/goot, Johr/Joor, fahre/faare, gäh/gää)
		.replace(/([aeiou])h(?![aeiou])/g, '$1');

	// Consonant lenition & orthographic doubling
	s = s
		.replace(/ngg/g, 'nk')
		.replace(/ck|gg/g, 'k')
		.replace(/ph/g, 'f')
		.replace(/dt/g, 'd')
		.replace(/p/g, 'b')
		.replace(/t/g, 'd');

	// Collapse repeated characters (aa/ee/oo/ii/uu, nn/ll/mm/ff/ss/dd/bb)
	s = s.replace(/(.)\1+/g, '$1');

	// Restore «sch»
	s = s.replace(new RegExp(SCH, 'g'), 'sch');

	return s;
}

/**
 * Normalizes a full phrase or word into its space-separated Alemannic phonetic form.
 */
export function normalizeAlemannicPhonetic(text: string): string {
	const norm = normalizeLookupText(text);
	if (!norm) return '';
	return norm
		.split(' ')
		.map(normalizeAlemannicToken)
		.filter(Boolean)
		.join(' ');
}

/**
 * Builds PostgreSQL pg_trgm-style padded character trigrams for fuzzy similarity.
 */
export function buildCharTrigrams(text: string): Set<string> {
	const clean = text.trim();
	const grams = new Set<string>();
	if (!clean) return grams;
	const padded = `  ${clean} `;
	for (let i = 0; i <= padded.length - 3; i++) {
		grams.add(padded.slice(i, i + 3));
	}
	return grams;
}

/**
 * Computes Jaccard similarity over character trigrams in [0, 1].
 */
export function trigramSimilarity(a: string, b: string): number {
	const normA = normalizeLookupText(a);
	const normB = normalizeLookupText(b);
	if (!normA || !normB) return 0;
	if (normA === normB) return 1;

	const triA = buildCharTrigrams(normA);
	const triB = buildCharTrigrams(normB);
	if (triA.size === 0 || triB.size === 0) return 0;

	let intersection = 0;
	for (const g of triA) {
		if (triB.has(g)) intersection += 1;
	}
	const union = triA.size + triB.size - intersection;
	return union === 0 ? 0 : intersection / union;
}

/**
 * Computes dialect-aware similarity in [0, 1] combining normalized text,
 * Alemannic phonetic keys, and character trigram similarity.
 */
export function alemannicSimilarity(a: string, b: string): number {
	const normA = normalizeLookupText(a);
	const normB = normalizeLookupText(b);
	if (!normA || !normB) return 0;
	if (normA === normB) return 1;

	// Avoid spurious fuzzy hits on very short 1-2 char function tokens
	if (Math.min(normA.length, normB.length) < 3) return 0;

	const phonA = normalizeAlemannicPhonetic(normA);
	const phonB = normalizeAlemannicPhonetic(normB);
	if (phonA && phonA === phonB && phonA.length >= 3) {
		return 0.94;
	}

	const rawTri = trigramSimilarity(normA, normB);
	const phonTri = phonA && phonB ? trigramSimilarity(phonA, phonB) * 0.96 : 0;
	return Math.max(rawTri, phonTri);
}

/**
 * Common Basel / Alemannic spoken contractions (Klisis) expanded into
 * searchable dialect + High German tokens so glossary & phrase RAG matches them.
 */
export const ALEMANNIC_CONTRACTION_EXPANSIONS: Record<string, string[]> = {
	hanis: ['ha', 'habe', 'ich', 'es'],
	hani: ['ha', 'habe', 'ich'],
	heschs: ['hesch', 'hast', 'du', 'es'],
	hets: ['het', 'hat', 'es'],
	häns: ['hän', 'haben', 'es'],
	bini: ['bi', 'bin', 'ich'],
	ischs: ['isch', 'ist', 'es'],
	gits: ['git', 'gibt', 'es'],
	chani: ['cha', 'kann', 'ich'],
	kani: ['kaa', 'kann', 'ich'],
	muessi: ['muess', 'muss', 'ich'],
	wotti: ['wott', 'will', 'ich'],
	woni: ['wo', 'als', 'ich'],
	ases: ['ass', 'dass', 'es'],
	dasses: ['dass', 'es'],
	wills: ['will', 'es'],
	sott: ['sollte', 'sollen'],
	sött: ['sollte', 'sollen'],
	sett: ['sollte', 'sollen'],
	längt: ['reicht', 'genügt'],
	ufem: ['uf', 'auf', 'dem'],
	uffem: ['uff', 'auf', 'dem'],
	imne: ['in', 'einem'],
	mitme: ['mit', 'einem'],
	zume: ['zu', 'einem'],
	vome: ['von', 'einem'],
	bim: ['bi', 'bei', 'dem'],
	byym: ['byy', 'bei', 'dem']
};

/**
 * Extracts normalized tokens plus Alemannic contraction expansions for lookup.
 */
export function expandAlemannicTokens(text: string): string[] {
	const norm = normalizeLookupText(text);
	if (!norm) return [];
	const out: string[] = [];
	const seen = new Set<string>();

	const push = (t: string) => {
		if (t && !seen.has(t)) {
			seen.add(t);
			out.push(t);
		}
	};

	for (const tok of norm.split(' ')) {
		if (tok.length < 2) continue;
		push(tok);
		const expanded = ALEMANNIC_CONTRACTION_EXPANSIONS[tok];
		if (expanded) {
			for (const e of expanded) push(e);
		}
	}
	return out;
}
