export interface GlossaryLikeEntry {
	id: number;
	entryType: string;
	de: string;
	bsModern: string;
	bsTraditional: string;
	variantsModern: string[];
	variantsTraditional: string[];
	grammarTags: string[];
	notes: string;
	sourceName: string;
	sourceUrl: string;
	sourceLicense: string;
	upvotes: number;
	downvotes: number;
	status: string;
}

export type TranslationDirection = 'de-to-bs' | 'bs-to-de';
export type DialectStyle = 'modern' | 'traditional';

/**
 * Returns unique, clean variant strings excluding exact (case-insensitive) duplicates of the primary form.
 */
export function getUniqueVariants(primary: string, variants?: string[] | null): string[] {
	if (!variants || variants.length === 0) return [];
	const seen = new Set<string>([primary.trim().toLowerCase()]);
	const clean: string[] = [];
	for (const raw of variants) {
		const v = raw?.trim();
		if (!v) continue;
		const key = v.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		clean.push(v);
	}
	return clean;
}

function normalizeLookup(text: string): string {
	return text
		.toLowerCase()
		.replace(/[.,!?;:"'„“‚‘()[\]«»]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function escapeRegExp(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function preserveCase(source: string, target: string): string {
	if (!source || !target) return target;
	if (source === source.toUpperCase() && source.length > 1) return target.toUpperCase();
	const first = source[0];
	if (first === first.toUpperCase() && first !== first.toLowerCase()) {
		return target[0].toUpperCase() + target.slice(1);
	}
	return target[0].toLowerCase() + target.slice(1);
}

const OFFLINE_DE_TO_BS_MODERN: Array<[string, string]> = [
	['Guten Morgen', 'Guete Morge'],
	['Guten Abend', 'Guete Obe'],
	['Auf Wiedersehen', 'Ade'],
	['Vielen Dank', 'Merci vilmol'],
	['Entschuldigung', 'Äxgüsi'],
	['Baseldeutsch', 'Baseldütsch'],
	['ich bin', 'ich bi'],
	['ich habe', 'ich ha'],
	['ich gehe', 'ich gang'],
	['ich spreche', 'ich red'],
	['kommst du', 'chunsch'],
	['hast du', 'hesch'],
	['bist du', 'bisch'],
	['danke', 'merci'],
	['hallo', 'sali'],
	['heute', 'hüt'],
	['morgen', 'morn'],
	['gestern', 'geschter'],
	['nicht', 'nid'],
	['nichts', 'nüt'],
	['kein', 'kei'],
	['etwas', 'öppis'],
	['ist', 'isch'],
	['sind', 'sinn'],
	['geht', 'goht'],
	['haben', 'hän'],
	['gegeben', 'gäh'],
	['Riehen', 'Rieche'],
	['Stück', 'Stuck']
];

const OFFLINE_DE_TO_BS_TRAD: Array<[string, string]> = [
	['Guten Morgen', 'Guete Morge'],
	['Guten Abend', 'Guete Oobe'],
	['Auf Wiedersehen', 'Adee'],
	['Vielen Dank', 'Danggscheen vyylmol'],
	['Entschuldigung', 'Exgysee'],
	['Baseldeutsch', 'Baseldytsch'],
	['ich bin', 'ych bi'],
	['ich habe', 'ych ha'],
	['ich gehe', 'ych gang'],
	['ich spreche', 'ych reed'],
	['kommst du', 'kunnsch'],
	['hast du', 'hesch'],
	['bist du', 'bisch'],
	['danke', 'danggscheen'],
	['hallo', 'sali'],
	['heute', 'hyt'],
	['morgen', 'morn'],
	['gestern', 'geschter'],
	['nicht', 'nit'],
	['nichts', 'nyt'],
	['kein', 'kai'],
	['etwas', 'eppis'],
	['ist', 'isch'],
	['sind', 'sinn'],
	['geht', 'goot'],
	['haben', 'hän'],
	['gegeben', 'gää'],
	['Riehen', 'Rieche'],
	['Stück', 'Stigg']
];

/**
 * Lightweight client-side offline translator using cached glossary entries & core Basel rules.
 */
export function translateOffline<T extends GlossaryLikeEntry>(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle,
	cachedEntries: T[]
): {
	translation: string;
	otherStyleTranslation?: string;
	variants: { modern: string[]; traditional: string[] };
	grammarNotes: string;
	source: 'offline-exact' | 'offline-glossary';
	matchedEntryId?: number;
	matchedGlossary: T[];
} {
	const trimmed = text.trim();
	const norm = normalizeLookup(trimmed);

	// 1. Exact match across primary forms and variants
	const exact = cachedEntries.find((e) =>
		[e.de, e.bsModern, e.bsTraditional, ...e.variantsModern, ...e.variantsTraditional].some(
			(c) => normalizeLookup(c) === norm
		)
	);

	// Token matches for word breakdown
	const tokens = new Set(norm.split(' ').filter((t) => t.length >= 2));
	const matchedGlossary = cachedEntries
		.filter((e) => {
			if (exact && e.id === exact.id) return false;
			if (e.entryType !== 'word' && e.entryType !== 'idiom') return false;
			return [e.de, e.bsModern, e.bsTraditional, ...e.variantsModern, ...e.variantsTraditional].some(
				(c) => tokens.has(normalizeLookup(c))
			);
		})
		.slice(0, 8);

	if (exact) {
		return {
			translation:
				direction === 'bs-to-de'
					? exact.de
					: style === 'traditional'
						? exact.bsTraditional
						: exact.bsModern,
			otherStyleTranslation:
				direction === 'de-to-bs'
					? style === 'traditional'
						? exact.bsModern
						: exact.bsTraditional
					: undefined,
			variants: {
				modern: getUniqueVariants(exact.bsModern, exact.variantsModern),
				traditional: getUniqueVariants(exact.bsTraditional, exact.variantsTraditional)
			},
			grammarNotes: exact.notes || '',
			source: 'offline-exact',
			matchedEntryId: exact.id,
			matchedGlossary
		};
	}

	// 2. Glossary + rule substitution
	if (direction === 'bs-to-de') {
		let out = trimmed;
		const pairs: Array<[string, string]> = [];
		for (const e of matchedGlossary) {
			for (const f of [e.bsModern, e.bsTraditional, ...e.variantsModern, ...e.variantsTraditional]) {
				if (f && f.length >= 2) pairs.push([f, e.de]);
			}
		}
		pairs.sort((a, b) => b[0].length - a[0].length);
		for (const [src, dst] of pairs) {
			const re = new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu');
			out = out.replace(re, (m) => preserveCase(m, dst));
		}
		return {
			translation: out,
			variants: { modern: [], traditional: [] },
			grammarNotes: 'Offline übersetzt aus dem gespeicherten Wörterbuch.',
			source: 'offline-glossary',
			matchedGlossary
		};
	}

	const applyDeToBs = (targetStyle: DialectStyle) => {
		let out = trimmed.replace(/ß/g, 'ss');
		const pairs: Array<[string, string]> = [
			...matchedGlossary.map(
				(e): [string, string] => [e.de, targetStyle === 'traditional' ? e.bsTraditional : e.bsModern]
			),
			...(targetStyle === 'traditional' ? OFFLINE_DE_TO_BS_TRAD : OFFLINE_DE_TO_BS_MODERN)
		];
		pairs.sort((a, b) => b[0].length - a[0].length);
		for (const [src, dst] of pairs) {
			const re = new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu');
			out = out.replace(re, (m) => preserveCase(m, dst));
		}
		return out;
	};

	const modern = applyDeToBs('modern');
	const traditional = applyDeToBs('traditional');

	return {
		translation: style === 'traditional' ? traditional : modern,
		otherStyleTranslation: style === 'traditional' ? modern : traditional,
		variants: { modern: [], traditional: [] },
		grammarNotes: 'Offline übersetzt aus dem gespeicherten Wörterbuch.',
		source: 'offline-glossary',
		matchedGlossary
	};
}
