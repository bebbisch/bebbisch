// Exercise the actual repository through Vite's TypeScript/JSON module loader.
// Use only an isolated development DB, migrations & test data are written.
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import pg from 'pg';
const dbUrl = process.env.DATABASE_URL;
if (
	!dbUrl ||
	!['localhost', '127.0.0.1'].includes(new URL(dbUrl).hostname) ||
	process.env.DISPOSABLE_DATABASE !== 'true'
)
	throw Error('Requires DISPOSABLE_DATABASE=true and local PostgreSQL');
const server = await createServer({
	configFile: false,
	server: { middlewareMode: true, hmr: false, watch: null },
	appType: 'custom',
	optimizeDeps: { noDiscovery: true }
});
const sql = new pg.Client({ connectionString: dbUrl });
await sql.connect();
try {
	const db = await server.ssrLoadModule('/src/lib/server/db/index.ts');
	await db.getDb();
	// Recreate pre-migration semantics in the disposable instance.
	const legacy = await db.createEntry({
		de: 'Alte Karte',
		bsModern: 'Alti Charte',
		bsTraditional: 'Alti Charte',
		grammarTags: ['modern-native'],
		status: 'verified'
	});
	await sql.query("update entries set reviews='{}' where id=$1", [legacy.id]);
	await sql.query(
		"update entries set reviews='{}',variants_modern=$1,variants_traditional=$2 where slug='bs-word-0032'",
		[JSON.stringify(['Plural: Brüeder']), JSON.stringify(['Plural: Brieder'])]
	);
	await sql.query("update app_meta set value='legacy-fixture' where key='seed_version'");
	const migration = await server.ssrLoadModule('/src/lib/server/db/index.ts?migration');
	await migration.getDb();
	const {
		rows: [brother]
	} = await sql.query("select * from entries where slug='bs-word-0032'");
	assert.deepEqual(brother.variants_modern, []);
	assert.deepEqual(brother.variants_traditional, []);
	assert.equal(brother.reviews['modern:Brueder'], 'editorial');
	assert.match(brother.notes, /Plural: Brüeder/);
	const migrated = await db.publicEntry(legacy.id);
	assert.equal(migrated.bsTraditional, '');
	assert.equal(migrated.status, 'community');
	assert.equal(migrated.trainingApproved, false);
	await db.deleteEntry(legacy.id);
	const entry = await db.createEntry({
		de: 'Probekarte-' + Date.now(),
		bsModern: 'Probekaart',
		bsTraditional: ''
	});
	assert.equal(entry.status, 'pending');
	const original = await db.updateEntryModeration(entry.id, {
		de: entry.de,
		bsModern: entry.bsModern,
		bsTraditional: 'Broobekaart',
		notes: '',
		status: 'verified',
		trainingApproved: true,
		reviewedStyles: ['modern']
	});
	assert.equal(original.reviews['modern:Probekaart'], 'editorial');
	assert.equal(original.reviews['traditional:Broobekaart'], 'open');
	assert.equal(original.trainingApproved, false);
	const s = await db.createSuggestion({
		sourceText: entry.de,
		direction: 'de-to-bs',
		dialectStyle: 'traditional',
		proposedTranslation: 'Broobekaarde',
		entryId: entry.id
	});
	const approve = () =>
		db.approveSuggestionToEntry(s.id, {
			de: entry.de,
			bsModern: '',
			bsTraditional: s.proposedTranslation,
			targetStatus: 'verified',
			trainingApproved: true
		});
	const rows = (await Promise.all([approve(), approve()])).filter(Boolean);
	assert.equal(rows.length, 1);
	const [row] = rows;
	assert.equal(row.id, entry.id);
	assert.equal(row.bsModern, entry.bsModern);
	assert.equal(row.trainingApproved, true);
	const variant = await db.createSuggestion({
		sourceText: entry.de,
		direction: 'de-to-bs',
		dialectStyle: 'modern',
		proposedTranslation: 'Probegarde-' + entry.id,
		notes: '[Variante]',
		entryId: entry.id
	});
	const changed = await db.approveSuggestionToEntry(variant.id, {
		de: entry.de,
		bsModern: variant.proposedTranslation,
		bsTraditional: '',
		targetStatus: 'community'
	});
	assert.equal(changed.id, entry.id);
	assert.equal(changed.bsModern, entry.bsModern);
	assert.deepEqual(changed.variantsModern, [variant.proposedTranslation]);
	assert.equal(changed.reviews['modern:' + variant.proposedTranslation], 'open');
	assert.equal(changed.reviews['modern:Probekaart'], 'editorial');
	assert.equal(changed.trainingApproved, false);
	const result = await db.findRelevantEntries(variant.proposedTranslation + '!', 'bs-to-de', 'modern');
	assert.equal(result.exact?.id, entry.id);
	await db.deleteSuggestion(variant.id);
	await db.deleteSuggestion(s.id);
	await db.deleteEntry(entry.id);
	await sql.query('ANALYZE entries');
	for (const predicate of [
		"bebbisch_lookup_v1(de)='regenschirm'",
		"bebbisch_forms_v1(bs_modern,bs_traditional,variants_modern,variants_traditional) @> ARRAY['baaräbli']"
	]) {
		const plan = await sql.query('EXPLAIN (ANALYZE,BUFFERS) SELECT id FROM entries WHERE ' + predicate);
		console.log(plan.rows.map((r) => r['QUERY PLAN']).join('\n'));
	}
	console.log('Atomic moderation and variant lookup OK');

	{
		const s = await server.ssrLoadModule('/src/lib/server/sentences.ts');
		const author = { device: 'fixture', account: 'writer' };
		const a = { device: 'a', account: 'alice' };
		const b = { device: 'b', account: 'bob' };
		const c = { device: 'c', account: 'chris' };
		const draft = {
			task: 'P101',
			de: 'Warum wurde die Chorprobe verschoben?',
			modern: 'Worum isch d Chorprob verschobe worde?',
			traditional: ''
		};
		assert.ok(s.validateDraft({ ...draft, de: 'Bitte an test@example.org schreiben' }));
		assert.ok(s.validateDraft({ ...draft, modern: s.tasks[1].prompt }));
		assert.ok(s.validateDraft({ ...draft, traditional: 'Unerlaubti zuesätzligi Version' }));
		const submissions = await Promise.all([s.submitPair(draft, author), s.submitPair(draft, b)]);
		assert.equal(submissions.filter((r) => !r).length, 1);
		const owner = submissions[0] ? b : author;
		const other = submissions[0] ? author : b;
		const { id } = (await s.queue(a)).find((r) => r.task.id === draft.task);
		assert.equal((await s.progress()).tasks[0].status, 'pending');
		assert.equal(await s.decide(id, { ...a, account: owner.account }, 'ok'), false);
		assert.equal(await s.decide(id, { ...a, device: owner.device }, 'ok'), false);
		assert.equal(await s.decide(id, a, 'release'), false);
		assert.equal(
			(await Promise.all([s.decide(id, a, 'ok'), s.decide(id, a, 'ok')])).filter(Boolean).length,
			1
		);
		assert.equal(await s.decide(id, { ...other, device: a.device }, 'ok'), false);
		assert.equal(await s.decide(id, other, 'style'), true);
		assert.equal(await s.decide(id, a, 'release'), false);
		assert.equal(await s.decide(id, c, 'ok'), true);
		assert.deepEqual(await s.exportPairs(), []);
		assert.equal(await s.decide(id, a, 'release'), true);
		const [released] = await s.exportPairs();
		assert.deepEqual(released.allowed_tasks, ['bs2de']);
		assert.ok(!('device' in released) && !('author_id' in released));
		assert.equal((await s.progress()).tasks[0].status, 'done');
		assert.equal(await s.decide(id, a, 'withdraw'), true);
		assert.equal(await s.submitPair(draft, author), '');
		const retry = (await s.queue(a)).find((r) => r.task.id === draft.task);
		assert.equal(await s.decide(retry.id, a, 'privacy'), true);
		assert.equal(await s.decide(retry.id, b, 'ok'), false);
		assert.equal(await s.decide(retry.id, b, 'discard'), true);
		assert.equal((await s.progress()).tasks[0].status, 'open');
		assert.deepEqual(await s.exportPairs(), []);

		// Verify 1:1 split review deadlock tie-breaker (1 ok + 1 style -> moderator can discard)
		assert.equal(await s.submitPair(draft, author), '');
		const disputed = (await s.queue(a)).find((r) => r.task.id === draft.task);
		assert.equal(await s.decide(disputed.id, a, 'ok'), true);
		assert.equal(await s.decide(disputed.id, b, 'style'), true);
		assert.equal(await s.decide(disputed.id, a, 'discard'), true);
		assert.equal((await s.progress()).tasks[0].status, 'open');
		console.log('Sentence review, conflict, 1:1 tie-breaker, release, privacy and withdrawal OK');
	}

	{
		// Verify moderator direct dictionary search, artifact cleanup, variant editing, flag threshold & snapshot cache
		const snapBefore = await db.getPublicDictionarySnapshot();
		const parsedSnap = JSON.parse(snapBefore.payloadJson);
		assert.ok(snapBefore.etag && parsedSnap.entries.length > 500);

		const dirty = await db.createEntry({
			de: 'Testwort-' + Date.now(),
			bsModern: 'Testwörtli',
			bsTraditional: 'Teschtweertli',
			variantsModern: ['alti Variante'],
			status: 'community'
		});
		// Inject a legacy "a) ..." prefix directly in SQL to verify artifact search & moderator cleanup
		await sql.query('update entries set de=$1 where id=$2', ['a) ' + dirty.de, dirty.id]);
		db.invalidateDictionaryCache();

		const suspiciousHits = await db.searchEntriesForModeration({
			onlySuspicious: true,
			limit: 100
		});
		assert.ok(suspiciousHits.entries.some((e) => e.id === dirty.id));

		const byIdHits = await db.searchEntriesForModeration({ query: '#' + dirty.id });
		assert.equal(byIdHits.entries[0]?.id, dirty.id);

		// Non-seed community submission hides (status -> 'pending') on 1st flag
		const f1 = await db.flagEntry(dirty.id, 'actor-1');
		assert.equal(f1.status, 'pending');
		assert.equal(f1.flags, 1);

		// Curated seed entry requires 3 distinct reporters before auto-hiding
		const {
			rows: [seedRow]
		} = await sql.query("select id, status, flags from entries where slug='bs-word-0001'");
		if (seedRow) {
			// Temporarily downgrade seed entry to 'community' to test CURATED_FLAG_HIDE_THRESHOLD=3
			await sql.query("update entries set status='community', flags=0 where id=$1", [seedRow.id]);
			await sql.query('delete from entry_flags where entry_id=$1', [seedRow.id]);
			const r1 = await db.flagEntry(seedRow.id, 'rep-1');
			const r1Dup = await db.flagEntry(seedRow.id, 'rep-1');
			assert.equal(r1.status, 'community');
			assert.equal(r1.flags, 1);
			assert.equal(r1Dup.flags, 1); // duplicate flag from same reporter ignored
			const r2 = await db.flagEntry(seedRow.id, 'rep-2');
			assert.equal(r2.status, 'community');
			assert.equal(r2.flags, 2);
			const r3 = await db.flagEntry(seedRow.id, 'rep-3');
			assert.equal(r3.status, 'pending'); // 3rd distinct reporter triggers auto-hide
			const restored = await db.publicEntry(seedRow.id);
			assert.equal(restored, undefined);
			const [origSeed] = (await db.searchEntriesForModeration({ editId: seedRow.id })).entries;
			await db.updateEntryModeration(seedRow.id, {
				de: origSeed.de,
				bsModern: origSeed.bsModern,
				bsTraditional: origSeed.bsTraditional,
				notes: origSeed.notes,
				status: seedRow.status,
				trainingApproved: true,
				clearFlags: true
			});
		}

		const cleaned = await db.updateEntryModeration(dirty.id, {
			de: 'a) Sauberes Testwort',
			bsModern: 'Suubers Testwörtli',
			bsTraditional: 'Suubers Teschtweertli',
			variantsModern: ['Suuberi Variante'],
			variantsTraditional: [],
			entryType: 'idiom',
			notes: 'Korrigiert durch Redaktion',
			status: 'verified',
			trainingApproved: true,
			clearFlags: true,
			reviewedStyles: ['modern', 'traditional']
		});
		assert.equal(cleaned.de, 'Sauberes Testwort');
		assert.equal(cleaned.entryType, 'idiom');
		assert.deepEqual(cleaned.variantsModern, ['Suuberi Variante']);
		assert.equal(cleaned.flags, 0);

		const snapAfter = await db.getPublicDictionarySnapshot();
		assert.notEqual(snapAfter.etag, snapBefore.etag);

		// Training readiness raw stats + checkpoint roundtrip
		const statsBefore = await db.getRawTrainingCorpusStats();
		assert.ok(statsBefore.approvedWords > 0);
		await db.recordModelTrainingCheckpoint(42.5, 'bebbisch-mt-test');
		const statsAfter = await db.getRawTrainingCorpusStats();
		assert.equal(statsAfter.baselinePoints, 42.5);
		assert.equal(statsAfter.lastTrainedLabel, 'bebbisch-mt-test');
		await sql.query(
			"delete from app_meta where key in ('model_trained_at','model_trained_points','model_trained_label')"
		);

		await db.deleteEntry(dirty.id);

		// Verify single-style /trainieren completion merges into existing entry & deckCoverage hides pending text
		const uniqueDe = 'Kochtopfprobe-' + Date.now();
		const pendingFirst = await db.createEntry({
			de: uniqueDe,
			bsModern: 'GeheimsPendingWort',
			bsTraditional: '',
			status: 'pending'
		});
		const covPending = (await db.deckCoverage()).get(uniqueDe.toLowerCase());
		assert.equal(covPending?.modern, 1);
		assert.equal(covPending?.traditional, 0);
		assert.equal(covPending?.publicModern, undefined); // Never leak pending text!
		const pendingMerged = await db.createEntry({
			de: uniqueDe,
			bsModern: '',
			bsTraditional: 'PendingTrad',
			status: 'pending'
		});
		assert.equal(pendingMerged.id, pendingFirst.id);
		assert.equal(pendingMerged.bsModern, 'GeheimsPendingWort');
		assert.equal(pendingMerged.bsTraditional, 'PendingTrad');
		await db.deleteEntry(pendingFirst.id);

		const pubDe = 'Kochtopflive-' + Date.now();
		const pubFirst = await db.createEntry({
			de: pubDe,
			bsModern: 'Chochtopf',
			bsTraditional: '',
			status: 'community'
		});
		const covPub = (await db.deckCoverage()).get(pubDe.toLowerCase());
		assert.equal(covPub?.publicModern, 'Chochtopf');
		assert.equal(covPub?.traditional, 0);
		const pubMerged = await db.createEntry({
			de: pubDe,
			bsModern: '',
			bsTraditional: 'Kochtopf',
			status: 'community'
		});
		assert.equal(pubMerged.id, pubFirst.id);
		assert.equal(pubMerged.bsModern, 'Chochtopf');
		assert.equal(pubMerged.bsTraditional, 'Kochtopf');
		await db.deleteEntry(pubFirst.id);

		console.log('Moderator search/edit, artifact cleanup, single-style merge, cache ETag & training checkpoint OK');
	}
} finally {
	await server.close();
	await sql.end();
}
process.exit(0);
