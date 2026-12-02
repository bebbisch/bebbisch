import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import * as schema from './schema';
import type { EntryRow, SuggestionRow } from './schema';
import starterPhrases from '../../../../data/examples/starter-phrases.json';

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
let initialized = false;

const memoryEntries: EntryRow[] = starterPhrases.map((p, idx) => ({
	id: idx + 1,
	slug: p.id,
	de: p.de,
	bsModern: p.bs_modern,
	bsTraditional: p.bs_traditional,
	variantsModern: p.variants?.bs_modern ?? [],
	variantsTraditional: p.variants?.bs_traditional ?? [],
	grammarTags: p.grammar_tags ?? [],
	notes: p.notes ?? '',
	upvotes: 3 + (starterPhrases.length - idx),
	downvotes: 0,
	flags: 0,
	status: 'verified',
	authorName: 'Bebbisch.ch Starter',
	createdAt: new Date()
}));

const memorySuggestions: SuggestionRow[] = [];

export function isPostgresConfigured(): boolean {
	return resolveDatabaseUrl() !== null;
}

export async function getDb(): Promise<NodePgDatabase<typeof schema> | null> {
	const url = resolveDatabaseUrl();
	if (!url) return null;

	if (!pool) {
		pool = new Pool({ connectionString: url, max: 10 });
		dbInstance = drizzle(pool, { schema });
	}

	if (!initialized && pool && dbInstance) {
		await ensureSchemaAndSeed(pool, dbInstance);
		initialized = true;
	}

	return dbInstance;
}

export async function pingDatabase(): Promise<'postgresql' | 'memory' | 'error'> {
	const url = resolveDatabaseUrl();
	if (!url) return 'memory';
	try {
		await getDb();
		if (pool) {
			await pool.query('SELECT 1');
			return 'postgresql';
		}
		return 'error';
	} catch {
		return 'error';
	}
}

async function ensureSchemaAndSeed(
	pgPool: Pool,
	db: NodePgDatabase<typeof schema>
): Promise<void> {
	await pgPool.query(`
		CREATE TABLE IF NOT EXISTS entries (
			id SERIAL PRIMARY KEY,
			slug TEXT NOT NULL UNIQUE,
			de TEXT NOT NULL,
			bs_modern TEXT NOT NULL,
			bs_traditional TEXT NOT NULL,
			variants_modern JSONB NOT NULL DEFAULT '[]'::jsonb,
			variants_traditional JSONB NOT NULL DEFAULT '[]'::jsonb,
			grammar_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
			notes TEXT NOT NULL DEFAULT '',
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

		-- Idempotent upgrades for existing v0.1.x installations
		ALTER TABLE entries ADD COLUMN IF NOT EXISTS flags INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS flags INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
	`);

	const existing = await db.select({ count: sql<number>`count(*)::int` }).from(schema.entries);
	if ((existing[0]?.count ?? 0) === 0) {
		for (const p of starterPhrases) {
			await db
				.insert(schema.entries)
				.values({
					slug: p.id,
					de: p.de,
					bsModern: p.bs_modern,
					bsTraditional: p.bs_traditional,
					variantsModern: p.variants?.bs_modern ?? [],
					variantsTraditional: p.variants?.bs_traditional ?? [],
					grammarTags: p.grammar_tags ?? [],
					notes: p.notes ?? '',
					upvotes: 5,
					downvotes: 0,
					flags: 0,
					status: 'verified',
					authorName: 'Bebbisch.ch Starter'
				})
				.onConflictDoNothing();
		}
	}
}

/**
 * Lists only publicly approved entries ('community' or 'verified').
 */
export async function listEntries(query?: string, limit = 50): Promise<EntryRow[]> {
	const db = await getDb();
	const trimmed = query?.trim();
	const publicStatuses = ['community', 'verified'];

	if (!db) {
		const pub = memoryEntries.filter((e) => publicStatuses.includes(e.status));
		if (!trimmed) {
			return [...pub]
				.sort((a, b) => b.upvotes - b.downvotes - (a.upvotes - a.downvotes))
				.slice(0, limit);
		}
		const q = trimmed.toLowerCase();
		return pub
			.filter(
				(e) =>
					e.de.toLowerCase().includes(q) ||
					e.bsModern.toLowerCase().includes(q) ||
					e.bsTraditional.toLowerCase().includes(q) ||
					e.notes.toLowerCase().includes(q)
			)
			.slice(0, limit);
	}

	const statusFilter = inArray(schema.entries.status, publicStatuses);

	if (trimmed) {
		const pattern = `%${trimmed}%`;
		return db
			.select()
			.from(schema.entries)
			.where(
				and(
					statusFilter,
					or(
						ilike(schema.entries.de, pattern),
						ilike(schema.entries.bsModern, pattern),
						ilike(schema.entries.bsTraditional, pattern),
						ilike(schema.entries.notes, pattern)
					)
				)
			)
			.orderBy(
				desc(sql`${schema.entries.upvotes} - ${schema.entries.downvotes}`),
				desc(schema.entries.createdAt)
			)
			.limit(limit);
	}

	return db
		.select()
		.from(schema.entries)
		.where(statusFilter)
		.orderBy(
			desc(sql`${schema.entries.upvotes} - ${schema.entries.downvotes}`),
			desc(schema.entries.createdAt)
		)
		.limit(limit);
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

export async function createEntry(input: {
	de: string;
	bsModern: string;
	bsTraditional: string;
	grammarTags?: string[];
	notes?: string;
	authorName?: string;
	status?: 'pending' | 'community' | 'verified';
}): Promise<EntryRow> {
	const slug = `bs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
	const initialStatus =
		input.status ?? (isDirectCommunityReviewEnabled() ? 'community' : 'pending');
	const db = await getDb();

	if (!db) {
		const row: EntryRow = {
			id: memoryEntries.length + 1,
			slug,
			de: input.de.trim(),
			bsModern: input.bsModern.trim(),
			bsTraditional: input.bsTraditional.trim(),
			variantsModern: [],
			variantsTraditional: [],
			grammarTags: input.grammarTags ?? [],
			notes: input.notes?.trim() ?? '',
			upvotes: 1,
			downvotes: 0,
			flags: 0,
			status: initialStatus,
			authorName: input.authorName?.trim() || 'Community',
			createdAt: new Date()
		};
		memoryEntries.unshift(row);
		return row;
	}

	const [inserted] = await db
		.insert(schema.entries)
		.values({
			slug,
			de: input.de.trim(),
			bsModern: input.bsModern.trim(),
			bsTraditional: input.bsTraditional.trim(),
			grammarTags: input.grammarTags ?? [],
			notes: input.notes?.trim() ?? '',
			upvotes: 1,
			downvotes: 0,
			flags: 0,
			status: initialStatus,
			authorName: input.authorName?.trim() || 'Community'
		})
		.returning();

	return inserted;
}

export async function voteEntry(id: number, vote: 'up' | 'down'): Promise<EntryRow | null> {
	const db = await getDb();

	if (!db) {
		const found = memoryEntries.find((e) => e.id === id);
		if (!found) return null;
		if (vote === 'up') {
			found.upvotes += 1;
			if (found.status === 'community' && found.upvotes - found.downvotes >= VERIFIED_UPVOTE_THRESHOLD) {
				found.status = 'verified';
			}
		} else {
			found.downvotes += 1;
		}
		return found;
	}

	const [updated] = await db
		.update(schema.entries)
		.set(
			vote === 'up'
				? {
						upvotes: sql`${schema.entries.upvotes} + 1`,
						status: sql`CASE WHEN ${schema.entries.status} = 'community' AND (${schema.entries.upvotes} + 1 - ${schema.entries.downvotes}) >= ${VERIFIED_UPVOTE_THRESHOLD} THEN 'verified' ELSE ${schema.entries.status} END`
					}
				: { downvotes: sql`${schema.entries.downvotes} + 1` }
		)
		.where(eq(schema.entries.id, id))
		.returning();

	return updated ?? null;
}

/**
 * Community privacy/spam flag: immediately moves a community entry back to moderation queue!
 */
export async function flagEntry(id: number): Promise<EntryRow | null> {
	const db = await getDb();

	if (!db) {
		const found = memoryEntries.find((e) => e.id === id);
		if (!found) return null;
		found.flags += 1;
		if (found.status !== 'verified') {
			found.status = 'pending';
		}
		return found;
	}

	const [updated] = await db
		.update(schema.entries)
		.set({
			flags: sql`${schema.entries.flags} + 1`,
			status: sql`CASE WHEN ${schema.entries.status} = 'verified' THEN 'verified' ELSE 'pending' END`
		})
		.where(eq(schema.entries.id, id))
		.returning();

	return updated ?? null;
}

export async function updateEntryModeration(
	id: number,
	patch: {
		de?: string;
		bsModern?: string;
		bsTraditional?: string;
		notes?: string;
		status?: 'pending' | 'community' | 'verified';
		clearFlags?: boolean;
	}
): Promise<EntryRow | null> {
	const db = await getDb();

	if (!db) {
		const found = memoryEntries.find((e) => e.id === id);
		if (!found) return null;
		if (patch.de !== undefined) found.de = patch.de.trim();
		if (patch.bsModern !== undefined) found.bsModern = patch.bsModern.trim();
		if (patch.bsTraditional !== undefined) found.bsTraditional = patch.bsTraditional.trim();
		if (patch.notes !== undefined) found.notes = patch.notes.trim();
		if (patch.status !== undefined) found.status = patch.status;
		if (patch.clearFlags) found.flags = 0;
		return found;
	}

	const updates: Record<string, unknown> = {};
	if (patch.de !== undefined) updates.de = patch.de.trim();
	if (patch.bsModern !== undefined) updates.bsModern = patch.bsModern.trim();
	if (patch.bsTraditional !== undefined) updates.bsTraditional = patch.bsTraditional.trim();
	if (patch.notes !== undefined) updates.notes = patch.notes.trim();
	if (patch.status !== undefined) updates.status = patch.status;
	if (patch.clearFlags) updates.flags = 0;

	const [updated] = await db
		.update(schema.entries)
		.set(updates)
		.where(eq(schema.entries.id, id))
		.returning();

	return updated ?? null;
}

export async function deleteEntry(id: number): Promise<boolean> {
	const db = await getDb();
	if (!db) {
		const idx = memoryEntries.findIndex((e) => e.id === id);
		if (idx === -1) return false;
		memoryEntries.splice(idx, 1);
		return true;
	}
	const deleted = await db
		.delete(schema.entries)
		.where(eq(schema.entries.id, id))
		.returning({ id: schema.entries.id });
	return deleted.length > 0;
}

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
			id: memorySuggestions.length + 1,
			entryId: input.entryId ?? null,
			sourceText: input.sourceText.trim(),
			direction: input.direction,
			dialectStyle: input.dialectStyle,
			proposedTranslation: input.proposedTranslation.trim(),
			notes: input.notes?.trim() ?? '',
			authorName: input.authorName?.trim() || 'Anonym',
			upvotes: 1,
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
			upvotes: 1,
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
	suggestionId: number,
	override: {
		de: string;
		bsModern: string;
		bsTraditional: string;
		notes?: string;
		targetStatus?: 'community' | 'verified';
	}
): Promise<EntryRow | null> {
	const db = await getDb();

	const created = await createEntry({
		de: override.de,
		bsModern: override.bsModern,
		bsTraditional: override.bsTraditional,
		notes: override.notes,
		status: override.targetStatus ?? 'community',
		authorName: 'Community-Vorschlag'
	});

	if (!db) {
		const found = memorySuggestions.find((s) => s.id === suggestionId);
		if (found) found.status = 'approved';
		return created;
	}

	await db
		.update(schema.suggestions)
		.set({ status: 'approved', entryId: created.id })
		.where(eq(schema.suggestions.id, suggestionId));

	return created;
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
