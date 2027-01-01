#!/usr/bin/env node
/**
 * Bebbisch.ch – Reproduzierbarer Importer für frei lizenzierte Quellen (CC BY-SA 4.0).
 *
 * Quellen (alle explizit CC BY-SA 4.0-kompatibel):
 *   1. Sprachatlas der deutschen Schweiz (SDS) REST-API (https://api.sprachatlas.ch) – Ort BA 1 (Basel)
 *   2. Schweizerisches Idiotikon digital REST-API (https://digital.idiotikon.ch) – Lemma-Anreicherung
 *   3. Alemannische Wikipedia (https://als.wikipedia.org) – Wort:Schweizer Vokabeln, Wort:Typische alemannische Wörter & Kategorie:Artikel uf Baseldytsch
 *   4. Deutsches Wiktionary (https://de.wiktionary.org) – Dialektausdrücke «Baseldeutsch»
 *
 * Verwendung:
 *   node scripts/import-open-sources.mjs --all
 *   node scripts/import-open-sources.mjs --sds --sds-limit=120 --idiotikon
 *   node scripts/import-open-sources.mjs --wiki-vocab --wiktionary
 *   node scripts/import-open-sources.mjs --wiki-corpus --corpus-limit=60
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const IMPORTED_DIR = path.join(DATA_DIR, 'imported');
import { cleanLabel, cleanVariants, isHeading } from '../src/lib/shared/lexicon.ts';
const OPEN_SOURCES_OUT = path.join(IMPORTED_DIR, 'open-sources.json');
const WIKI_CORPUS_OUT = path.join(IMPORTED_DIR, 'wikipedia-baseldytsch-samples.jsonl');

const USER_AGENT = 'Bebbisch.ch-OpenImporter/0.3.0 (https://bebbisch.ch; CC-BY-SA-4.0)';

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const getNumericFlag = (name, fallback) => {
	const prefix = `--${name}=`;
	const hit = args.find((a) => a.startsWith(prefix));
	if (!hit) return fallback;
	const n = Number.parseInt(hit.slice(prefix.length), 10);
	return Number.isFinite(n) && n > 0 ? n : fallback;
};

const runAll = hasFlag('all') || args.length === 0;
const runSds = runAll || hasFlag('sds');
const runWikiVocab = runAll || hasFlag('wiki-vocab');
const runPlaceNames = runAll || hasFlag('places');
const runWiktionary = runAll || hasFlag('wiktionary');
const runIdiotikon = runAll || hasFlag('idiotikon');
const runWikiCorpus = hasFlag('wiki-corpus') || hasFlag('all-with-corpus');

const sdsLimit = getNumericFlag('sds-limit', 450);
const idiotikonLimit = getNumericFlag('idiotikon-limit', 150);
const corpusLimit = getNumericFlag('corpus-limit', 250);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, retries = 2) {
	for (let attempt = 0; attempt <= retries; attempt++) {
		try {
			const res = await fetch(url, {
				headers: {
					'User-Agent': USER_AGENT,
					Accept: 'application/json'
				},
				signal: AbortSignal.timeout(15000)
			});
			if (!res.ok) {
				if (attempt < retries && (res.status === 429 || res.status >= 500)) {
					await sleep(500 * (attempt + 1));
					continue;
				}
				throw new Error(`HTTP ${res.status} for ${url}`);
			}
			return await res.json();
		} catch (err) {
			if (attempt === retries) throw err;
			await sleep(400 * (attempt + 1));
		}
	}
}

function normalizeKey(str) {
	return String(str || '')
		.toLowerCase()
		.replace(/[.,!?;:"'„“‚‘()[\]]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function slugify(str) {
	return String(str || '')
		.toLowerCase()
		.replace(/ä/g, 'ae')
		.replace(/ö/g, 'oe')
		.replace(/ü/g, 'ue')
		.replace(/ß/g, 'ss')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
}

/**
 * Simple PII guard matching src/lib/shared/pii.ts so no imported text ever contains contact info.
 */
function hasSensitiveData(text) {
	const s = String(text || '');
	if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(s)) return true;
	if (/https?:\/\/|www\./i.test(s)) return true;
	if (/(?:\+41|0041|0[1-9]\d)[\s.-]?\d{2,3}[\s.-]?\d{2}[\s.-]?\d{2}/.test(s)) return true;
	return false;
}

/**
 * Convert an SDS map title into a clean Standard German (Swiss spelling, no ß) lemma.
 * Returns null if the map title is overly technical, meta-linguistic, or multi-sentence.
 */
function cleanSdsTitle(rawTitle) {
	if (!rawTitle) return null;
	let t = String(rawTitle)
		.replace(/ß/g, 'ss')
		.replace(/^['‘’"„“]+|['‘’"„“]+$/g, '')
		.replace(/\s+[IVX]+$/g, '')
		.trim();

	// Skip overly long explanatory titles or linguistic meta titles
	if (t.length < 2 || t.length > 42) return null;
	if (/[:;/|]|Lautung|Vokalismus|Konsonant|Plural|Deklination|Konjugation|Suffix|Präfix|Aussprache/i.test(t)) {
		return null;
	}
	// Strip parenthetical clarifications like "die Schläfe(n)" -> keep clean form
	t = t.replace(/\s*\([^)]*\)/g, '').trim();
	// Strip leading German articles for single-noun glossary cards ("der Kopf" -> "Kopf")
	t = t.replace(/^(?:der|die|das|ein|eine|einen)\s+/i, '').trim();
	if (t.length < 2 || t.split(/\s+/).length > 4) return null;
	return t;
}

/**
 * Clean an SDS symbol label/groupLabel into a readable Basel word.
 * Returns null for non-lexical meta labels (e.g. "Hinweis auf Legende", "fehlt").
 */
function cleanSdsSymbol(sym) {
	if (!sym) return null;
	if (sym.category && sym.category !== 1) return null;

	const raw = (sym.groupLabel || sym.label || '').trim();
	if (!raw) return null;
	if (/Hinweis|Legende|fehlt|unbeantwortet|nicht|spontan|Frage|Karte|vgl\.|s\.\s/i.test(raw)) {
		return null;
	}

	let cleaned = raw
		.replace(/\s*\([^)]*\)/g, '')
		.replace(/\b(?:m\.|f\.|n\.|pl\.|sg\.|dim\.|adj\.|v\.|uä\.|u\.ä\.|u\.a\.|usw\.|etc\.)\b/gi, '')
		.replace(/\s+u\.?\s*ä\.?$/i, '')
		.replace(/[,;].*$/, '')
		.replace(/[«»"„“'’*†?]/g, '')
		.replace(/\s+/g, ' ')
		.trim();

	// Skip entries with residual phonetic notation, pipes, or stray hyphens
	if (!cleaned || cleaned.length < 2 || cleaned.length > 36) return null;
	if (/^-|-$|\d|\/|\|/.test(cleaned)) return null;
	return cleaned;
}

/**
 * Light Basel-traditional orthography hint for SDS lexical lemmas when no explicit form is given.
 * Keeps modern & traditional distinct only where unambiguous, otherwise leaves identical for community review.
 */
function deriveTraditionalHint(word) {
	// Keep conservative: only apply classic unambiguous Basel Entrundung on clear üe/ö/ü cases?
	// Better: keep the SDS Basel lemma faithfully as traditional (SDS 1939–1958 IS traditional!),
	// and keep the same form as modern starting point so the community can refine both without hallucination.
	return word;
}

async function loadExistingKeys() {
	const files = [
		path.join(DATA_DIR, 'examples', 'starter-phrases.json'),
		path.join(DATA_DIR, 'core-phrases.json'),
		path.join(DATA_DIR, 'core-glossary.json'),
		path.join(DATA_DIR, 'expanded-verbs.json'),
		path.join(DATA_DIR, 'expanded-vocabulary.json'),
		path.join(DATA_DIR, 'expanded-phrases.json')
	];
	const keys = new Set();
	for (const file of files) {
		try {
			const raw = await fs.readFile(file, 'utf8');
			const items = JSON.parse(raw);
			for (const item of items) {
				if (item.de) keys.add(normalizeKey(item.de));
			}
		} catch {
			// File may not exist yet
		}
	}
	return keys;
}

/**
 * 1. Sprachatlas der deutschen Schweiz (SDS) – Basel (BA 1) Wortkarten (CC BY-SA 4.0)
 */
async function importFromSds(existingKeys, limit) {
	console.log(`[SDS] Lade Kartenliste von api.sprachatlas.ch (Ziel: bis zu ${limit} Basler Einträge)...`);
	const maps = await fetchJson('https://api.sprachatlas.ch/public-api/maps');

	const preferredSubcats = new Set([
		'Nahrung',
		'Kleidung',
		'Mensch & Gemeinschaft',
		'Menschliche Gemeinschaft',
		'Umwelt',
		'Haustiere',
		'Haus und Hof: Wörter und Sachen',
		'Wald- und Landwirtschaft'
	]);

	const candidates = maps.filter(
		(m) =>
			m.published &&
			Array.isArray(m.tocCatsShort) &&
			m.tocCatsShort[0] === 'Wortkarten' &&
			preferredSubcats.has(m.tocCatsShort[1])
	);

	// Prioritize everyday categories first
	const subcatOrder = [
		'Nahrung',
		'Kleidung',
		'Mensch & Gemeinschaft',
		'Menschliche Gemeinschaft',
		'Umwelt',
		'Haustiere',
		'Haus und Hof: Wörter und Sachen',
		'Wald- und Landwirtschaft'
	];
	candidates.sort((a, b) => subcatOrder.indexOf(a.tocCatsShort[1]) - subcatOrder.indexOf(b.tocCatsShort[1]));

	const results = [];
	const seenDe = new Set(existingKeys);

	// Process in gentle batches so we stay polite to api.sprachatlas.ch
	const BATCH_SIZE = 6;
	for (let i = 0; i < candidates.length && results.length < limit; i += BATCH_SIZE) {
		const batch = candidates.slice(i, i + BATCH_SIZE);
		const batchOutputs = await Promise.all(
			batch.map(async (map) => {
				const deLemma = cleanSdsTitle(map.title);
				if (!deLemma) return null;
				const key = normalizeKey(deLemma);
				if (seenDe.has(key)) return null;

				try {
					const [symbols, matches] = await Promise.all([
						fetchJson(`https://api.sprachatlas.ch/public-api/maps/${map.id}/symbols`),
						fetchJson(`https://api.sprachatlas.ch/public-api/maps/${map.id}/matches`)
					]);

					const baMatches = matches.filter((m) => m.placeId === 'BA 1');
					if (baMatches.length === 0) return null;

					const symById = new Map(symbols.map((s) => [s.id, s]));
					const bsForms = [];
					const comments = [];

					for (const match of baMatches) {
						const sym = symById.get(match.symbolId);
						const word = cleanSdsSymbol(sym);
						if (word && !isHeading(word) && !bsForms.includes(word)) {
							bsForms.push(word);
						}
						if (match.comment && !hasSensitiveData(match.comment)) {
							comments.push(match.comment.trim());
						}
					}

					if (bsForms.length === 0) return null;
					const primary = bsForms[0];

					// Skip if identical to Standard German (unless interesting lexical variant exists)
					if (normalizeKey(primary) === key && bsForms.length === 1) {
						return null;
					}

					const variants = bsForms.slice(1);
					const subcat = map.tocCatsShort[1] || 'Wortschatz';
					const subcatTag = slugify(subcat.split(':')[0].split('&')[0]) || 'lexik';
					const commentNote = comments.length > 0 ? ` SDS-Notiz: «${comments[0]}».` : '';

					return {
						id: `sds-${map.id}-${slugify(deLemma)}`,
						entry_type: deLemma.includes(' ') ? 'idiom' : 'word',
						de: deLemma,
						bs_modern: primary,
						bs_traditional: deriveTraditionalHint(primary),
						variants: {
							bs_modern: variants,
							bs_traditional: variants
						},
						grammar_tags: ['sds', 'lexik', subcatTag].filter((v, idx, arr) => arr.indexOf(v) === idx),
						notes: `Für Basel-Stadt (SDS-Ort BA 1, Erhebung 1939–1958) belegt in Karte «${map.title}» (${subcat}).${commentNote} Bitte moderne Alltagsvariante in der Community prüfen.`,
						source_name: 'Sprachatlas der deutschen Schweiz (SDS)',
						source_url: map.url || `https://sprachatlas.ch/p/karten/${map.id}`,
						source_license: 'CC BY-SA 4.0',
						status: 'community'
					};
				} catch {
					return null;
				}
			})
		);

		for (const item of batchOutputs) {
			if (!item || results.length >= limit) continue;
			const key = normalizeKey(item.de);
			if (seenDe.has(key)) continue;
			if (hasSensitiveData(item.de) || hasSensitiveData(item.bs_modern)) continue;
			seenDe.add(key);
			results.push(item);
		}

		await sleep(120);
	}

	console.log(`[SDS] ${results.length} Basler Einträge (BA 1) extrahiert.`);
	return results;
}

/**
 * 2. Alemannische Wikipedia: Wort:Schweizer_Vokabeln & Wort:Typische_alemannische_Wörter (CC BY-SA 4.0)
 */
async function importFromAlemannicWikiVocab(existingKeys) {
	console.log('[als.wiki] Lade Wort:Schweizer_Vokabeln...');
	const data = await fetchJson(
		'https://als.wikipedia.org/w/api.php?action=parse&page=Wort:Schweizer_Vokabeln&prop=wikitext&format=json'
	);
	const wikitext = data?.parse?.wikitext?.['*'] || '';
	const lines = wikitext.split('\n');

	const results = [];
	const seenDe = new Set(existingKeys);

	for (const line of lines) {
		// Match lines explicitly tagged BS (Baseldytsch), whether italic or plain
		if (!line.startsWith('*') || !/\bBS\b/.test(line)) continue;
		const cleaned = line
			.replace(/^\*+\s*/, '')
			.replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
			.replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
			.replace(/''+/g, '')
			.trim();

		const eqIdx = cleaned.indexOf('=');
		if (eqIdx === -1) continue;

		let bsPart = cleaned.slice(0, eqIdx).trim();
		let dePart = cleaned.slice(eqIdx + 1).trim();

		// Extract grammatical gender tag if present
		bsPart = bsPart.replace(/\s+[mfn]$/i, '').trim();
		// Extract parenthetical etymology note
		const parenMatch = dePart.match(/\(([^)]+)\)/);
		const extraNote = parenMatch ? parenMatch[1].trim() : '';
		dePart = dePart
			.replace(/\([^)]*\)/g, '')
			.replace(/,\s*BS\b.*$/i, '')
			.replace(/\bBS\b/g, '')
			.replace(/,\s*$/, '')
			.replace(/ß/g, 'ss')
			.trim();

		if (!bsPart || !dePart || dePart.length > 48 || bsPart.length > 48) continue;
		const key = normalizeKey(dePart);
		if (seenDe.has(key) || hasSensitiveData(dePart) || hasSensitiveData(bsPart)) continue;
		seenDe.add(key);

		results.push({
			id: `alswiki-bs-${slugify(dePart)}`,
			entry_type: dePart.includes(' ') ? 'idiom' : 'word',
			de: dePart,
			bs_modern: bsPart,
			bs_traditional: bsPart,
			variants: { bs_modern: [], bs_traditional: [] },
			grammar_tags: ['lexik', 'alemannic-wiki'],
			notes: `Aus der Alemannischen Wikipedia (Wort:Schweizer Vokabeln, Markierung BS = Baseldytsch)${extraNote ? ` · Hinweis: ${extraNote}` : ''}.`,
			source_name: 'Alemannische Wikipedia',
			source_url: 'https://als.wikipedia.org/wiki/Wort:Schweizer_Vokabeln',
			source_license: 'CC BY-SA 4.0',
			status: 'community'
		});
	}

	console.log(`[als.wiki] ${results.length} explizit mit BS markierte Vokabeln extrahiert.`);
	return results;
}

/**
 * 2b. Alemannische Wikipedia: Gemeinden des Kantons Basel-Stadt & Basel-Landschaft (CC BY-SA 4.0)
 * Extrahiert offizielle Ortsnamen (DE) und ihre lokalen Basler/Baselbieter Mundartformen.
 */
async function importFromBaselPlaceNames(existingKeys) {
	const pages = [
		{
			title: 'Gemeinden_des_Kantons_Basel-Stadt',
			region: 'Kanton Basel-Stadt',
			tag: 'basel-stadt'
		},
		{
			title: 'Gemeinden_des_Kantons_Basel-Landschaft',
			region: 'Kanton Basel-Landschaft',
			tag: 'baselland'
		}
	];

	const results = [];
	const seenDe = new Set(existingKeys);

	const cleanWikiCell = (raw) =>
		String(raw || '')
			.replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
			.replace(/<ref[^>]*\/>/g, '')
			.replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
			.replace(/''+/g, '')
			.replace(/<[^>]+>/g, '')
			.replace(/ß/g, 'ss')
			.replace(/\s+/g, ' ')
			.trim();

	for (const src of pages) {
		console.log(`[als.wiki-places] Lade ${src.title}...`);
		try {
			const data = await fetchJson(
				`https://als.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(src.title)}&prop=wikitext&format=json`
			);
			const wikitext = data?.parse?.wikitext?.['*'] || '';
			const lines = wikitext.split('\n');

			for (const line of lines) {
				if (!line.startsWith('|') || line.startsWith('|-') || line.startsWith('|}') || line.startsWith('|+')) {
					continue;
				}
				const cells = line.slice(1).split('||');
				if (cells.length < 2) continue;

				// BS table includes coat-of-arms in cell 0; BL table puts coat-of-arms on previous line
				const hasImageCol = /\[\[(?:Datei|File|Image):/i.test(cells[0]);
				const deRawCell = hasImageCol ? cells[1] : cells[0];
				const dialectRawCell = hasImageCol ? cells[2] : cells[1];
				if (!deRawCell || !dialectRawCell) continue;

				const deName = cleanWikiCell(deRawCell)
					.replace(/\s*\([^)]*\)\s*/g, '')
					.trim();
				const rawDialect = cleanWikiCell(dialectRawCell);
				if (!deName || !rawDialect) continue;
				if (/\d/.test(deName) || /\d/.test(rawDialect)) continue;
				if (deName.length < 2 || deName.length > 42 || rawDialect.length < 2 || rawDialect.length > 60) {
					continue;
				}
				if (/^(?:Offiziell|schriftdütsch|Wappe|Name)/i.test(deName)) continue;

				// Extract optional parenthetical colloquial variants e.g. "Binnige (Binninge)" or "Münchestei, Minggestei"
				const variants = [];
				const parenMatches = [...rawDialect.matchAll(/\(([^)]+)\)/g)];
				for (const pm of parenMatches) {
					for (const part of pm[1].split(/[,;/]/)) {
						const v = part.trim();
						if (v.length >= 2 && v.length <= 36) variants.push(v);
					}
				}
				const mainPart = rawDialect.replace(/\([^)]*\)/g, '').trim();
				const mainForms = mainPart
					.split(/[,;/]/)
					.map((s) => s.trim())
					.filter((s) => s.length >= 2 && s.length <= 36);

				if (mainForms.length === 0) continue;
				const primary = mainForms[0];
				const extraVariants = [...mainForms.slice(1), ...variants].filter(
					(v, idx, arr) => v.toLowerCase() !== primary.toLowerCase() && arr.indexOf(v) === idx
				);

				const key = normalizeKey(deName);
				// Keep entries where the dialect spelling differs from Standard German or has dialect variants
				if (normalizeKey(primary) === key && extraVariants.length === 0) continue;
				if (seenDe.has(key) || hasSensitiveData(deName) || hasSensitiveData(primary)) continue;
				seenDe.add(key);

				results.push({
					id: `alswiki-place-${slugify(deName)}`,
					entry_type: 'word',
					de: deName,
					bs_modern: primary,
					bs_traditional: primary,
					variants: {
						bs_modern: extraVariants,
						bs_traditional: extraVariants
					},
					grammar_tags: ['ortsname', src.tag, 'alemannic-wiki'],
					notes: `Gemeindename im ${src.region} gemäss Alemannischer Wikipedia (offiziell: «${deName}» → Mundart: «${primary}»).`,
					source_name: 'Alemannische Wikipedia',
					source_url: `https://als.wikipedia.org/wiki/${src.title}`,
					source_license: 'CC BY-SA 4.0',
					status: 'community'
				});
			}
			await sleep(120);
		} catch (err) {
			console.warn(`[als.wiki-places] Konnte ${src.title} nicht laden:`, err.message);
		}
	}

	console.log(`[als.wiki-places] ${results.length} regionale Ortsnamen (BS/BL) extrahiert.`);
	return results;
}

/**
 * 3. Deutsches Wiktionary: Dialektausdrücke «Baseldeutsch» (CC BY-SA 4.0)
 */
async function importFromWiktionary(existingKeys) {
	console.log('[de.wikt] Suche nach Baseldeutsch-Dialektausdrücken...');
	const search = await fetchJson(
		'https://de.wiktionary.org/w/api.php?action=query&list=search&srsearch=%22Baseldeutsch:%22&srlimit=50&format=json'
	);
	const titles = (search?.query?.search || []).map((h) => h.title);

	const results = [];
	const seenDe = new Set(existingKeys);

	for (const title of titles) {
		if (title.includes(':')) continue; // Skip meta namespaces like Verzeichnis:
		const key = normalizeKey(title);
		if (seenDe.has(key)) continue;

		try {
			const page = await fetchJson(
				`https://de.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json`
			);
			const text = page?.parse?.wikitext?.['*'] || '';
			const match = text.match(/Baseldeutsch:\s*([^\n]+)/i);
			if (!match) continue;

			const rawLine = match[1]
				.replace(/\{\{[^}]+\}\}/g, '')
				.replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
				.replace(/''+/g, '')
				.replace(/\[[^\]]+\]/g, '') // remove IPA brackets
				.replace(/\b[mfn]\b\.?/g, '')
				.replace(/<[^>]+>/g, '')
				.trim();

			const forms = rawLine
				.split(/[,;/]/)
				.map((f) => f.trim())
				.filter((f) => f.length >= 2 && f.length <= 40 && !hasSensitiveData(f));

			if (forms.length === 0) continue;
			seenDe.add(key);

			results.push({
				id: `dewikt-${slugify(title)}`,
				entry_type: 'word',
				de: title.replace(/ß/g, 'ss'),
				bs_modern: forms[0],
				bs_traditional: forms[0],
				variants: {
					bs_modern: forms.slice(1),
					bs_traditional: forms.slice(1)
				},
				grammar_tags: ['lexik', 'wiktionary'],
				notes: `Aus dem Deutschen Wiktionary (Abschnitt Dialektausdrücke → Baseldeutsch).`,
				source_name: 'Deutsches Wiktionary',
				source_url: `https://de.wiktionary.org/wiki/${encodeURIComponent(title)}`,
				source_license: 'CC BY-SA 4.0',
				status: 'community'
			});
			await sleep(100);
		} catch {
			// Skip transient errors
		}
	}

	console.log(`[de.wikt] ${results.length} Baseldeutsch-Einträge extrahiert.`);
	return results;
}

/**
 * 4. Schweizerisches Idiotikon digital REST-API (CC BY-SA 4.0) – Lemma-Anreicherung
 */
async function enrichWithIdiotikon(entries, maxLookups = 150) {
	const targetEntries = entries.slice(0, maxLookups);
	console.log(`[Idiotikon] Reichere bis zu ${targetEntries.length} Einträge mit Idiotikon-Belegen an...`);
	let enriched = 0;

	const BATCH = 5;
	for (let i = 0; i < targetEntries.length; i += BATCH) {
		const slice = targetEntries.slice(i, i + BATCH);
		await Promise.all(
			slice.map(async (entry) => {
				if (entry.grammar_tags.includes('ortsname')) return;
				const queryWord = entry.bs_traditional.split(/\s+/)[0];
				if (!queryWord || queryWord.length < 3) return;

				try {
					const data = await fetchJson(
						`https://digital.idiotikon.ch/api/lemmata?query=${encodeURIComponent(queryWord)}&limit=3`
					);
					const hit = (data?.results || []).find(
						(r) => r.vol && r.col && normalizeKey(r.lemmaSimple || r.lemmaText) === normalizeKey(queryWord)
					);
					if (hit) {
						const refText = `Schweizerisches Idiotikon Bd. ${hit.vol}, Sp. ${hit.col} (${hit.url})`;
						if (!entry.notes.includes('Schweizerisches Idiotikon')) {
							entry.notes = `${entry.notes} Beleg: ${refText}.`.trim();
						}
						if (!entry.grammar_tags.includes('idiotikon')) {
							entry.grammar_tags.push('idiotikon');
						}
						enriched += 1;
					}
				} catch {
					// Best-effort enrichment
				}
			})
		);
		await sleep(110);
	}

	console.log(`[Idiotikon] ${enriched} Einträge mit Band/Spalte & Direktlink angereichert.`);
}

/**
 * 5. Optional: Alemannische Wikipedia Kategorie:Artikel uf Baseldytsch -> JSONL-Korpus (CC BY-SA 4.0)
 * Extrahiert saubere Baseldeutsche Beispielsätze inkl. de.wikipedia.org-Interwiki-Referenz für Phase-2-Training.
 */
async function exportBaseldytschWikiCorpus(limit) {
	const fullArticles = hasFlag('full-articles');
	const maxPerArticle = fullArticles ? 25 : 4;
	console.log(
		`[als.wiki-corpus] Lade bis zu ${limit} Artikel aus Kategorie:Artikel_uf_Baseldytsch (${fullArticles ? 'Volltext' : 'Einleitung'})...`
	);
	const members = [];
	let cmcontinue = '';
	while (members.length < limit) {
		const batchSize = Math.min(limit - members.length, 500);
		const url =
			`https://als.wikipedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Kategorie:Artikel_uf_Baseldytsch&cmnamespace=0&cmlimit=${batchSize}&format=json` +
			(cmcontinue ? `&cmcontinue=${encodeURIComponent(cmcontinue)}` : '');
		const catData = await fetchJson(url);
		const pageMembers = catData?.query?.categorymembers || [];
		members.push(...pageMembers);
		cmcontinue = catData?.continue?.cmcontinue || '';
		if (!cmcontinue || pageMembers.length === 0) break;
	}

	const rows = [];
	const seenSentences = new Set();
	const selected = members.slice(0, limit);
	const BATCH = 5;

	for (let i = 0; i < selected.length; i += BATCH) {
		const chunk = selected.slice(i, i + BATCH);
		const pageIds = chunk.map((m) => m.pageid).join('|');
		try {
			const introParam = fullArticles ? '' : '&exintro=1';
			const pageData = await fetchJson(
				`https://als.wikipedia.org/w/api.php?action=query&prop=extracts|langlinks&explaintext=1${introParam}&lllang=de&pageids=${pageIds}&format=json`
			);
			const pages = Object.values(pageData?.query?.pages || {});

			for (const page of pages) {
				if (!page?.extract) continue;
				const deTitle = page.langlinks?.[0]?.['*'] || null;
				// Strip section headings (== Titel ==) and protect German/Alemannic ordinals (e.g. «14. Joorhundert», «3. Mai»)
				const cleanedExtract = page.extract
					.replace(/==+[^=]+==+/g, '\n')
					.replace(
						/\b(\d{1,4})\.\s+(?=(?:Joorhundert|Johrhundert|Joor|Johr|Januar|Februar|März|April|Mai|Juni|Juli|August|Septämber|September|Oktober|Novämber|November|Dezämber|Dezember|Platz|Rang|Klasse|Wältchrieg|Wältkrieg|Krieg|Sitzig)\b)/gi,
						'$1\u0007 '
					)
					.replace(/\s+/g, ' ');

				const sentences = cleanedExtract
					.split(/(?<!\b\d{1,2})(?<!\b(?:dr|st|ca|vgl|bzw|usw|nr|z\.B))(?<=[.!?])\s+(?=[A-ZÄÖÜ])/i)
					.map((s) => s.replace(/\u0007/g, '.').trim())
					.filter((s) => {
						if (s.length < 28 || s.length > 240 || hasSensitiveData(s)) return false;
						if (/[{}|[\]=<>]/.test(s)) return false;
						const openParens = (s.match(/\(/g) || []).length;
						const closeParens = (s.match(/\)/g) || []).length;
						if (openParens !== closeParens) return false;
						if (
							/^(?:Januar|Februar|März|April|Mai|Juni|Juli|August|Septämber|September|Oktober|Novämber|November|Dezämber|Dezember)\b/i.test(
								s
							)
						) {
							return false;
						}
						return true;
					});

				for (const sentence of sentences.slice(0, maxPerArticle)) {
					const normS = normalizeKey(sentence);
					if (seenSentences.has(normS)) continue;
					seenSentences.add(normS);
					rows.push({
						bs_text: sentence,
						als_title: page.title,
						de_title: deTitle,
						als_url: `https://als.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
						de_url: deTitle
							? `https://de.wikipedia.org/wiki/${encodeURIComponent(deTitle.replace(/ /g, '_'))}`
							: null,
						source_name: 'Alemannische Wikipedia (Kategorie:Artikel uf Baseldytsch)',
						license: 'CC BY-SA 4.0'
					});
				}
			}
			await sleep(100);
		} catch {
			// Skip batch on transient error
		}
	}

	await fs.mkdir(IMPORTED_DIR, { recursive: true });
	const jsonl = rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
	await fs.writeFile(WIKI_CORPUS_OUT, jsonl, 'utf8');
	console.log(
		`[als.wiki-corpus] ${rows.length} Baseldytsch-Sätze aus ${selected.length} Artikeln in ${path.relative(ROOT, WIKI_CORPUS_OUT)} gespeichert.`
	);
}

async function main() {
	await fs.mkdir(IMPORTED_DIR, { recursive: true });
	const existingKeys = await loadExistingKeys();
	console.log(`Bereits kuratierte Einträge (Deduplizierung): ${existingKeys.size}`);

	const collected = [];
	const mergedKeys = new Set(existingKeys);

	const appendUnique = (items) => {
		for (const item of items) {
			const k = normalizeKey(item.de);
			if (!mergedKeys.has(k)) {
				mergedKeys.add(k);
				collected.push(item);
			}
		}
	};

	if (runWikiVocab) {
		appendUnique(await importFromAlemannicWikiVocab(mergedKeys));
	}
	if (runPlaceNames) {
		appendUnique(await importFromBaselPlaceNames(mergedKeys));
	}
	if (runWiktionary) {
		appendUnique(await importFromWiktionary(mergedKeys));
	}
	if (runSds) {
		appendUnique(await importFromSds(mergedKeys, sdsLimit));
	}
	if (runIdiotikon && collected.length > 0) {
		await enrichWithIdiotikon(collected, idiotikonLimit);
	}

	if (runSds || runWikiVocab || runPlaceNames || runWiktionary) {
		await fs.writeFile(
			OPEN_SOURCES_OUT,
			JSON.stringify(
				collected
					.filter((e) => ![e.de, e.bs_modern, e.bs_traditional].some(isHeading))
					.map((e) => ({
						...e,
						de: cleanLabel(e.de),
						variants: {
							bs_modern: cleanVariants(e.variants?.bs_modern),
							bs_traditional: cleanVariants(e.variants?.bs_traditional)
						},
						style_origin: 'unclassified'
					})),
				null,
				2
			) + '\n',
			'utf8'
		);
		console.log(
			`\nFertig! ${collected.length} frei lizenzierte Einträge (CC BY-SA 4.0) geschrieben nach ${path.relative(ROOT, OPEN_SOURCES_OUT)}.`
		);
	}

	if (runWikiCorpus) {
		await exportBaseldytschWikiCorpus(corpusLimit);
	}
}

main().catch((err) => {
	console.error('Import fehlgeschlagen:', err);
	process.exit(1);
});
