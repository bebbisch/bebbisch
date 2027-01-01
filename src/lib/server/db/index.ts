import { createHash } from 'node:crypto';
import { rankEntriesForQuery } from '../../shared/offlineTranslator.ts';
import {
	cleanLabel,
	cleanVariants,
	hasSuspiciousFormArtifacts,
	isHeading,
	repairHeadingForms,
	forms,
	formKey,
	reviewForms,
	searchOrder,
	type Reviews
} from '../../shared/lexicon.ts';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import * as schema from './schema';
import type { EntryRow, SuggestionRow } from './schema';
import starterPhrases from '../../../../data/examples/starter-phrases.json';
import corePhrases from '../../../../data/core-phrases.json';
import coreGlossary from '../../../../data/core-glossary.json';
import expandedVerbs from '../../../../data/expanded-verbs.json';
import expandedVocabulary from '../../../../data/expanded-vocabulary.json';
import expandedPhrases from '../../../../data/expanded-phrases.json';
import openSourcesData from '../../../../data/imported/open-sources.json';
import { expandAlemannicTokens, normalizeLookupText } from '../../shared/alemannicPhonetics.ts';

export type EntryType = 'phrase' | 'word' | 'idiom';

interface RawSeedEntry {
	id: string;
	entry_type?: string;
	de: string;
	bs_modern: string;
	bs_traditional: string;
	variants?: {
		bs_modern?: string[];
		bs_traditional?: string[];
	};
	grammar_tags?: string[];
	notes?: string;
	source_name?: string;
	source_url?: string;
	source_license?: string;
	status?: string;
}

export const SEED_VERSION = 'v0.9.2-clean-labels';

function escapeLikePattern(raw: string): string {
	return raw.replace(/[%_\\]/g, '\\$&');
}

function normalizeSeedType(raw?: string): EntryType {
	if (raw === 'word' || raw === 'idiom' || raw === 'phrase') return raw;
	return 'phrase';
}

function withPluralNotes(notes: string, modern: string[] = [], traditional: string[] = []) {
	const parts = [notes];
	for (const [label, variants] of [['Modern', modern], ['Traditionell', traditional]] as const) {
		for (const variant of variants) {
			if (/^Plural\s*:/iu.test(variant)) {
				const note = label + ' · ' + variant;
				if (!notes.includes(note)) parts.push(note);
			}
		}
	}
	return parts.filter(Boolean).join('\n');
}

function buildAllSeedEntries(): Array<{
	slug: string;
	entryType: EntryType;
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
	status: 'community' | 'verified';
	authorName: string;
	upvotes: number;
}> {
	const groups: Array<{
		items: RawSeedEntry[];
		defaultAuthor: string;
		defaultSource: string;
		defaultStatus: 'community' | 'verified';
	}> = [
		{
			items: starterPhrases as RawSeedEntry[],
			defaultAuthor: 'Bebbisch.ch Starter',
			defaultSource: 'Bebbisch.ch Kuratiert',
			defaultStatus: 'verified'
		},
		{
			items: corePhrases as RawSeedEntry[],
			defaultAuthor: 'Bebbisch.ch Kuratiert',
			defaultSource: 'Bebbisch.ch Kuratiert',
			defaultStatus: 'verified'
		},
		{
			items: coreGlossary as RawSeedEntry[],
			defaultAuthor: 'Bebbisch.ch Kuratiert',
			defaultSource: 'Bebbisch.ch Kuratiert',
			defaultStatus: 'verified'
		},
		{
			items: expandedVerbs as RawSeedEntry[],
			defaultAuthor: 'Bebbisch.ch Erweiterung',
			defaultSource: 'Bebbisch.ch Erweiterung',
			defaultStatus: 'community'
		},
		{
			items: expandedVocabulary as RawSeedEntry[],
			defaultAuthor: 'Bebbisch.ch Erweiterung',
			defaultSource: 'Bebbisch.ch Erweiterung',
			defaultStatus: 'community'
		},
		{
			items: expandedPhrases as RawSeedEntry[],
			defaultAuthor: 'Bebbisch.ch Erweiterung',
			defaultSource: 'Bebbisch.ch Erweiterung',
			defaultStatus: 'community'
		},
		{
			items: openSourcesData as RawSeedEntry[],
			defaultAuthor: 'Offene Quellen (CC BY-SA 4.0)',
			defaultSource: 'Offene Quellen',
			defaultStatus: 'community'
		}
	];

	const seenSlugs = new Set<string>();
	const result: ReturnType<typeof buildAllSeedEntries> = [];

	for (const group of groups) {
		for (const item of group.items) {
			if (!item?.id || seenSlugs.has(item.id) || isHeading(item.de)) continue;
			const cleanedForms = repairHeadingForms({
				bsModern: item.bs_modern,
				bsTraditional: item.bs_traditional,
				variantsModern: item.variants?.bs_modern,
				variantsTraditional: item.variants?.bs_traditional
			});
			if (!cleanedForms.bsModern && !cleanedForms.bsTraditional) continue;
			seenSlugs.add(item.id);

			const status: 'community' | 'verified' =
				item.status === 'community' || item.status === 'verified' ? item.status : group.defaultStatus;

			result.push({
				slug: item.id,
				entryType: normalizeSeedType(item.entry_type),
				de: cleanLabel(item.de),
				bsModern: cleanedForms.bsModern,
				bsTraditional: cleanedForms.bsTraditional,
				variantsModern: cleanedForms.variantsModern,
				variantsTraditional: cleanedForms.variantsTraditional,
				grammarTags:
					group.defaultSource === 'Offene Quellen'
						? [...(item.grammar_tags ?? []), 'unclassified']
						: (item.grammar_tags ?? []),
				notes: withPluralNotes(item.notes?.trim() ?? '', item.variants?.bs_modern, item.variants?.bs_traditional),
				sourceName: item.source_name?.trim() || group.defaultSource,
				sourceUrl: item.source_url?.trim() || '',
				sourceLicense: item.source_license?.trim() || 'CC BY-SA 4.0',
				status,
				authorName: item.source_name?.trim() || group.defaultAuthor,
				upvotes: 0
			});
		}
	}

	return result;
}

const ALL_SEEDS = buildAllSeedEntries();
const SEED_SLUGS = new Set(ALL_SEEDS.map((s) => s.slug));
const CURATED_FLAG_HIDE_THRESHOLD = 3;

interface DictionarySnapshotCache {
	version: string;
	etag: string;
	payloadJson: string;
}

let dictionarySnapshotCache: DictionarySnapshotCache | null = null;

export function invalidateDictionaryCache(): void {
	dictionarySnapshotCache = null;
}

export function resolveDatabaseUrl(): string | null {
	if (process.env.DATABASE_URL) {
		return process.env.DATABASE_URL;
	}
	if (process.env.CLOUDRON_POSTGRESQL_URL) {
		return process.env.CLOUDRON_POSTGRESQL_URL;
	}
	const host = process.env.CLOUDRON_POSTGRESQL_HOST;
	const port = process.env.CLOUDRON_POSTGRESQL_PORT ?? '5432';
	const db = process.env.CLOUDRON_POSTGRESQL_DATABASE;
	const user = process.env.CLOUDRON_POSTGRESQL_USERNAME;
	const pass = process.env.CLOUDRON_POSTGRESQL_PASSWORD;

	if (host && db && user && pass) {
		return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}/${db}`;
	}
	return null;
}

export function isDirectCommunityReviewEnabled(): boolean {
	return process.env.COMMUNITY_DIRECT_REVIEW === 'true';
}

const VERIFIED_UPVOTE_THRESHOLD = 3;

let pool: Pool | null = null;
let dbInstance: NodePgDatabase<typeof schema> | null = null;
let initPromise: Promise<void> | null = null;
let pgTrgmAvailable = false;

const memoryEntries: EntryRow[] = ALL_SEEDS.map((seed, idx) => ({
	id: idx + 1,
	slug: seed.slug,
	reviews: reviewForms(seed, seed.status === 'verified' ? 'editorial' : 'open'),
	trainingApproved: false,
	modelVersion: '',
	sense: '',
	entryType: seed.entryType,
	de: seed.de,
	bsModern: seed.bsModern,
	bsTraditional: seed.bsTraditional,
	variantsModern: seed.variantsModern,
	variantsTraditional: seed.variantsTraditional,
	grammarTags: seed.grammarTags,
	notes: seed.notes,
	sourceName: seed.sourceName,
	sourceUrl: seed.sourceUrl,
	sourceLicense: seed.sourceLicense,
	upvotes: seed.upvotes,
	downvotes: 0,
	flags: 0,
	status: seed.status,
	authorName: seed.authorName,
	createdAt: new Date(Date.now() - idx * 1000)
}));

const memorySuggestions: SuggestionRow[] = [];

export function isPostgresConfigured(): boolean {
	return resolveDatabaseUrl() !== null;
}

export async function getDb(): Promise<NodePgDatabase<typeof schema> | null> {
	const url = resolveDatabaseUrl();
	if (!url) return null;

	if (!pool) {
		pool = new Pool({
			connectionString: url,
			max: 10,
			connectionTimeoutMillis: 4000,
			idleTimeoutMillis: 30000
		});
		pool.on('error', (err) => {
			console.error('[bebbisch] Idle PostgreSQL client error:', err.message);
		});
		dbInstance = drizzle(pool, { schema });
	}

	if (!initPromise && pool && dbInstance) {
		const activePool = pool;
		const activeDb = dbInstance;
		initPromise = ensureSchemaAndSeed(activePool, activeDb).catch((err) => {
			// Allow retry on next request if PostgreSQL was still starting up
			initPromise = null;
			throw err;
		});
	}

	if (initPromise) {
		await initPromise;
	}

	return dbInstance;
}

/** Only after the shared migrations have completed. */
export async function sentencePool() {
	return (await getDb()) ? pool : null;
}

export async function pingDatabase(): Promise<'postgresql' | 'memory' | 'error'> {
	// Cloudron must not switch traffic to a build with an unfinished or failed migration.
	try {
		const db = await getDb();
		if (!db) return 'memory';
		await db.execute(sql`SELECT 1`);
		return 'postgresql';
	} catch (error) {
		console.error('[bebbisch] Database readiness check failed:', error instanceof Error ? error.message : 'unknown');
		return 'error';
	}
}

async function ensureSchemaAndSeed(pgPool: Pool, db: NodePgDatabase<typeof schema>): Promise<void> {
	await pgPool.query(`
		CREATE TABLE IF NOT EXISTS sentence_pairs (
			id SERIAL PRIMARY KEY,
			task TEXT NOT NULL,
			de TEXT NOT NULL,
			modern TEXT NOT NULL,
			traditional TEXT NOT NULL,
			device TEXT NOT NULL,
			author_id TEXT NOT NULL,
			consent TEXT NOT NULL,
			submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			released_by TEXT,
			released_at TIMESTAMPTZ,
			UNIQUE(task,device)
		);
		CREATE UNIQUE INDEX IF NOT EXISTS sentence_released_task ON sentence_pairs(task) WHERE released_at IS NOT NULL;
		CREATE INDEX IF NOT EXISTS sentence_device_time ON sentence_pairs(device,submitted_at);
		CREATE TABLE IF NOT EXISTS sentence_reviews (
			pair_id INTEGER NOT NULL REFERENCES sentence_pairs(id) ON DELETE CASCADE,
			reviewer TEXT NOT NULL,
			device TEXT NOT NULL,
			verdict TEXT NOT NULL CHECK(verdict IN ('ok','meaning','style','privacy')),
			reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			PRIMARY KEY(pair_id,reviewer),
			UNIQUE(pair_id,device)
		);

		CREATE TABLE IF NOT EXISTS entries (
			id SERIAL PRIMARY KEY,
			slug TEXT NOT NULL UNIQUE,
			entry_type TEXT NOT NULL DEFAULT 'phrase',
			de TEXT NOT NULL,
			bs_modern TEXT NOT NULL,
			bs_traditional TEXT NOT NULL,
			variants_modern JSONB NOT NULL DEFAULT '[]'::jsonb,
			variants_traditional JSONB NOT NULL DEFAULT '[]'::jsonb,
			grammar_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
			notes TEXT NOT NULL DEFAULT '',
			source_name TEXT NOT NULL DEFAULT 'Bebbisch.ch Community',
			source_url TEXT NOT NULL DEFAULT '',
			source_license TEXT NOT NULL DEFAULT 'CC BY-SA 4.0',
			upvotes INTEGER NOT NULL DEFAULT 0,
			downvotes INTEGER NOT NULL DEFAULT 0,
			flags INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'pending',
			author_name TEXT NOT NULL DEFAULT 'Community',
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);

		CREATE TABLE IF NOT EXISTS suggestions (
			id SERIAL PRIMARY KEY,
			entry_id INTEGER REFERENCES entries(id) ON DELETE SET NULL,
			source_text TEXT NOT NULL,
			direction TEXT NOT NULL,
			dialect_style TEXT NOT NULL,
			proposed_translation TEXT NOT NULL,
			notes TEXT NOT NULL DEFAULT '',
			author_name TEXT NOT NULL DEFAULT 'Anonym',
			upvotes INTEGER NOT NULL DEFAULT 0,
			flags INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'pending',
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);

		CREATE TABLE IF NOT EXISTS app_meta (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		);

		-- Idempotent upgrades for existing v0.1.x / v0.2.x installations
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS flags INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS entry_type TEXT NOT NULL DEFAULT 'phrase';
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS source_name TEXT NOT NULL DEFAULT 'Bebbisch.ch Community';
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS source_url TEXT NOT NULL DEFAULT '';
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS source_license TEXT NOT NULL DEFAULT 'CC BY-SA 4.0';
		ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS flags INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';

		ALTER TABLE entries ADD COLUMN IF NOT EXISTS reviews JSONB NOT NULL DEFAULT '{}';
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS training_approved BOOLEAN NOT NULL DEFAULT false;
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS model_version TEXT NOT NULL DEFAULT '';
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS sense TEXT NOT NULL DEFAULT '';
		CREATE TABLE IF NOT EXISTS form_votes (
			entry_id INTEGER REFERENCES entries(id) ON DELETE CASCADE,
			voter TEXT NOT NULL, form TEXT NOT NULL, vote INTEGER NOT NULL,
			PRIMARY KEY (entry_id,form,voter)
		);
		CREATE TABLE IF NOT EXISTS entry_flags (
			entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
			reporter TEXT NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			PRIMARY KEY (entry_id, reporter)
		);
		-- Helpful lookup indexes for scalable glossary & translation search
		CREATE OR REPLACE FUNCTION bebbisch_lookup_v1(t text) RETURNS text
 LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $fn$
 SELECT trim(regexp_replace(replace(lower(t),'ß','ss'),'[][[:space:].,!?;:"''„“‚‘()«»–—]+',' ','g'))
 $fn$;
 CREATE OR REPLACE FUNCTION bebbisch_forms_v1(m text,t text,mv jsonb,tv jsonb)
 RETURNS text[] LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path FROM CURRENT AS $fn$
 SELECT ARRAY(SELECT bebbisch_lookup_v1(v) FROM jsonb_array_elements_text(jsonb_build_array(m,t)||mv||tv) v WHERE v <> '')
 $fn$;
 CREATE INDEX IF NOT EXISTS entries_de_norm_v1 ON entries (bebbisch_lookup_v1(de));
 CREATE INDEX IF NOT EXISTS entries_bs_norm_v1 ON entries USING GIN (bebbisch_forms_v1(bs_modern,bs_traditional,variants_modern,variants_traditional));
 CREATE INDEX IF NOT EXISTS entries_status_type_idx ON entries (status, entry_type);
		CREATE INDEX IF NOT EXISTS entries_lower_de_idx ON entries (LOWER(de));
		CREATE INDEX IF NOT EXISTS entries_lower_bs_modern_idx ON entries (LOWER(bs_modern));
		CREATE INDEX IF NOT EXISTS entries_lower_bs_trad_idx ON entries (LOWER(bs_traditional));
	`);

	// Optional PostgreSQL trigram fuzzy search (pg_trgm) for orthographic dialect variants & typos
	try {
		await pgPool.query(`
			CREATE EXTENSION IF NOT EXISTS pg_trgm;
			CREATE INDEX IF NOT EXISTS entries_de_trgm_idx ON entries USING GIN (de gin_trgm_ops);
			CREATE INDEX IF NOT EXISTS entries_bs_modern_trgm_idx ON entries USING GIN (bs_modern gin_trgm_ops);
			CREATE INDEX IF NOT EXISTS entries_bs_trad_trgm_idx ON entries USING GIN (bs_traditional gin_trgm_ops);
		`);
		pgTrgmAvailable = true;
	} catch (err) {
		pgTrgmAvailable = false;
		console.warn(
			'[bebbisch] pg_trgm nicht verfügbar – verwende JS-Phonetik- & Trigramm-Scoring:',
			err instanceof Error ? err.message : String(err)
		);
	}

	// Versioned, one-time, concurrency-safe seeding for fresh installs & Cloudron updates
	const client = await pgPool.connect();
	try {
		await client.query('BEGIN');
		// Advisory transaction lock prevents duplicate seeding if two workers start at the exact same millisecond
		await client.query('SELECT pg_advisory_xact_lock(84729104)');

		const metaRes = await client.query<{ value: string }>(
			`SELECT value FROM app_meta WHERE key = 'seed_version'`
		);
		const currentSeedVersion = metaRes.rows[0]?.value ?? '';

		if (currentSeedVersion !== SEED_VERSION) {
			console.log(
				`[bebbisch] Einmaliges Datensatz-Update (${currentSeedVersion || 'neu'} → ${SEED_VERSION}): prüfe ${ALL_SEEDS.length} Einträge...`
			);
			const txDb = drizzle(client, { schema });
			let insertedCount = 0;
			const BATCH_SIZE = 50;

			for (let i = 0; i < ALL_SEEDS.length; i += BATCH_SIZE) {
				const batch = ALL_SEEDS.slice(i, i + BATCH_SIZE).map((s) => ({
					slug: s.slug,
					reviews: reviewForms(s, s.status === 'verified' ? 'editorial' : 'open'),
					entryType: s.entryType,
					de: s.de,
					bsModern: s.bsModern,
					bsTraditional: s.bsTraditional,
					variantsModern: s.variantsModern,
					variantsTraditional: s.variantsTraditional,
					grammarTags: s.grammarTags,
					notes: s.notes,
					sourceName: s.sourceName,
					sourceUrl: s.sourceUrl,
					sourceLicense: s.sourceLicense,
					upvotes: s.upvotes,
					downvotes: 0,
					flags: 0,
					status: s.status,
					authorName: s.authorName
				}));

				const inserted = await txDb
					.insert(schema.entries)
					.values(batch)
					.onConflictDoNothing({ target: schema.entries.slug })
					.returning({ id: schema.entries.id });
				insertedCount += inserted.length;
			}

			// Migrate legacy and broken SDS heading / outline-prefixed rows without overwriting editorial work.
			const imported = new Set(openSourcesData.map((r) => r.id));
			for (const row of await txDb
				.select()
				.from(schema.entries)
				.where(or(inArray(schema.entries.slug, [...imported]), ilike(schema.entries.slug, 'sds-%')))) {
				const heading = [row.de, row.bsModern, row.bsTraditional].some(isHeading);
				const cleanedDe = cleanLabel(row.de);
				const deChanged = cleanedDe !== row.de && Boolean(cleanedDe);
				const repaired = repairHeadingForms(row);
				if (isHeading(row.de) || !cleanedDe || (heading && !repaired.bsModern && !repaired.bsTraditional)) {
					await txDb.delete(schema.entries).where(eq(schema.entries.id, row.id));
					continue;
				}
				if (
					!row.grammarTags.includes('unclassified') ||
					heading ||
					deChanged ||
					repaired.variantsModern.length !== row.variantsModern.length ||
					repaired.variantsTraditional.length !== row.variantsTraditional.length
				) {
					const nextRow = heading ? { ...row, de: cleanedDe, ...repaired } : { ...row, de: cleanedDe };
					await txDb
						.update(schema.entries)
						.set({
							de: cleanedDe,
							grammarTags: [...new Set([...row.grammarTags, 'unclassified'])],
							...repaired,
							...(heading
								? {
										status: row.status === 'pending' && row.flags === 0 ? 'community' : row.status,
										trainingApproved: false,
										reviews: reviewForms(nextRow, 'open')
									}
								: {})
						})
						.where(eq(schema.entries.id, row.id));
				}
			}
			const legacy = await txDb
				.select()
				.from(schema.entries)
				.where(sql`reviews = '{}'::jsonb`);
			for (const row of legacy) {
				const patch: Partial<EntryRow> = {};
				if (row.bsModern === row.bsTraditional) {
					const modern = row.grammarTags.includes('modern-native'),
						trad = row.grammarTags.includes('trad-native');
					if (modern && !trad) patch.bsTraditional = '';
					if (trad && !modern) patch.bsModern = '';
				}
				if (imported.has(row.slug)) {
					patch.de = cleanLabel(row.de);
					Object.assign(patch, repairHeadingForms(row));
				}
				const seed = ALL_SEEDS.find((s) => s.slug === row.slug && s.de === (patch.de ?? row.de));
				if (seed) {
					patch.variantsModern = cleanVariants(row.variantsModern);
					patch.variantsTraditional = cleanVariants(row.variantsTraditional);
					patch.notes = withPluralNotes(row.notes, row.variantsModern, row.variantsTraditional);
				}
				// Historic votes applied to whole entries. Preserve editorial trust only for
				// forms whose text, direction and source still match the curated dictionary.
				const reviews = reviewForms({ ...row, ...patch }, 'open');
				if (row.status === 'verified' && seed?.status === 'verified') {
					const curated = reviewForms(seed, 'editorial');
					for (const key of Object.keys(reviews)) {
						if (curated[key] === 'editorial') reviews[key] = 'editorial';
					}
				}
				if (row.status === 'verified' && !patch.status && !Object.values(reviews).includes('editorial'))
					patch.status = 'community';
				patch.reviews = reviews;
				await txDb.update(schema.entries).set(patch).where(eq(schema.entries.id, row.id));
			}

			await client.query(
				`INSERT INTO app_meta (key, value) VALUES ('seed_version', $1)
				 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
				[SEED_VERSION]
			);
			console.log(
				`[bebbisch] Datensatz-Update ${SEED_VERSION} abgeschlossen: ${insertedCount} neue Einträge eingefügt (wird bei weiteren Neustarts übersprungen).`
			);
		}

		await client.query('COMMIT');
		invalidateDictionaryCache();
	} catch (err) {
		await client.query('ROLLBACK');
		throw err;
	} finally {
		client.release();
	}

	// Keep unused parameter reference clean
	void db;
}

export interface EntryCounts {
	total: number;
	phrases: number;
	words: number;
	idioms: number;
}

export async function countPublicEntries(): Promise<EntryCounts> {
	const db = await getDb();
	const publicStatuses = ['community', 'verified'];

	if (!db) {
		const pub = memoryEntries.filter((e) => publicStatuses.includes(e.status));
		return {
			total: pub.length,
			phrases: pub.filter((e) => e.entryType === 'phrase').length,
			words: pub.filter((e) => e.entryType === 'word').length,
			idioms: pub.filter((e) => e.entryType === 'idiom').length
		};
	}

	const rows = await db
		.select({
			entryType: schema.entries.entryType,
			count: sql<number>`count(*)::int`
		})
		.from(schema.entries)
		.where(inArray(schema.entries.status, publicStatuses))
		.groupBy(schema.entries.entryType);

	let phrases = 0;
	let words = 0;
	let idioms = 0;
	for (const row of rows) {
		if (row.entryType === 'word') words = row.count;
		else if (row.entryType === 'idiom') idioms = row.count;
		else phrases += row.count;
	}

	return {
		total: phrases + words + idioms,
		phrases,
		words,
		idioms
	};
}

/**
 * Lists publicly approved entries ('community' or 'verified'), optionally filtered by search query and type.
 */
export async function listEntries(
	query?: string,
	limit = 50,
	entryType?: 'all' | 'phrase' | 'word' | 'idiom' | 'lexicon',
	offset = 0,
	statusFilter: 'all-public' | 'verified' = 'all-public'
): Promise<EntryRow[]> {
	const db = await getDb();
	const trimmed = query?.trim();
	const publicStatuses = statusFilter === 'verified' ? ['verified'] : ['community', 'verified'];
	const safeOffset = Math.max(0, offset);

	const allowedTypes =
		entryType === 'phrase'
			? ['phrase']
			: entryType === 'word'
				? ['word']
				: entryType === 'idiom'
					? ['idiom']
					: entryType === 'lexicon'
						? ['word', 'idiom']
						: null;

	if (!db) {
		let pub = memoryEntries.filter((e) => publicStatuses.includes(e.status));
		if (allowedTypes) {
			pub = pub.filter((e) => allowedTypes.includes(e.entryType));
		}
		if (trimmed) {
			const q = trimmed.toLowerCase();
			pub = pub.filter(
				(e) =>
					e.de.toLowerCase().includes(q) ||
					e.bsModern.toLowerCase().includes(q) ||
					e.bsTraditional.toLowerCase().includes(q) ||
					e.variantsModern.some((v) => v.toLowerCase().includes(q)) ||
					e.variantsTraditional.some((v) => v.toLowerCase().includes(q)) ||
					e.notes.toLowerCase().includes(q) ||
					e.sourceName.toLowerCase().includes(q)
			);
		}
		return [...pub]
			.sort(
				(a, b) =>
					searchOrder(a, trimmed ?? '') - searchOrder(b, trimmed ?? '') ||
					b.upvotes - b.downvotes - (a.upvotes - a.downvotes) ||
					a.id - b.id
			)
			.slice(safeOffset, safeOffset + limit);
	}

	const conditions = [inArray(schema.entries.status, publicStatuses)];
	if (allowedTypes) {
		conditions.push(inArray(schema.entries.entryType, allowedTypes));
	}
	if (trimmed) {
		const escaped = escapeLikePattern(trimmed);
		const pattern = `%${escaped}%`;
		const searchCond = or(
			ilike(schema.entries.de, pattern),
			ilike(schema.entries.bsModern, pattern),
			ilike(schema.entries.bsTraditional, pattern),
			sql`${schema.entries.variantsModern}::text ILIKE ${pattern}`,
			sql`${schema.entries.variantsTraditional}::text ILIKE ${pattern}`,
			ilike(schema.entries.notes, pattern),
			ilike(schema.entries.sourceName, pattern)
		);
		if (searchCond) conditions.push(searchCond);
	}

	const escapedPrefix = trimmed ? `${escapeLikePattern(trimmed)}%` : '';
	const escapedSub = trimmed ? `%${escapeLikePattern(trimmed)}%` : '';

	return db
		.select()
		.from(schema.entries)
		.where(and(...conditions))
		.orderBy(
			...(trimmed
				? [
						sql`CASE
				WHEN lower(de) = lower(${trimmed}) OR lower(bs_modern)=lower(${trimmed}) OR lower(bs_traditional)=lower(${trimmed}) THEN 0
				WHEN EXISTS (SELECT FROM jsonb_array_elements_text(variants_modern || variants_traditional) v WHERE lower(v)=lower(${trimmed})) THEN 1
				WHEN de ILIKE ${escapedPrefix} OR bs_modern ILIKE ${escapedPrefix} OR bs_traditional ILIKE ${escapedPrefix} THEN 2
				WHEN de ILIKE ${escapedSub} THEN 3 ELSE 4 END`
					]
				: []),
			desc(sql`${schema.entries.upvotes} - ${schema.entries.downvotes}`),
			desc(schema.entries.createdAt),
			asc(schema.entries.id)
		)
		.offset(safeOffset)
		.limit(limit);
}

/**
 * Returns an O(1) cached public dictionary snapshot + ETag, avoiding full-table JSON
 * serialization and SHA-256 hashing on every client 304 check.
 */
export async function getPublicDictionarySnapshot(): Promise<DictionarySnapshotCache> {
	if (dictionarySnapshotCache) {
		return dictionarySnapshotCache;
	}
	const rows = await listEntries(undefined, 2147483647);
	const entries = rows.map(
		({ authorName, createdAt, flags, trainingApproved, modelVersion, ...fields }) => fields
	);
	const entriesJson = JSON.stringify(entries);
	const version = `${SEED_VERSION}-${createHash('sha256').update(entriesJson).digest('hex').slice(0, 12)}`;
	const etag = `"${version}"`;
	const payloadJson = `{"version":${JSON.stringify(version)},"entries":${entriesJson}}`;
	dictionarySnapshotCache = { version, etag, payloadJson };
	return dictionarySnapshotCache;
}

const IRREGULAR_DE_LEMMA_MAP: Record<string, string[]> = {
	gegeben: ['geben'],
	gibt: ['geben'],
	gibst: ['geben'],
	gib: ['geben'],
	gegangen: ['gehen'],
	ging: ['gehen'],
	kann: ['können'],
	kannst: ['können'],
	konnte: ['können'],
	könnte: ['können'],
	könnten: ['können'],
	könntet: ['können'],
	muss: ['müssen'],
	musst: ['müssen'],
	musste: ['müssen'],
	müsste: ['müssen'],
	darf: ['dürfen'],
	darfst: ['dürfen'],
	durfte: ['dürfen'],
	dürfte: ['dürfen'],
	dürften: ['dürfen'],
	soll: ['sollen'],
	sollst: ['sollen'],
	sollte: ['sollen'],
	solltest: ['sollen'],
	will: ['wollen'],
	willst: ['wollen'],
	wollte: ['wollen'],
	möchte: ['mögen'],
	möchtest: ['mögen'],
	kommst: ['kommen'],
	kommt: ['kommen'],
	gekommen: ['kommen'],
	kam: ['kommen'],
	bin: ['sein'],
	bist: ['sein'],
	ist: ['sein'],
	sind: ['sein'],
	seid: ['sein'],
	war: ['sein'],
	waren: ['sein'],
	wäre: ['sein'],
	gewesen: ['sein'],
	habe: ['haben'],
	hast: ['haben'],
	hat: ['haben'],
	habt: ['haben'],
	hatte: ['haben'],
	hätte: ['haben'],
	hätten: ['haben'],
	gehabt: ['haben'],
	wird: ['werden'],
	wirst: ['werden'],
	wurde: ['werden'],
	würde: ['werden'],
	geworden: ['werden'],
	gesagt: ['sagen'],
	weiss: ['wissen'],
	weisst: ['wissen'],
	gewusst: ['wissen'],
	nimmt: ['nehmen'],
	nimmst: ['nehmen'],
	nimm: ['nehmen'],
	genommen: ['nehmen'],
	sieht: ['sehen'],
	siehst: ['sehen'],
	gesehen: ['sehen'],
	isst: ['essen'],
	gegessen: ['essen'],
	trinkt: ['trinken'],
	getrunken: ['trinken'],
	schläft: ['schlafen'],
	geschlafen: ['schlafen'],
	fährt: ['fahren'],
	fährst: ['fahren'],
	gefahren: ['fahren'],
	läuft: ['laufen'],
	gelaufen: ['laufen'],
	hilft: ['helfen'],
	geholfen: ['helfen'],
	trägt: ['tragen'],
	getragen: ['tragen'],
	liest: ['lesen'],
	gelesen: ['lesen'],
	spricht: ['sprechen'],
	gesprochen: ['sprechen'],
	trifft: ['treffen'],
	getroffen: ['treffen'],
	fällt: ['fallen'],
	gefallen: ['fallen'],
	hält: ['halten'],
	lässt: ['lassen'],
	gelassen: ['lassen'],
	gebracht: ['bringen'],
	gedacht: ['denken'],
	gefunden: ['finden'],
	geblieben: ['bleiben'],
	geschrieben: ['schreiben'],
	gesessen: ['sitzen'],
	gelegen: ['liegen'],
	verloren: ['verlieren'],
	gewonnen: ['gewinnen'],
	verstanden: ['verstehen'],
	gekauft: ['kaufen'],
	äpfel: ['apfel'],
	häuser: ['haus'],
	keine: ['kein'],
	keinen: ['kein'],
	keinem: ['kein'],
	keiner: ['kein'],
	keines: ['kein']
};

function extractSearchTokens(text: string): string[] {
	const baseTokens = expandAlemannicTokens(text);
	const unique: string[] = [];
	const seen = new Set<string>();
	const push = (t: string) => {
		if (t && !seen.has(t)) {
			seen.add(t);
			unique.push(t);
		}
	};

	for (const token of baseTokens) {
		push(token);
		const expanded = IRREGULAR_DE_LEMMA_MAP[token];
		if (expanded) {
			for (const lemma of expanded) {
				push(lemma);
			}
		}
	}
	return unique.slice(0, 48);
}

/**
 * Scalable retrieval for the translation engine across the full glossary & phrase corpus.
 * Combines exact lookup, PostgreSQL pg_trgm trigram recall (when enabled),
 * Alemannic phonetic keys, and fuzzy trigram scoring.
 * Returns:
 *   - exact: literal source-side match
 *   - glossaryWords: matched word/idiom entries relevant to tokens in the input text
 *   - relatedPhrases: best matching parallel sentence pairs for few-shot RAG prompting
 */
export async function findRelevantEntries(
	text: string,
	direction: 'de-to-bs' | 'bs-to-de',
	style: 'modern' | 'traditional'
): Promise<{
	exact: EntryRow | null;
	glossaryWords: EntryRow[];
	relatedPhrases: EntryRow[];
}> {
	const db = await getDb();
	const publicStatuses = ['community', 'verified'];
	const norm = normalizeLookupText(text);
	const tokens = extractSearchTokens(text);
	let candidatePool: EntryRow[];

	if (!db) {
		candidatePool = memoryEntries.filter((e) => publicStatuses.includes(e.status));
	} else {
		// Query DB for exact match + token matches + optional pg_trgm fuzzy recall
		const statusFilter = inArray(schema.entries.status, publicStatuses);
		// Try source-side equality before the expensive fuzzy lookup.
		const e = schema.entries;
		const exactRows = norm
			? await db
					.select()
					.from(e)
					.where(
						and(
							statusFilter,
							direction === 'de-to-bs'
								? sql`bebbisch_lookup_v1(de) = ${norm}`
								: sql`bebbisch_forms_v1(bs_modern,bs_traditional,variants_modern,variants_traditional) @> ARRAY[${norm}]::text[]`
						)
					)
					.orderBy(asc(e.id))
			: [];
		if (exactRows.length) {
			const { exact } = rankEntriesForQuery(text, exactRows, { direction, style });
			if (exact && exact.entryType !== 'phrase') return { exact, glossaryWords: [], relatedPhrases: [] };
		}
		const tokenConditions = [];

		// Direct exact / substring check on normalized input (including variant arrays)
		if (norm.length >= 2 && norm.length <= 160) {
			const cleanPattern = `%${escapeLikePattern(norm)}%`;
			tokenConditions.push(
				ilike(schema.entries.de, cleanPattern),
				ilike(schema.entries.bsModern, cleanPattern),
				ilike(schema.entries.bsTraditional, cleanPattern),
				sql`${schema.entries.variantsModern}::text ILIKE ${cleanPattern}`,
				sql`${schema.entries.variantsTraditional}::text ILIKE ${cleanPattern}`
			);
		}

		// Token-level ILIKE lookup (capped at 24 tokens so longer messages still match contractions & expanded lemmas)
		const rankedTokens = [...tokens].filter((t) => t.length >= 3).slice(0, 24);

		for (const tok of rankedTokens) {
			const p = `%${escapeLikePattern(tok)}%`;
			tokenConditions.push(
				ilike(schema.entries.de, p),
				ilike(schema.entries.bsModern, p),
				ilike(schema.entries.bsTraditional, p),
				sql`${schema.entries.variantsModern}::text ILIKE ${p}`,
				sql`${schema.entries.variantsTraditional}::text ILIKE ${p}`
			);
		}

		// PostgreSQL pg_trgm fuzzy recall for dialect spelling variants & typos (e.g. Herdöpfel, Chuchi, Nastuch -> Nastuech)
		const trgmConditions = [];
		if (pgTrgmAvailable) {
			if (norm.length >= 4 && norm.length <= 160) {
				trgmConditions.push(
					sql`similarity(${schema.entries.de}, ${norm}) > 0.35`,
					sql`similarity(${schema.entries.bsModern}, ${norm}) > 0.35`,
					sql`similarity(${schema.entries.bsTraditional}, ${norm}) > 0.35`,
					sql`similarity(${schema.entries.variantsModern}::text, ${norm}) > 0.25`,
					sql`similarity(${schema.entries.variantsTraditional}::text, ${norm}) > 0.25`
				);
			}
			for (const tok of rankedTokens.filter((t) => t.length >= 4).slice(0, 8)) {
				trgmConditions.push(
					sql`similarity(${schema.entries.bsModern}, ${tok}) > 0.45`,
					sql`similarity(${schema.entries.bsTraditional}, ${tok}) > 0.45`
				);
			}
		}

		const [matchedRows, trgmRows, topFallbackPhrases] = await Promise.all([
			tokenConditions.length > 0
				? db
						.select()
						.from(schema.entries)
						.where(and(statusFilter, or(...tokenConditions)))
						.orderBy(desc(sql`${schema.entries.upvotes} - ${schema.entries.downvotes}`))
						.limit(250)
				: Promise.resolve([]),
			trgmConditions.length > 0
				? db
						.select()
						.from(schema.entries)
						.where(and(statusFilter, or(...trgmConditions)))
						.orderBy(desc(sql`${schema.entries.upvotes} - ${schema.entries.downvotes}`))
						.limit(80)
						.catch(() => [] as EntryRow[])
				: Promise.resolve([] as EntryRow[]),
			db
				.select()
				.from(schema.entries)
				.where(and(statusFilter, eq(schema.entries.entryType, 'phrase')))
				.orderBy(desc(sql`${schema.entries.upvotes} - ${schema.entries.downvotes}`))
				.limit(8)
		]);

		const byId = new Map<number, EntryRow>();
		for (const row of [...exactRows, ...matchedRows, ...trgmRows, ...topFallbackPhrases]) {
			byId.set(row.id, row);
		}
		candidatePool = Array.from(byId.values());
	}

	const { exact, matchedGlossary, relatedPhrases } = rankEntriesForQuery(text, candidatePool, {
		direction,
		style,
		tokens,
		maxGlossary: 16,
		maxPhrases: 6
	});
	return { exact, glossaryWords: matchedGlossary, relatedPhrases };
}

export async function listPendingEntries(limit = 100): Promise<EntryRow[]> {
	const db = await getDb();
	if (!db) {
		return memoryEntries.filter((e) => e.status === 'pending' || e.flags > 0).slice(0, limit);
	}
	return db
		.select()
		.from(schema.entries)
		.where(or(eq(schema.entries.status, 'pending'), sql`${schema.entries.flags} > 0`))
		.orderBy(desc(schema.entries.flags), desc(schema.entries.createdAt))
		.limit(limit);
}

let nextId = memoryEntries.length;
export async function createEntry(input: {
	modelVersion?: string;
	trainingApproved?: boolean;
	sense?: string;
	de: string;
	bsModern: string;
	bsTraditional: string;
	variantsModern?: string[];
	variantsTraditional?: string[];
	entryType?: EntryType;
	grammarTags?: string[];
	notes?: string;
	authorName?: string;
	sourceName?: string;
	sourceUrl?: string;
	sourceLicense?: string;
	status?: 'pending' | 'community' | 'verified';
}): Promise<EntryRow> {
	const slug = `bs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
	const initialStatus = input.status ?? (isDirectCommunityReviewEnabled() ? 'community' : 'pending');
	const trimmedDe = input.de.trim();
	const trimmedMod = input.bsModern.trim();
	const trimmedTrad = input.bsTraditional.trim();
	const trimmedSense = input.sense?.trim() ?? '';
	const trimmedNotes = input.notes?.trim() ?? '';
	const entryType: EntryType = input.entryType ?? (trimmedDe.includes(' ') ? 'phrase' : 'word');
	const variantsModern = (input.variantsModern ?? []).map((v) => v.trim()).filter(Boolean);
	const variantsTraditional = (input.variantsTraditional ?? []).map((v) => v.trim()).filter(Boolean);
	const modOnly = Boolean(trimmedMod && !trimmedTrad);
	const tradOnly = Boolean(!trimmedMod && trimmedTrad);
	const normDe = normalizeLookupText(trimmedDe);
	const db = await getDb();

	const canMergeInto = (existing: EntryRow) => {
		if (!modOnly && !tradOnly) return false;
		if (normalizeLookupText(existing.de) !== normDe) return false;
		if (existing.sense && trimmedSense && existing.sense !== trimmedSense) return false;
		const sameVisibilityTier =
			initialStatus === 'pending'
				? existing.status === 'pending'
				: existing.status === 'community' || existing.status === 'verified';
		if (!sameVisibilityTier) return false;
		return tradOnly
			? !existing.bsTraditional.trim() && Boolean(existing.bsModern.trim())
			: !existing.bsModern.trim() && Boolean(existing.bsTraditional.trim());
	};

	const buildMergedPatch = (existing: EntryRow) => {
		const bsModern = existing.bsModern.trim() || trimmedMod;
		const bsTraditional = existing.bsTraditional.trim() || trimmedTrad;
		const nextVariantsModern = existing.bsModern.trim() ? existing.variantsModern : variantsModern;
		const nextVariantsTraditional = existing.bsTraditional.trim()
			? existing.variantsTraditional
			: variantsTraditional;
		const reviews = reviewForms(
			{
				de: existing.de,
				bsModern,
				bsTraditional,
				variantsModern: nextVariantsModern,
				variantsTraditional: nextVariantsTraditional
			},
			initialStatus === 'verified' ? 'editorial' : 'open'
		);
		for (const [k, v] of Object.entries(existing.reviews)) {
			if (k in reviews) reviews[k] = v;
		}
		const allEditorial = Object.values(reviews).length > 0 && Object.values(reviews).every((r) => r === 'editorial');
		const status: 'pending' | 'community' | 'verified' =
			existing.status === 'pending' ? 'pending' : allEditorial ? 'verified' : 'community';
		const notes =
			trimmedNotes && !existing.notes.includes(trimmedNotes)
				? existing.notes
					? `${existing.notes} · ${trimmedNotes}`
					: trimmedNotes
				: existing.notes;
		const grammarTags = [...new Set([...existing.grammarTags, ...(input.grammarTags ?? [])])].slice(0, 16);
		return {
			bsModern,
			bsTraditional,
			variantsModern: nextVariantsModern,
			variantsTraditional: nextVariantsTraditional,
			reviews,
			status,
			trainingApproved: status === 'verified' && existing.trainingApproved && input.trainingApproved === true,
			notes,
			grammarTags,
			sense: existing.sense || trimmedSense,
			modelVersion: existing.modelVersion || input.modelVersion || ''
		};
	};

	if (!db) {
		if (modOnly || tradOnly) {
			const existing = memoryEntries.find(canMergeInto);
			if (existing) {
				Object.assign(existing, buildMergedPatch(existing));
				invalidateDictionaryCache();
				return existing;
			}
		}
		const row: EntryRow = {
			id: ++nextId,
			slug,
			entryType,
			de: trimmedDe,
			bsModern: trimmedMod,
			bsTraditional: trimmedTrad,
			variantsModern,
			variantsTraditional,
			grammarTags: input.grammarTags ?? [],
			notes: trimmedNotes,
			sourceName: input.sourceName?.trim() || 'Bebbisch.ch Community',
			sourceUrl: input.sourceUrl?.trim() || '',
			sourceLicense: input.sourceLicense?.trim() || 'CC BY-SA 4.0',
			upvotes: 0,
			downvotes: 0,
			flags: 0,
			status: initialStatus,
			reviews: reviewForms(
				{ de: trimmedDe, bsModern: trimmedMod, bsTraditional: trimmedTrad, variantsModern, variantsTraditional },
				initialStatus === 'verified' ? 'editorial' : 'open'
			),
			trainingApproved: initialStatus === 'verified' && input.trainingApproved === true,
			modelVersion: input.modelVersion ?? '',
			sense: trimmedSense,
			authorName: input.authorName?.trim() || 'Community',
			createdAt: new Date()
		};
		memoryEntries.unshift(row);
		invalidateDictionaryCache();
		return row;
	}

	if (modOnly || tradOnly) {
		const allowedStatuses = initialStatus === 'pending' ? ['pending'] : ['community', 'verified'];
		const merged = await db.transaction(async (tx) => {
			const candidates = await tx
				.select()
				.from(schema.entries)
				.where(
					and(
						sql`bebbisch_lookup_v1(${schema.entries.de}) = ${normDe}`,
						inArray(schema.entries.status, allowedStatuses)
					)
				)
				.orderBy(asc(schema.entries.id))
				.for('update');
			const target = candidates.find(canMergeInto);
			if (!target) return null;
			const [saved] = await tx
				.update(schema.entries)
				.set(buildMergedPatch(target))
				.where(eq(schema.entries.id, target.id))
				.returning();
			return saved;
		});
		if (merged) {
			invalidateDictionaryCache();
			return merged;
		}
	}

	const [inserted] = await db
		.insert(schema.entries)
		.values({
			slug,
			entryType,
			de: trimmedDe,
			bsModern: trimmedMod,
			bsTraditional: trimmedTrad,
			variantsModern,
			variantsTraditional,
			grammarTags: input.grammarTags ?? [],
			notes: trimmedNotes,
			sourceName: input.sourceName?.trim() || 'Bebbisch.ch Community',
			sourceUrl: input.sourceUrl?.trim() || '',
			sourceLicense: input.sourceLicense?.trim() || 'CC BY-SA 4.0',
			upvotes: 0,
			downvotes: 0,
			flags: 0,
			status: initialStatus,
			reviews: reviewForms(
				{ de: trimmedDe, bsModern: trimmedMod, bsTraditional: trimmedTrad, variantsModern, variantsTraditional },
				initialStatus === 'verified' ? 'editorial' : 'open'
			),
			trainingApproved: initialStatus === 'verified' && input.trainingApproved === true,
			modelVersion: input.modelVersion ?? '',
			sense: trimmedSense,
			authorName: input.authorName?.trim() || 'Community'
		})
		.returning();

	invalidateDictionaryCache();
	return inserted;
}

const memoryVotes = new Map<string, Map<string, number>>();
const memoryFlags = new Map<number, Set<string>>();

export async function voteEntry(
	id: number,
	vote: 'up' | 'down',
	style: 'modern' | 'traditional',
	value: string,
	voter: string
): Promise<EntryRow | null | 'duplicate'> {
	const db = await getDb();
	const valid = (row?: EntryRow) =>
		row && ['community', 'verified'].includes(row.status) && value && forms(row, style).includes(value);
	const key = formKey(style, value);
	const amount = vote === 'up' ? 1 : -1;
	const digest = (row: EntryRow) =>
		createHash('sha256')
			.update(JSON.stringify([row.de, key]))
			.digest('hex');
	const patch = (row: EntryRow, score: number) => {
		const reviews: Reviews = { ...row.reviews };
		if (reviews[key] !== 'editorial') reviews[key] = score >= VERIFIED_UPVOTE_THRESHOLD ? 'community' : 'open';
		return {
			reviews,
			upvotes: row.upvotes + Number(amount > 0),
			downvotes: row.downvotes + Number(amount < 0)
		};
	};
	if (!db) {
		const row = memoryEntries.find((e) => e.id === id);
		if (!row || !valid(row)) return null;
		const bucket = id + ':' + digest(row);
		const votes = memoryVotes.get(bucket) ?? new Map<string, number>();
		if (votes.has(voter)) return 'duplicate';
		votes.set(voter, amount);
		memoryVotes.set(bucket, votes);
		const updated = Object.assign(
			row,
			patch(
				row,
				[...votes.values()].reduce((a, b) => a + b, 0)
			)
		);
		invalidateDictionaryCache();
		return updated;
	}
	const updated = await db.transaction(async (tx) => {
		const [row] = await tx.select().from(schema.entries).where(eq(schema.entries.id, id)).for('update');
		if (!valid(row)) return null;
		const form = digest(row);
		const added = await tx
			.insert(schema.formVotes)
			.values({ entryId: id, voter, form, vote: amount })
			.onConflictDoNothing()
			.returning();
		if (!added.length) return 'duplicate' as const;
		const [sum] = await tx
			.select({ score: sql<number>`sum(vote)` })
			.from(schema.formVotes)
			.where(and(eq(schema.formVotes.entryId, id), eq(schema.formVotes.form, form)));
		const [saved] = await tx
			.update(schema.entries)
			.set(patch(row, Number(sum.score)))
			.where(eq(schema.entries.id, id))
			.returning();
		return saved;
	});
	if (updated && updated !== 'duplicate') invalidateDictionaryCache();
	return updated;
}

/**
 * Deduplicated community privacy/spam flag:
 * - Always surfaces the entry in `/admin` (`flags > 0`).
 * - Immediately hides unreviewed user submissions (`!SEED_SLUGS.has(slug)`) on 1st flag,
 *   while protecting curated/seeded dictionary items against single-actor takedowns (requires >= 3 distinct flags).
 */
export async function flagEntry(id: number, reporter = 'anonymous'): Promise<EntryRow | null> {
	const db = await getDb();

	const nextStatus = (row: EntryRow, nextFlags: number) => {
		if (row.status === 'verified') return 'verified';
		const threshold = SEED_SLUGS.has(row.slug) ? CURATED_FLAG_HIDE_THRESHOLD : 1;
		return nextFlags >= threshold ? 'pending' : row.status;
	};

	if (!db) {
		const found = memoryEntries.find((e) => e.id === id);
		if (!found) return null;
		const reporters = memoryFlags.get(id) ?? new Set<string>();
		if (reporters.has(reporter)) return found;
		reporters.add(reporter);
		memoryFlags.set(id, reporters);
		found.flags += 1;
		found.status = nextStatus(found, found.flags);
		invalidateDictionaryCache();
		return found;
	}

	const updated = await db.transaction(async (tx) => {
		const [row] = await tx.select().from(schema.entries).where(eq(schema.entries.id, id)).for('update');
		if (!row) return null;
		const added = await tx
			.insert(schema.entryFlags)
			.values({ entryId: id, reporter })
			.onConflictDoNothing()
			.returning();
		if (!added.length) return row;
		const nextFlags = row.flags + 1;
		const [saved] = await tx
			.update(schema.entries)
			.set({
				flags: nextFlags,
				status: nextStatus(row, nextFlags)
			})
			.where(eq(schema.entries.id, id))
			.returning();
		return saved;
	});

	if (updated) invalidateDictionaryCache();
	return updated ?? null;
}

export async function updateEntryModeration(
	id: number,
	patch: {
		de: string;
		bsModern: string;
		bsTraditional: string;
		notes: string;
		status: 'verified' | 'community';
		clearFlags?: boolean;
		reviewedStyles?: string[];
		trainingApproved?: boolean;
		sense?: string;
		entryType?: EntryType;
		variantsModern?: string[];
		variantsTraditional?: string[];
	}
): Promise<EntryRow | null> {
	const db = await getDb();
	const {
		clearFlags,
		reviewedStyles,
		variantsModern: rawVariantsModern,
		variantsTraditional: rawVariantsTraditional,
		entryType: rawEntryType,
		...fields
	} = patch;
	const normalizeVariantList = (primaryForm: string, list: string[]) => {
		const seen = new Set<string>(primaryForm ? [primaryForm.trim().toLowerCase()] : []);
		const out: string[] = [];
		for (const item of cleanVariants(list)) {
			const lower = item.toLowerCase();
			if (seen.has(lower)) continue;
			seen.add(lower);
			out.push(item);
		}
		return out;
	};
	const changes = (row: EntryRow) => {
		const cleanedDe = cleanLabel(fields.de);
		const nextVariantsModern =
			rawVariantsModern !== undefined
				? normalizeVariantList(fields.bsModern, rawVariantsModern)
				: row.variantsModern;
		const nextVariantsTraditional =
			rawVariantsTraditional !== undefined
				? normalizeVariantList(fields.bsTraditional, rawVariantsTraditional)
				: row.variantsTraditional;
		const nextEntryType: EntryType =
			rawEntryType === 'word' || rawEntryType === 'phrase' || rawEntryType === 'idiom'
				? rawEntryType
				: row.entryType === 'word' || row.entryType === 'phrase' || row.entryType === 'idiom'
					? row.entryType
					: cleanedDe.includes(' ')
						? 'phrase'
						: 'word';

		const candidate = {
			...row,
			...fields,
			de: cleanedDe,
			entryType: nextEntryType,
			variantsModern: nextVariantsModern,
			variantsTraditional: nextVariantsTraditional
		};
		const reviews = reviewForms(candidate, 'open');
		for (const k of Object.keys(reviews)) {
			if (patch.status === 'verified' && (!reviewedStyles || reviewedStyles.includes(k.split(':')[0])))
				reviews[k] = 'editorial';
			else if (row.de === cleanedDe && row.reviews[k] === 'community') reviews[k] = 'community';
		}
		const verified =
			Object.values(reviews).length > 0 && Object.values(reviews).every((v) => v === 'editorial');
		return {
			...fields,
			de: cleanedDe,
			entryType: nextEntryType,
			variantsModern: nextVariantsModern,
			variantsTraditional: nextVariantsTraditional,
			status: verified ? 'verified' : 'community',
			flags: clearFlags ? 0 : row.flags,
			trainingApproved: verified && !!patch.trainingApproved,
			reviews
		};
	};
	if (!db) {
		const row = memoryEntries.find((e) => e.id === id);
		if (!row) return null;
		if (clearFlags) memoryFlags.delete(id);
		const updated = Object.assign(row, changes(row));
		invalidateDictionaryCache();
		return updated;
	}
	const updated = await db.transaction(async (tx) => {
		const [row] = await tx.select().from(schema.entries).where(eq(schema.entries.id, id)).for('update');
		if (!row) return null;
		if (clearFlags) {
			await tx.delete(schema.entryFlags).where(eq(schema.entryFlags.entryId, id));
		}
		const [saved] = await tx
			.update(schema.entries)
			.set(changes(row))
			.where(eq(schema.entries.id, id))
			.returning();
		return saved;
	});
	if (updated) invalidateDictionaryCache();
	return updated;
}

export async function deleteEntry(id: number): Promise<boolean> {
	const db = await getDb();
	if (!db) {
		const idx = memoryEntries.findIndex((e) => e.id === id);
		if (idx === -1) return false;
		memoryEntries.splice(idx, 1);
		memoryFlags.delete(id);
		invalidateDictionaryCache();
		return true;
	}
	const deleted = await db
		.delete(schema.entries)
		.where(eq(schema.entries.id, id))
		.returning({ id: schema.entries.id });
	if (deleted.length > 0) invalidateDictionaryCache();
	return deleted.length > 0;
}

export async function publicEntry(id: number) {
	const db = await getDb();
	if (!db) return memoryEntries.find((e) => e.id === id && ['verified', 'community'].includes(e.status));
	const [row] = await db
		.select()
		.from(schema.entries)
		.where(and(eq(schema.entries.id, id), inArray(schema.entries.status, ['verified', 'community'])));
	return row;
}

export async function getEntriesByIds(ids: number[]): Promise<Map<number, EntryRow>> {
	const uniqueIds = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
	const map = new Map<number, EntryRow>();
	if (!uniqueIds.length) return map;
	const db = await getDb();
	if (!db) {
		for (const e of memoryEntries) {
			if (uniqueIds.includes(e.id)) map.set(e.id, e);
		}
		return map;
	}
	const rows = await db.select().from(schema.entries).where(inArray(schema.entries.id, uniqueIds));
	for (const r of rows) map.set(r.id, r);
	return map;
}

/**
 * Searches ALL entries (verified, community, and pending) for direct moderator editing,
 * including exact `#id` lookup or filtering entries with suspicious form/label artifacts (e.g. `a) ...`).
 */
export async function searchEntriesForModeration(options: {
	query?: string;
	editId?: number;
	onlySuspicious?: boolean;
	limit?: number;
}): Promise<{ entries: EntryRow[]; suspiciousCount: number }> {
	const db = await getDb();
	const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
	const rawQuery = options.query?.trim() ?? '';
	const idFromQuery = /^#?\d+$/.test(rawQuery) ? Number(rawQuery.replace('#', '')) : null;
	const targetId = options.editId && options.editId > 0 ? options.editId : idFromQuery;

	if (!db) {
		const suspicious = memoryEntries.filter(hasSuspiciousFormArtifacts);
		if (options.onlySuspicious) {
			return { entries: suspicious.slice(0, limit), suspiciousCount: suspicious.length };
		}
		if (targetId && !rawQuery.includes(' ')) {
			const exactById = memoryEntries.filter((e) => e.id === targetId);
			if (exactById.length > 0 && (!rawQuery || idFromQuery !== null)) {
				return { entries: exactById, suspiciousCount: suspicious.length };
			}
		}
		if (!rawQuery) {
			return { entries: [], suspiciousCount: suspicious.length };
		}
		const q = rawQuery.toLowerCase();
		const matches = memoryEntries
			.filter(
				(e) =>
					e.id === targetId ||
					e.slug.toLowerCase().includes(q) ||
					e.de.toLowerCase().includes(q) ||
					e.bsModern.toLowerCase().includes(q) ||
					e.bsTraditional.toLowerCase().includes(q) ||
					e.variantsModern.some((v) => v.toLowerCase().includes(q)) ||
					e.variantsTraditional.some((v) => v.toLowerCase().includes(q)) ||
					e.notes.toLowerCase().includes(q)
			)
			.sort((a, b) => searchOrder(a, rawQuery) - searchOrder(b, rawQuery) || a.id - b.id)
			.slice(0, limit);
		return { entries: matches, suspiciousCount: suspicious.length };
	}

	// Count suspicious entries in PostgreSQL via fast regex check + JS filter
	const artifactCandidates = await db
		.select()
		.from(schema.entries)
		.where(
			sql`(
				de ~* '(^\\s*(\\([a-z0-9]+\\)|[IVX]+\\.|[a-z]\\)|[0-9]+[.)])\\s+|\\.\\.\\.|…|[↓↑\\[\\]{}])'
				OR bs_modern ~* '(^\\s*(\\([a-z0-9]+\\)|[IVX]+\\.|[a-z]\\)|[0-9]+[.)])\\s+|\\.\\.\\.|…|[↓↑\\[\\]{}]|vereinzelte Worttypen)'
				OR bs_traditional ~* '(^\\s*(\\([a-z0-9]+\\)|[IVX]+\\.|[a-z]\\)|[0-9]+[.)])\\s+|\\.\\.\\.|…|[↓↑\\[\\]{}]|vereinzelte Worttypen)'
				OR variants_modern::text ~* '(vereinzelte Worttypen|(Plural|Singular|Beispiel|Anmerkung|auch)\\s*:|\\.\\.\\.|…|[↓↑])'
				OR variants_traditional::text ~* '(vereinzelte Worttypen|(Plural|Singular|Beispiel|Anmerkung|auch)\\s*:|\\.\\.\\.|…|[↓↑])'
			)`
		)
		.orderBy(asc(schema.entries.id))
		.limit(200);
	const suspicious = artifactCandidates.filter(hasSuspiciousFormArtifacts);

	if (options.onlySuspicious) {
		return { entries: suspicious.slice(0, limit), suspiciousCount: suspicious.length };
	}

	if (targetId && (!rawQuery || idFromQuery !== null)) {
		const rows = await db.select().from(schema.entries).where(eq(schema.entries.id, targetId));
		return { entries: rows, suspiciousCount: suspicious.length };
	}

	if (!rawQuery) {
		return { entries: [], suspiciousCount: suspicious.length };
	}

	const escaped = escapeLikePattern(rawQuery);
	const pattern = `%${escaped}%`;
	const prefix = `${escaped}%`;
	const conds = [
		ilike(schema.entries.slug, pattern),
		ilike(schema.entries.de, pattern),
		ilike(schema.entries.bsModern, pattern),
		ilike(schema.entries.bsTraditional, pattern),
		sql`${schema.entries.variantsModern}::text ILIKE ${pattern}`,
		sql`${schema.entries.variantsTraditional}::text ILIKE ${pattern}`,
		ilike(schema.entries.notes, pattern)
	];
	if (targetId) conds.push(eq(schema.entries.id, targetId));

	const rows = await db
		.select()
		.from(schema.entries)
		.where(or(...conds))
		.orderBy(
			sql`CASE
				WHEN lower(de) = lower(${rawQuery}) OR lower(bs_modern) = lower(${rawQuery}) OR lower(bs_traditional) = lower(${rawQuery}) OR slug = ${rawQuery} THEN 0
				WHEN de ILIKE ${prefix} OR bs_modern ILIKE ${prefix} OR bs_traditional ILIKE ${prefix} THEN 1
				ELSE 2 END`,
			asc(schema.entries.id)
		)
		.limit(limit);

	return { entries: rows, suspiciousCount: suspicious.length };
}

let nextSuggestionId = 0;
export async function createSuggestion(input: {
	entryId?: number | null;
	sourceText: string;
	direction: 'de-to-bs' | 'bs-to-de';
	dialectStyle: 'modern' | 'traditional';
	proposedTranslation: string;
	notes?: string;
	authorName?: string;
}): Promise<SuggestionRow> {
	const db = await getDb();

	if (!db) {
		const row: SuggestionRow = {
			id: ++nextSuggestionId,
			entryId: input.entryId ?? null,
			sourceText: input.sourceText.trim(),
			direction: input.direction,
			dialectStyle: input.dialectStyle,
			proposedTranslation: input.proposedTranslation.trim(),
			notes: input.notes?.trim() ?? '',
			authorName: input.authorName?.trim() || 'Anonym',
			upvotes: 0,
			flags: 0,
			status: 'pending',
			createdAt: new Date()
		};
		memorySuggestions.unshift(row);
		return row;
	}

	const [inserted] = await db
		.insert(schema.suggestions)
		.values({
			entryId: input.entryId ?? null,
			sourceText: input.sourceText.trim(),
			direction: input.direction,
			dialectStyle: input.dialectStyle,
			proposedTranslation: input.proposedTranslation.trim(),
			notes: input.notes?.trim() ?? '',
			authorName: input.authorName?.trim() || 'Anonym',
			upvotes: 0,
			flags: 0,
			status: 'pending'
		})
		.returning();

	return inserted;
}

export async function listPendingSuggestions(limit = 100): Promise<SuggestionRow[]> {
	const db = await getDb();
	if (!db) return memorySuggestions.filter((s) => s.status === 'pending').slice(0, limit);
	return db
		.select()
		.from(schema.suggestions)
		.where(eq(schema.suggestions.status, 'pending'))
		.orderBy(desc(schema.suggestions.createdAt))
		.limit(limit);
}

export async function approveSuggestionToEntry(
	id: number,
	override: {
		de: string;
		bsModern: string;
		bsTraditional: string;
		notes?: string;
		targetStatus?: 'community' | 'verified';
		trainingApproved?: boolean;
		sense?: string;
	}
): Promise<EntryRow | null> {
	const db = await getDb();
	const { targetStatus = 'community', trainingApproved = false, ...fields } = override;
	function changes(s: SuggestionRow, entry?: EntryRow) {
		const variant = s.notes.startsWith('[Variante]');
		if (variant && (!entry || entry.de !== fields.de)) return null;
		const next = {
			de: fields.de,
			bsModern: (variant ? entry?.bsModern : '') || fields.bsModern || entry?.bsModern || '',
			bsTraditional:
				(variant ? entry?.bsTraditional : '') || fields.bsTraditional || entry?.bsTraditional || '',
			variantsModern: [...(entry?.variantsModern ?? [])],
			variantsTraditional: [...(entry?.variantsTraditional ?? [])]
		};
		if (variant)
			for (const style of ['modern', 'traditional'] as const) {
				const v = style === 'modern' ? fields.bsModern : fields.bsTraditional;
				if (v && !forms(next, style).includes(v))
					(style === 'modern' ? next.variantsModern : next.variantsTraditional).push(v);
			}
		const reviews = reviewForms(next, 'open');
		if (entry?.de === fields.de) for (const k of Object.keys(reviews)) reviews[k] = entry.reviews[k] ?? 'open';
		for (const [style, value] of [
			['modern', fields.bsModern],
			['traditional', fields.bsTraditional]
		] as const) {
			if (value && reviews[formKey(style, value)] !== 'editorial')
				reviews[formKey(style, value)] = targetStatus === 'verified' ? 'editorial' : 'open';
		}
		const allReviewed = Object.values(reviews).every((r) => r === 'editorial');
		return {
			...next,
			reviews,
			notes: fields.notes?.replace(/^\[Variante\]\s*/, '') || entry?.notes || '',
			sense: fields.sense || entry?.sense || '',
			status: allReviewed ? ('verified' as const) : ('community' as const),
			trainingApproved: trainingApproved && allReviewed
		};
	}
	if (!db) {
		const s = memorySuggestions.find((x) => x.id === id && x.status === 'pending');
		if (!s) return null;
		const entry = memoryEntries.find((x) => x.id === s.entryId);
		const patch = changes(s, entry);
		if (!patch) return null;
		s.status = 'approved';
		const row = entry ? Object.assign(entry, patch) : await createEntry({ ...patch, authorName: s.authorName });
		s.entryId = row.id;
		invalidateDictionaryCache();
		return row;
	}
	const updated = await db.transaction(async (tx) => {
		const [s] = await tx
			.select()
			.from(schema.suggestions)
			.where(and(eq(schema.suggestions.id, id), eq(schema.suggestions.status, 'pending')))
			.for('update');
		if (!s) return null;
		const [entry] = s.entryId
			? await tx.select().from(schema.entries).where(eq(schema.entries.id, s.entryId)).for('update')
			: [];
		const patch = changes(s, entry);
		if (!patch) return null;
		const [row] = entry
			? await tx.update(schema.entries).set(patch).where(eq(schema.entries.id, entry.id)).returning()
			: await tx
					.insert(schema.entries)
					.values({
						...patch,
						authorName: s.authorName,
						slug: 'suggestion-' + s.id,
						entryType: fields.de.includes(' ') ? 'phrase' : 'word'
					})
					.returning();
		await tx
			.update(schema.suggestions)
			.set({ status: 'approved', entryId: row.id })
			.where(eq(schema.suggestions.id, s.id));
		return row;
	});
	if (updated) invalidateDictionaryCache();
	return updated;
}

export async function deleteSuggestion(id: number): Promise<boolean> {
	const db = await getDb();
	if (!db) {
		const idx = memorySuggestions.findIndex((s) => s.id === id);
		if (idx === -1) return false;
		memorySuggestions.splice(idx, 1);
		return true;
	}
	const deleted = await db
		.delete(schema.suggestions)
		.where(eq(schema.suggestions.id, id))
		.returning({ id: schema.suggestions.id });
	return deleted.length > 0;
}

export interface RawTrainingCorpusStats {
	approvedWords: number;
	approvedPhrases: number;
	approvedAiCorrections: number;
	releasedSentences: number;
	inReviewSentences: number;
	pendingModerationTotal: number;
	lastTrainedAt: string | null;
	lastTrainedLabel: string | null;
	baselinePoints: number;
}

let memoryTrainingCheckpoint: { trainedAt: string; label: string; baselinePoints: number } | null = null;

export async function getRawTrainingCorpusStats(): Promise<RawTrainingCorpusStats> {
	const db = await getDb();
	if (!db) {
		const approved = memoryEntries.filter((e) => e.status === 'verified' && e.trainingApproved);
		const approvedAiCorrections = approved.filter((e) => e.grammarTags.includes('ki-korrektur')).length;
		const nonCorrections = approved.filter((e) => !e.grammarTags.includes('ki-korrektur'));
		const approvedPhrases = nonCorrections.filter((e) => e.entryType === 'phrase' || e.entryType === 'idiom').length;
		const approvedWords = nonCorrections.filter((e) => e.entryType === 'word').length;
		const pendingModerationTotal =
			memoryEntries.filter((e) => e.status === 'pending' || e.flags > 0).length +
			memorySuggestions.filter((s) => s.status === 'pending').length;
		return {
			approvedWords,
			approvedPhrases,
			approvedAiCorrections,
			releasedSentences: 0,
			inReviewSentences: 0,
			pendingModerationTotal,
			lastTrainedAt: memoryTrainingCheckpoint?.trainedAt ?? null,
			lastTrainedLabel: memoryTrainingCheckpoint?.label ?? null,
			baselinePoints: memoryTrainingCheckpoint?.baselinePoints ?? 0
		};
	}

	const [entryStats, sentenceStats, pendingEnt, pendingSug, metaRows] = await Promise.all([
		db
			.select({
				entryType: schema.entries.entryType,
				isAiCorrection: sql<boolean>`(${schema.entries.grammarTags} @> '["ki-korrektur"]'::jsonb)`,
				count: sql<number>`count(*)::int`
			})
			.from(schema.entries)
			.where(and(eq(schema.entries.status, 'verified'), eq(schema.entries.trainingApproved, true)))
			.groupBy(schema.entries.entryType, sql`(${schema.entries.grammarTags} @> '["ki-korrektur"]'::jsonb)`),
		db
			.select({
				released: sql<number>`count(*) filter (where released_at is not null)::int`,
				inReview: sql<number>`count(*) filter (where released_at is null)::int`
			})
			.from(schema.sentencePairs),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(schema.entries)
			.where(or(eq(schema.entries.status, 'pending'), sql`${schema.entries.flags} > 0`)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(schema.suggestions)
			.where(eq(schema.suggestions.status, 'pending')),
		db
			.select()
			.from(schema.appMeta)
			.where(inArray(schema.appMeta.key, ['model_trained_at', 'model_trained_label', 'model_trained_points']))
	]);

	let approvedWords = 0;
	let approvedPhrases = 0;
	let approvedAiCorrections = 0;
	for (const r of entryStats) {
		if (r.isAiCorrection) {
			approvedAiCorrections += r.count;
		} else if (r.entryType === 'word') {
			approvedWords += r.count;
		} else {
			approvedPhrases += r.count;
		}
	}

	const metaMap = new Map(metaRows.map((m) => [m.key, m.value]));
	const parsedBaseline = Number(metaMap.get('model_trained_points') ?? 0);

	return {
		approvedWords,
		approvedPhrases,
		approvedAiCorrections,
		releasedSentences: sentenceStats[0]?.released ?? 0,
		inReviewSentences: sentenceStats[0]?.inReview ?? 0,
		pendingModerationTotal: (pendingEnt[0]?.count ?? 0) + (pendingSug[0]?.count ?? 0),
		lastTrainedAt: metaMap.get('model_trained_at') ?? null,
		lastTrainedLabel: metaMap.get('model_trained_label') ?? null,
		baselinePoints: Number.isFinite(parsedBaseline) && parsedBaseline >= 0 ? parsedBaseline : 0
	};
}

export async function recordModelTrainingCheckpoint(
	currentTotalPoints: number,
	modelLabel = ''
): Promise<void> {
	const trainedAt = new Date().toISOString();
	const cleanLabelStr = modelLabel.trim().slice(0, 80);
	const safePoints = Math.max(0, Math.round(currentTotalPoints * 10) / 10);
	const db = await getDb();

	if (!db) {
		memoryTrainingCheckpoint = {
			trainedAt,
			label: cleanLabelStr,
			baselinePoints: safePoints
		};
		return;
	}

	for (const [key, value] of [
		['model_trained_at', trainedAt],
		['model_trained_label', cleanLabelStr],
		['model_trained_points', String(safePoints)]
	] as const) {
		await db
			.insert(schema.appMeta)
			.values({ key, value })
			.onConflictDoUpdate({
				target: schema.appMeta.key,
				set: { value }
			});
	}
}

// Aggregate coverage stages for the public training deck (never expose pending text).
export async function deckCoverage() {
	const db = await getDb();
	const e = schema.entries;
	const rows = db
		? await db
				.select({
					de: e.de,
					status: e.status,
					bsModern: e.bsModern,
					bsTraditional: e.bsTraditional,
					reviews: e.reviews
				})
				.from(e)
		: memoryEntries;
	const coverage = new Map<
		string,
		{ modern: number; traditional: number; publicModern?: string; publicTraditional?: string }
	>();
	for (const row of rows) {
		const key = normalizeLookupText(row.de);
		const item = coverage.get(key) ?? { modern: 0, traditional: 0 };
		for (const style of ['modern', 'traditional'] as const) {
			const v = (style === 'modern' ? row.bsModern : row.bsTraditional).trim();
			if (!v) continue;
			const review = row.reviews[formKey(style, v)];
			const stage = row.status === 'pending' ? 1 : !review || review === 'open' ? 2 : 3;
			if (stage >= item[style]) {
				item[style] = stage;
				if (row.status !== 'pending') {
					if (style === 'modern') item.publicModern = v;
					else item.publicTraditional = v;
				}
			}
		}
		coverage.set(key, item);
	}
	return coverage;
}

/**
 * Lists unverified community entries (fewest upvotes first) for the /trainieren «Prüfen» tab.
 */
export async function listReviewQueueEntries(limit = 60): Promise<EntryRow[]> {
	const db = await getDb();
	if (!db) {
		return [...memoryEntries]
			.filter((e) => e.status === 'community' && Object.values(e.reviews).includes('open'))
			.sort((a, b) => a.upvotes - b.upvotes || b.id - a.id)
			.slice(0, limit);
	}
	return db
		.select()
		.from(schema.entries)
		.where(
			and(
				eq(schema.entries.status, 'community'),
				sql`EXISTS (SELECT FROM jsonb_each_text(reviews) WHERE value = 'open')`
			)
		)
		.orderBy(asc(schema.entries.upvotes), desc(schema.entries.createdAt))
		.limit(limit);
}
