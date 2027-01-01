import { sql } from 'drizzle-orm';
import { unique, uniqueIndex, index, check, pgTable, primaryKey, boolean, serial, text, integer, timestamp, jsonb } from 'drizzle-orm/pg-core';

import type { Reviews } from '../../shared/lexicon';
export const sentencePairs = pgTable('sentence_pairs', {
	id: serial('id').primaryKey(),
	task: text('task').notNull(),
	de: text('de').notNull(),
	modern: text('modern').notNull(),
	traditional: text('traditional').notNull(),
	device: text('device').notNull(),
	authorId: text('author_id').notNull(),
	consent: text('consent').notNull(),
	submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
	releasedBy: text('released_by'),
	releasedAt: timestamp('released_at', { withTimezone: true })
}, (t) => [
	unique('sentence_pairs_task_device_key').on(t.task, t.device),
	uniqueIndex('sentence_released_task').on(t.task).where(sql`released_at IS NOT NULL`),
	index('sentence_device_time').on(t.device, t.submittedAt)
]);

export const sentenceReviews = pgTable('sentence_reviews', {
	pairId: integer('pair_id').notNull().references(() => sentencePairs.id, { onDelete: 'cascade' }),
	reviewer: text('reviewer').notNull(),
	device: text('device').notNull(),
	verdict: text('verdict').notNull(),
	reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
	primaryKey({ name: 'sentence_reviews_pkey', columns: [t.pairId, t.reviewer] }),
	unique('sentence_reviews_pair_id_device_key').on(t.pairId, t.device),
	check('sentence_reviews_verdict_check', sql`verdict IN ('ok','meaning','style','privacy')`)
]);

export const entries = pgTable('entries', {
	id: serial('id').primaryKey(),
	reviews: jsonb('reviews').$type<Reviews>().notNull().default({}),
	trainingApproved: boolean('training_approved').notNull().default(false),
	modelVersion: text('model_version').notNull().default(''),
	sense: text('sense').notNull().default(''),
	slug: text('slug').notNull().unique(),
	// 'phrase' (Satz) | 'word' (Wort/Begriff) | 'idiom' (Redewendung)
	entryType: text('entry_type').notNull().default('phrase'),
	de: text('de').notNull(),
	bsModern: text('bs_modern').notNull(),
	bsTraditional: text('bs_traditional').notNull(),
	variantsModern: jsonb('variants_modern').$type<string[]>().notNull().default([]),
	variantsTraditional: jsonb('variants_traditional').$type<string[]>().notNull().default([]),
	grammarTags: jsonb('grammar_tags').$type<string[]>().notNull().default([]),
	notes: text('notes').notNull().default(''),
	sourceName: text('source_name').notNull().default('Bebbisch.ch Community'),
	sourceUrl: text('source_url').notNull().default(''),
	sourceLicense: text('source_license').notNull().default('CC BY-SA 4.0'),
	upvotes: integer('upvotes').notNull().default(0),
	downvotes: integer('downvotes').notNull().default(0),
	flags: integer('flags').notNull().default(0),
	// 'pending' (moderation queue) | 'community' (published, open for voting) | 'verified' (community/admin verified)
	status: text('status').notNull().default('pending'),
	authorName: text('author_name').notNull().default('Community'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const suggestions = pgTable('suggestions', {
	id: serial('id').primaryKey(),
	entryId: integer('entry_id').references(() => entries.id, { onDelete: 'set null' }),
	sourceText: text('source_text').notNull(),
	direction: text('direction').notNull(),
	dialectStyle: text('dialect_style').notNull(),
	proposedTranslation: text('proposed_translation').notNull(),
	notes: text('notes').notNull().default(''),
	authorName: text('author_name').notNull().default('Anonym'),
	upvotes: integer('upvotes').notNull().default(0),
	flags: integer('flags').notNull().default(0),
	// 'pending' | 'approved' | 'rejected'
	status: text('status').notNull().default('pending'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export type EntryRow = typeof entries.$inferSelect;
export type NewEntryRow = typeof entries.$inferInsert;
export type SuggestionRow = typeof suggestions.$inferSelect;

export const formVotes = pgTable(
	'form_votes',
	{
		entryId: integer('entry_id')
			.notNull()
			.references(() => entries.id, { onDelete: 'cascade' }),
		voter: text('voter').notNull(),
		form: text('form').notNull(),
		vote: integer('vote').notNull()
	},
	(t) => [primaryKey({ columns: [t.entryId, t.form, t.voter] })]
);

export const entryFlags = pgTable(
	'entry_flags',
	{
		entryId: integer('entry_id')
			.notNull()
			.references(() => entries.id, { onDelete: 'cascade' }),
		reporter: text('reporter').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.entryId, t.reporter] })]
);

export const appMeta = pgTable('app_meta', {
	key: text('key').primaryKey(),
	value: text('value').notNull()
});
