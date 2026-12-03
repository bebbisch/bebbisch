/**
 * Evaluation metrics for DE -> BS translation regression testing.
 * Implements normalized exact match and character n-gram F-score (chrF, Popović 2015).
 */

export function normalizeForExactMatch(text: string): string {
	return text
		.toLowerCase()
		.replace(/[.,!?;:"'„“‚‘()[\]«»]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export function isExactMatch(hypothesis: string, references: string[]): boolean {
	const normHyp = normalizeForExactMatch(hypothesis);
	if (!normHyp) return false;
	return references.some((ref) => normalizeForExactMatch(ref) === normHyp);
}

function charNgrams(text: string, n: number): Map<string, number> {
	const counts = new Map<string, number>();
	if (text.length < n) return counts;
	for (let i = 0; i <= text.length - n; i++) {
		const gram = text.slice(i, i + n);
		counts.set(gram, (counts.get(gram) ?? 0) + 1);
	}
	return counts;
}

/**
 * Computes character n-gram F-score (chrF, default maxOrder=6, beta=2) on a 0..100 scale.
 * Follows Popović (2015) by stripping whitespace before character n-gram extraction.
 */
export function computeChrF(
	hypothesis: string,
	reference: string,
	maxOrder = 6,
	beta = 2
): number {
	const hyp = hypothesis.replace(/\s+/g, '').trim();
	const ref = reference.replace(/\s+/g, '').trim();

	if (!hyp && !ref) return 100;
	if (!hyp || !ref) return 0;

	let totalP = 0;
	let totalR = 0;
	let effectiveOrders = 0;

	for (let n = 1; n <= maxOrder; n++) {
		const hypGrams = charNgrams(hyp, n);
		const refGrams = charNgrams(ref, n);

		let hypTotal = 0;
		for (const count of hypGrams.values()) hypTotal += count;

		let refTotal = 0;
		for (const count of refGrams.values()) refTotal += count;

		if (hypTotal === 0 && refTotal === 0) continue;

		let overlap = 0;
		for (const [gram, hCount] of hypGrams.entries()) {
			const rCount = refGrams.get(gram) ?? 0;
			if (rCount > 0) overlap += Math.min(hCount, rCount);
		}

		totalP += hypTotal > 0 ? overlap / hypTotal : 0;
		totalR += refTotal > 0 ? overlap / refTotal : 0;
		effectiveOrders += 1;
	}

	if (effectiveOrders === 0) return 0;
	const avgP = totalP / effectiveOrders;
	const avgR = totalR / effectiveOrders;
	if (avgP === 0 && avgR === 0) return 0;

	const betaSq = beta * beta;
	const score = ((1 + betaSq) * avgP * avgR) / (betaSq * avgP + avgR);
	return Math.round(score * 10000) / 100;
}

/**
 * Returns the highest chrF score across a primary reference and optional accepted variants.
 */
export function bestChrF(hypothesis: string, references: string[], maxOrder = 6, beta = 2): number {
	const cleanRefs = references.map((r) => r.trim()).filter(Boolean);
	if (cleanRefs.length === 0) return 0;
	let best = 0;
	for (const ref of cleanRefs) {
		const score = computeChrF(hypothesis, ref, maxOrder, beta);
		if (score > best) best = score;
	}
	return best;
}
