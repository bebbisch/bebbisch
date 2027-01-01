import { createHash, randomUUID } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import type { Pool, PoolClient } from 'pg';
import tasks from '../../../data/sentence-tasks.json';
import { sentencePool } from './db';
import { checkForSensitiveData } from '../shared/pii';
import { normalizeLookupText } from '../shared/alemannicPhonetics';

export { tasks };
const byId = new Map(tasks.map((t) => [t.id, t]));
const instructions = new Set(tasks.map((t) => normalizeLookupText(t.prompt)));
const consent = 'CC BY-SA 4.0 + MT v1';
const hash = (value: string) =>
	createHash('sha256')
		.update('bebbisch:sentences:' + value)
		.digest('hex');

export function identity(cookies: Cookies, user: App.Locals['user'], secure: boolean) {
	let token = cookies.get('bebbisch_writer');
	if (!token || !/^[0-9a-f-]{36}$/.test(token)) {
		token = randomUUID();
		cookies.set('bebbisch_writer', token, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure,
			maxAge: 31536000
		});
	}
	return { device: hash('browser:' + token), account: user?.sub ? hash('account:' + user.sub) : '' };
}

type Actor = ReturnType<typeof identity>;
type Pair = {
	id: number;
	task: string;
	de: string;
	modern: string;
	traditional: string;
	released_at: Date | null;
};
export type Draft = Pick<Pair, 'task' | 'de' | 'modern' | 'traditional'>;
export function validateDraft(row: Draft) {
	const t = byId.get(row.task);
	if (!t) return 'Unbekannter Satzauftrag.';
	const { de, modern, traditional } = row;
	if (!de || (t.first !== 'traditional' && !modern) || (t.first !== 'modern' && !traditional))
		return 'Bitte fülle alle angezeigten Sprachfelder aus.';
	if ((t.first === 'traditional' && modern) || (t.first === 'modern' && traditional))
		return 'Diese Sprachform gehört nicht zu diesem Auftrag.';
	const texts = [de, modern, traditional].filter(Boolean);
	if (!checkForSensitiveData(...texts).ok || texts.some((x) => /[<>\r\n]|https?:\/\//i.test(x)))
		return 'Bitte nur einen Satz je Feld, ohne persönliche Daten, Links oder Markup und mit höchstens 240 Zeichen.';
	if (texts.some((x) => x.split(/\s+/).length < 3 || !/\p{L}/u.test(x)))
		return 'Schreib bitte ganze Sätze mit mindestens drei Wörtern.';
	if (texts.some((x) => instructions.has(normalizeLookupText(x))))
		return 'Schreib einen eigenen Satz zur Situation. Die Aufgabe selbst ist kein Beitrag.';
	return '';
}

export async function progress() {
	const pool = await sentencePool();
	const rows = pool
		? (
				await pool.query<{ task: string; done: boolean }>(
					'SELECT task, bool_or(released_at IS NOT NULL) AS done FROM sentence_pairs GROUP BY task'
				)
			).rows
		: [];
	const states = new Map(rows.map((r) => [r.task, r.done ? 'done' : 'pending']));
	return { enabled: !!pool, tasks: tasks.map((t) => ({ ...t, status: states.get(t.id) ?? 'open' })) };
}

async function transaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>) {
	const c = await pool.connect();
	try {
		await c.query('BEGIN');
		const result = await fn(c);
		await c.query('COMMIT');
		return result;
	} catch (e) {
		await c.query('ROLLBACK');
		throw e;
	} finally {
		c.release();
	}
}

export async function submitPair(row: Draft, actor: Actor) {
	const error = validateDraft(row);
	if (error) return error;
	const pool = await sentencePool();
	if (!pool) return 'Zum Speichern ist PostgreSQL erforderlich.';
	return transaction(pool, async (c) => {
		await c.query('SELECT pg_advisory_xact_lock(90312,hashtext($1))', [row.task]);
		const existing = await c.query('SELECT 1 FROM sentence_pairs WHERE task=$1', [row.task]);
		if (existing.rowCount) return 'Dieser Auftrag wurde inzwischen bearbeitet. Bitte wähle einen anderen.';
		await c.query('SELECT pg_advisory_xact_lock(90313,hashtext($1))', [actor.device]);
		const recent = await c.query(
			"SELECT 1 FROM sentence_pairs WHERE device=$1 AND submitted_at > now()-interval '1 hour' LIMIT 1 OFFSET 9",
			[actor.device]
		);
		if (recent.rowCount) return 'Zehn Beiträge pro Stunde sind möglich. Bitte versuche es später erneut.';
		await c.query(
			'INSERT INTO sentence_pairs(task,de,modern,traditional,device,author_id,consent) VALUES($1,$2,$3,$4,$5,$6,$7)',
			[row.task, row.de, row.modern, row.traditional, actor.device, actor.account, consent]
		);
		return '';
	});
}

type InternalPair = Pair & { device: string; author_id: string; votes: string[]; voted: boolean };
const selection = `SELECT p.*,
	ARRAY(SELECT verdict FROM sentence_reviews v WHERE v.pair_id=p.id) AS votes,
	EXISTS(SELECT 1 FROM sentence_reviews v WHERE v.pair_id=p.id AND (v.reviewer=$1 OR v.device=$2)) AS voted
	FROM sentence_pairs p`;

function phase(
	row: InternalPair,
	actor: Actor
): 'released' | 'own' | 'blocked' | 'ready' | 'waiting' | 'review' {
	if (row.released_at) return 'released';
	if (row.device === actor.device || row.author_id === actor.account) return 'own';
	const yes = row.votes.filter((x) => x === 'ok').length;
	if (row.votes.includes('privacy') || row.votes.length - yes >= 2) return 'blocked';
	if (yes >= 2) return 'ready';
	return row.voted ? 'waiting' : 'review';
}

export async function queue(actor: Actor) {
	const pool = await sentencePool();
	if (!pool || !actor.account) return [];
	const { rows } = await pool.query<InternalPair>(selection + ' ORDER BY p.id', [
		actor.account,
		actor.device
	]);
	return rows.map((r) => {
		const p = phase(r, actor);
		const yes = r.votes.filter((x) => x === 'ok').length;
		const no = r.votes.length - yes;
		const disputed = p === 'waiting' && yes >= 1 && no >= 1;
		return {
			id: r.id,
			task: byId.get(r.task)!,
			de: r.de,
			modern: r.modern,
			traditional: r.traditional,
			phase: p,
			disputed,
			reasons: p === 'blocked' || disputed ? r.votes.filter((x) => x !== 'ok') : []
		};
	});
}

// No editing in place. A replacement must start with a fresh pair and fresh reviews.
export async function decide(id: number, actor: Actor, action: string) {
	const pool = await sentencePool();
	if (!pool || !actor.account || !Number.isSafeInteger(id)) return false;
	return transaction(pool, async (c) => {
		// Take the lock before reading votes so a concurrent commit is visible.
		const locked = await c.query('SELECT id FROM sentence_pairs WHERE id=$1 FOR UPDATE', [id]);
		if (!locked.rowCount) return false;
		const row = (await c.query<InternalPair>(selection + ' WHERE p.id=$3', [actor.account, actor.device, id]))
			.rows[0];
		const state = phase(row, actor);
		const yes = row.votes.filter((x) => x === 'ok').length;
		const disputedTie = state === 'waiting' && yes >= 1 && row.votes.length - yes >= 1;
		if (action === 'discard' && (state === 'blocked' || disputedTie)) {
			await c.query('DELETE FROM sentence_pairs WHERE id=$1', [id]);
		} else if (action === 'release' && state === 'ready') {
			await c.query('UPDATE sentence_pairs SET released_by=$1,released_at=now() WHERE id=$2', [
				actor.account,
				id
			]);
		} else if (action === 'withdraw' && state === 'released') {
			await c.query('DELETE FROM sentence_pairs WHERE id=$1', [id]);
		} else if (state === 'review' && ['ok', 'meaning', 'style', 'privacy'].includes(action)) {
			await c.query('INSERT INTO sentence_reviews(pair_id,reviewer,device,verdict) VALUES($1,$2,$3,$4)', [
				id,
				actor.account,
				actor.device,
				action
			]);
		} else return false;
		return true;
	});
}

export async function exportPairs() {
	const pool = await sentencePool();
	if (!pool) return null;
	const { rows } = await pool.query<Pair>(
		`SELECT id,task,de,modern,traditional,released_at FROM sentence_pairs
		WHERE released_at IS NOT NULL AND consent=$1 ORDER BY task`,
		[consent]
	);
	return rows.map((r) => {
		const t = byId.get(r.task)!;
		const reviews: Record<string, string> = {};
		if (r.modern) reviews['modern:' + r.modern] = 'editorial';
		if (r.traditional) reviews['traditional:' + r.traditional] = 'editorial';
		return {
			schema_version: 2,
			id: 'pilot-' + t.id + '-' + r.id,
			entry_type: 'phrase',
			de: r.de,
			bs_modern: r.modern,
			bs_traditional: r.traditional,
			form_reviews: reviews,
			source_name: 'Bebbisch.ch Satzwerkstatt',
			source_license: 'CC BY-SA 4.0',
			status: 'verified',
			training_approved: true,
			template_family: 'pilot/' + t.family,
			task_id: t.id,
			topic: t.topic,
			original_language: t.first,
			allowed_tasks: t.first === 'de' ? ['de2bs_modern', 'de2bs_trad'] : ['bs2de']
		};
	});
}
