import { normalizeLookupText as norm } from '../src/lib/shared/alemannicPhonetics.ts';
import { assignSplit } from '../src/lib/shared/trainingData.ts';

// Components are transitive. A shared variant joins two families even when
// the German lemmas, style labels and generation tasks are all different.
export function groupedSplits(rows, ratio) {
	const parent = new Map();
	function root(k) {
		if (!parent.has(k)) parent.set(k, k);
		let r = k;
		while (parent.get(r) !== r) r = parent.get(r);
		while (k !== r) {
			const next = parent.get(k);
			parent.set(k, r);
			k = next;
		}
		return r;
	}
	for (const t of rows) {
		const keys = [t.de, t.bsModern, t.bsTraditional, ...t.variantsModern, ...t.variantsTraditional]
			.map(norm)
			.filter(Boolean);
		if (t.family) keys.push('#family/' + t.family);
		for (const k of keys) {
			const a = root(keys[0]),
				b = root(k);
			if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
		}
	}
	return new Map(rows.map((t) => [t, assignSplit(root(norm(t.de)), ratio)]));
}
export function assertDisjoint(train, val, input) {
	const keys = new Set(train.map((r) => norm(input(r))));
	for (const r of val) if (keys.has(norm(input(r)))) throw Error('Split overlap: ' + r.id);
}
export function conflictsFor(rows) {
	const groups = new Map();
	for (const { input, target } of rows) {
		const key = norm(input);
		if (!groups.has(key)) groups.set(key, new Set());
		groups.get(key).add(norm(target));
	}
	return [...groups]
		.filter(([, v]) => v.size > 1)
		.map(([input, targets]) => ({ input, targets: [...targets] }));
}
export function released(r) {
	if (
		r.schema_version !== 2 ||
		r.training_approved !== true ||
		r.status !== 'verified' ||
		!r.source_license ||
		!r.source_name ||
		!r.de ||
		(!r.bs_modern && !r.bs_traditional)
	)
		return false;
	for (const style of ['modern', 'traditional']) {
		const key = 'bs_' + style;
		for (const value of [r[key], ...(r.variants?.[key] ?? [])].filter(Boolean))
			if (r.form_reviews?.[style + ':' + value] !== 'editorial') return false;
	}
	return true;
}
