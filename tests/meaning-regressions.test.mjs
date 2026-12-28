// Previously observed model errors from the December review. These fixtures
// exercise product-level guards independently of future model updates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assess } from '../src/lib/shared/quality.ts';
const examples = ['de-bs-golden', 'bs-de-golden'].flatMap((name) =>
	readFileSync(new URL(`../data/eval/` + name + '.jsonl', import.meta.url), 'utf8')
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line))
);
for (const [id, style, output, expected, warning] of [
	['eval-031', 'modern', 'Nimm bitte es Schirm und e Schirm mit!', /Nastuech und e Schirm/],
	['eval-031', 'modern', 'Nimm bitte es Schirm und es Schirm mit!', /Nastuech und es Schirm/],
	['eval-031', 'traditional', 'Nimm bitte e Sagg und e Rägeschirm mit!', /Naaseduech und e Rägeschirm/],
	['eval-050', 'modern', 'Unser Huus isch zwer chlei, aber es isch sehr ruhig und ruhig.', /häll und ruhig/],
	['eval-047', 'modern', 'S Mädche het gwäint, will es hüte isch.', null, 'hingefallen'],
	['eval-047', 'modern', 'S Mädche het gwäint, will es het gfalle isch.', null, 'hingefallen'],
	['eval-047', 'traditional', 'S Määdche het gwaint, wyll s hoofalle isch.', null, 'hingefallen'],
	[
		'eval-bs2de-005',
		'traditional',
		'Als ich heute Morgen auf dem Trottoir gelaufen bin, hat mein Fahrrad ein Blatt gehabt.',
		/einen Platten/
	],
	['eval-bs2de-023', 'traditional', 'Danke der Nachmittag, wir gesehen uns am Nachmittag!', null, 'Hilfe'],
	[
		'eval-bs2de-033',
		'traditional',
		'Im Sommer pflügen wir Santihanstrübel hinter dem Haus.',
		/pflücken wir Johannisbeeren/
	],
	['eval-bs2de-040', 'modern', 'Auf Wiedersehen, kommt gut heute!', /kommt gut nach Hause/]
])
	test(`Review ` + id + ' ' + style + ' ' + output, () => {
		const row = examples.find((x) => x.id === id);
		const reverse = id.startsWith('eval-bs2de');
		const result = assess(
			{ text: reverse ? row.bs : row.de, style, direction: reverse ? 'bs-to-de' : 'de-to-bs' },
			output,
			[]
		);
		if (expected) {
			assert.match(result.translation, expected);
			assert.ok(result.corrected);
		} else {
			assert.equal(result.qualityStatus, 'uncertain');
			assert.ok(result.checks.meaning.some((hint) => hint.includes(warning)));
		}
	});

test('Both curated expressions for falling pass the semantic guard', () => {
	const ex = examples.find((r) => r.id === 'eval-047');
	for (const style of ['modern', 'traditional']) {
		const result = assess({ text: ex.de, style, direction: 'de-to-bs' }, ex['bs_' + style], []);
		assert.deepEqual(result.checks.meaning, []);
	}
});
