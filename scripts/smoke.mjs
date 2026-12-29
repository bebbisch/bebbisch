import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { sameLiterals } from '../src/lib/shared/segments.ts';
const url = new URL(process.argv[2] ?? 'http://127.0.0.1:4188');
if (!['localhost', '127.0.0.1'].includes(url.hostname))
	throw Error('Only run against a disposable local instance');
const get = async (path) => (await fetch(new URL('/api/' + path, url))).json();
const post = async (path, body, cookie = '') =>
	fetch(new URL('/api/' + path, url), {
		method: 'POST',
		headers: { cookie, 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
const translate = async (text, style = 'modern') => {
	const res = await post('translate', { text, style });
	assert.equal(res.status, 200);
	return res.json();
};
const html = await (await fetch(url)).text();
const id = html.match(/__sveltekit_\w+/)?.[0];
const start = html.match(/import\("([^"]+entry\/start\.[^"]+\.js)"\)/)?.[1];
assert.ok(id && start, 'Missing app bootstrap');
const bundle = await (await fetch(new URL(start, url))).text();
assert.ok(bundle.includes(id), 'Mismatch between client and SSR. Run check before build.');
const health = await get('health');
assert.ok(health.ok);
if (process.env.EXPECT_DATABASE) assert.equal(health.database, process.env.EXPECT_DATABASE);
if (health.database === 'postgresql') {
	const workshop = await fetch(new URL('/trainieren/saetze', url));
	assert.equal(workshop.status, 200);
	assert.ok((await workshop.text()).includes('Satzwerkstatt'));
	assert.deepEqual(await get('corpus'), []);
	const moderation = await fetch(new URL('/admin/saetze', url), { redirect: 'manual' });
	assert.equal(moderation.status, 303);
	const send = (body) =>
		fetch(new URL('/trainieren/saetze', url), {
			method: 'POST',
			headers: { origin: url.origin, accept: 'text/html' },
			body: new URLSearchParams(body)
		});
	const example = {
		task: 'P101',
		de: 'Warum ist die Probe später?',
		modern: 'Worum isch d Prob spöter?',
		license: 'yes'
	};
	assert.equal((await send(example)).status, 400);
	assert.equal(
		(await send({ ...example, training: 'yes', de: 'Bitte an test@example.org schreiben' })).status,
		400
	);
	assert.deepEqual(await get('corpus'), []);
}
const dict = await get('dictionary');
const search = await get('entries?q=Regenschirm');
assert.equal(dict.entries.length, search.counts.total);
assert.equal(search.entries[0].de, 'Regenschirm');
assert.equal((await translate('Regenschirm', 'traditional')).translation, 'Baaräbli');
assert.equal((await post('translate', { text: 'X'.repeat(2001) })).status, 400);
for (const line of (await fs.readFile('data/eval/regressions.jsonl', 'utf8')).trim().split('\n')) {
	const r = JSON.parse(line);
	for (const style of ['modern', 'traditional']) {
		const out = await translate(r.de, style);
		console.log(r.id, style, out.source, out.translation, out.qualityWarnings);
		if (health.localOnnxConfigured) assert.equal(out.source, 'server-local-onnx');
		assert.ok(sameLiterals(r.de, out.translation));
		if (r.id === 'long') assert.match(out.translation, /Brunn/i);
		if (r.id === 'time') assert.equal(out.translation.match(/Gl[äae]is/gi)?.length, 2);
		for (const s of r.contains ?? []) assert.ok(out.translation.includes(s), s);
		for (const s of r.exclude ?? []) assert.ok(!out.translation.includes(s), s);
	}
}
const data = { de: 'Testbegriff', bsModern: 'Teschtbegriff', licenseAccepted: true };
for (const extra of [
	{ authorName: 'test@example.org' },
	{ grammarTags: ['a@example.org'] },
	{ licenseAccepted: false },
	{ bsTraditional: data.bsModern }
])
	assert.equal((await post('entries', { ...data, ...extra })).status, 400);
const deck = await get('train');
const prompt = deck.prompts.find((p) => !p.missing);
const added = await (await post('entries', { ...data, de: prompt.de })).json();
assert.equal(added.entry.bsTraditional, '');
assert.ok(added.pending);
const after = await get('train');
assert.equal(after.stats.completedCount, deck.stats.completedCount);
assert.equal(after.stats.pendingCount, deck.stats.pendingCount + 1);
assert.equal(after.prompts.find((p) => p.id === prompt.id).missing, 'traditional');
const open = dict.entries.find(
	(e) =>
		e.status === 'community' && e.bsModern && e.bsTraditional && e.reviews['modern:' + e.bsModern] === 'open'
);
const path = 'entries/' + open.id + '/vote';
const vote = { style: 'modern', vote: 'up', value: open.bsModern };
assert.equal((await post(path, { ...vote, value: 'falsche Form' })).status, 404);
const first = await post(path, vote);
assert.equal(first.status, 200);
const cookie = first.headers.get('set-cookie').split(';')[0];
assert.equal((await post(path, vote, cookie)).status, 409);
const rest = await Promise.all([post(path, vote), post(path, vote)]);
const results = await Promise.all(rest.map((r) => r.json()));
assert.ok(results.some((x) => x.entry.reviews['modern:' + open.bsModern] === 'community'));
for (const { entry } of results) {
	assert.equal(entry.reviews['traditional:' + open.bsTraditional], 'open');
	assert.equal(entry.status, 'community');
	assert.equal(entry.trainingApproved, false);
}
console.log('OK', health.database);
