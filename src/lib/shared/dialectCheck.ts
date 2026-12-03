export type DialectStyle = 'modern' | 'traditional';

export interface DialectViolation {
	ruleId: string;
	found: string;
	expected: string;
	hint: string;
	scope: 'both' | 'traditional';
}

export interface DialectCheckResult {
	ok: boolean;
	violations: DialectViolation[];
}

interface WordRule {
	id: string;
	pattern: RegExp;
	scope: 'both' | 'traditional';
	expected: (style: DialectStyle) => string;
	skipIfSourceMatches?: RegExp;
}

const WORD_RULES: WordRule[] = [
	// --- Both styles: non-Basel (Zurich / Bern / generic Swiss German) forms ---
	{
		id: 'forbid-noed',
		pattern: /(?<![\p{L}])nöd(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'nit' : 'nid')
	},
	{
		id: 'forbid-gaht',
		pattern: /(?<![\p{L}])gaht(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'goot' : 'goht')
	},
	{
		id: 'forbid-gah',
		pattern: /(?<![\p{L}])gah(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'goo' : 'goh')
	},
	{
		id: 'forbid-gahsch',
		pattern: /(?<![\p{L}])gahsch(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'goosch' : 'gohsch')
	},
	{
		id: 'forbid-stah',
		pattern: /(?<![\p{L}])stah(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'stoo' : 'stoh')
	},
	{
		id: 'forbid-staht',
		pattern: /(?<![\p{L}])staht(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'stoot' : 'stoht')
	},
	{
		id: 'forbid-stahsch',
		pattern: /(?<![\p{L}])stahsch(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'stoosch' : 'stohsch')
	},
	{
		id: 'forbid-haend',
		pattern: /(?<![\p{L}])händ(?![\p{L}])/giu,
		scope: 'both',
		expected: () => 'hän'
	},
	{
		id: 'forbid-haesch',
		pattern: /(?<![\p{L}])häsch(?![\p{L}])/giu,
		scope: 'both',
		expected: () => 'hesch'
	},
	{
		id: 'forbid-haet',
		pattern: /(?<![\p{L}])hät(?![\p{L}])/giu,
		scope: 'both',
		expected: () => 'het'
	},
	{
		id: 'forbid-saege',
		pattern: /(?<![\p{L}])säge(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'saage' : 'sage'),
		skipIfSourceMatches: /(?<![\p{L}])säge(?:n)?(?![\p{L}])/iu
	},
	{
		id: 'forbid-mueend',
		pattern: /(?<![\p{L}])müend(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'mien' : 'müen')
	},
	{
		id: 'forbid-waend',
		pattern: /(?<![\p{L}])wänd(?![\p{L}])/giu,
		scope: 'both',
		expected: () => 'wän'
	},
	{
		id: 'forbid-choend',
		pattern: /(?<![\p{L}])chönd(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'kenne' : 'chönne')
	},
	{
		id: 'forbid-goend',
		pattern: /(?<![\p{L}])gönd(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'geen' : 'gön')
	},
	{
		id: 'forbid-stoend',
		pattern: /(?<![\p{L}])stönd(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'steen' : 'stöhn')
	},
	{
		id: 'forbid-tueend',
		pattern: /(?<![\p{L}])tüend(?![\p{L}])/giu,
		scope: 'both',
		expected: (s) => (s === 'traditional' ? 'dien' : 'tüen')
	},

	// --- Traditional Baseldytsch only ---
	{
		id: 'trad-nid',
		pattern: /(?<![\p{L}])nid(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'nit'
	},
	{
		id: 'trad-kei',
		pattern: /(?<![\p{L}])kei(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kai'
	},
	{
		id: 'trad-keis',
		pattern: /(?<![\p{L}])keis(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kais'
	},
	{
		id: 'trad-keini',
		pattern: /(?<![\p{L}])kein[ei](?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kaini'
	},
	{
		id: 'trad-cha',
		pattern: /(?<![\p{L}])cha(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kaa'
	},
	{
		id: 'trad-chasch',
		pattern: /(?<![\p{L}])chasch(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kasch'
	},
	{
		id: 'trad-choenne',
		pattern: /(?<![\p{L}])chönne(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kenne'
	},
	{
		id: 'trad-choennt',
		pattern: /(?<![\p{L}])chönnt(?:e|et|i)?(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kennt'
	},
	{
		id: 'trad-cho',
		pattern: /(?<![\p{L}])(?:be|zrugg|mit|verbi|heim?)?cho(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'koo'
	},
	{
		id: 'trad-chunsch',
		pattern: /(?<![\p{L}])chunsch(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kunnsch'
	},
	{
		id: 'trad-chunnt',
		pattern: /(?<![\p{L}])chunnt(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kunnt'
	},
	{
		id: 'trad-chumm',
		pattern: /(?<![\p{L}])chumm(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kumm'
	},
	{
		id: 'trad-choemme',
		pattern: /(?<![\p{L}])chömme(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kemme'
	},
	// k-Anlaut shibboleths in traditional Baseldytsch (Kind, Kuchen, kaufen, Küche, Käse, Kopf, Keller, kalt, kochen)
	{
		id: 'trad-k-chind',
		pattern: /(?<![\p{L}])chind(?:er|li)?(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'Kind / Kinder'
	},
	{
		id: 'trad-k-chueche',
		pattern: /(?<![\p{L}])ch(?:ueche|üechli)(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'Kueche'
	},
	{
		id: 'trad-k-chaufe',
		pattern: /(?<![\p{L}])g?chauf(?:e|t|sch)?(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kaufe / kauft'
	},
	{
		id: 'trad-k-chuchi',
		pattern: /(?<![\p{L}])chuchi(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'Kuchi'
	},
	{
		id: 'trad-k-chaeaes',
		pattern: /(?<![\p{L}])chää?s(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'Kääs'
	},
	{
		id: 'trad-k-chopf',
		pattern: /(?<![\p{L}])chopf(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'Kopf'
	},
	{
		id: 'trad-k-chaeller',
		pattern: /(?<![\p{L}])chäller(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'Käller'
	},
	{
		id: 'trad-k-chalt',
		pattern: /(?<![\p{L}])chalt(?:i|e)?(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'kalt'
	},
	{
		id: 'trad-k-choche',
		pattern: /(?<![\p{L}])choch(?:e|t|sch)?(?![\p{L}])/giu,
		scope: 'traditional',
		expected: () => 'koche'
	}
];

function addViolation(
	violations: DialectViolation[],
	seenKeys: Set<string>,
	v: DialectViolation
): void {
	const key = `${v.ruleId}:${v.found.toLowerCase()}`;
	if (seenKeys.has(key)) return;
	seenKeys.add(key);
	violations.push(v);
}

/**
 * Checks a DE -> BS translation output against Basel German rules for forbidden
 * non-Basel or style-inconsistent forms.
 */
export function checkDialectOutput(
	output: string,
	style: DialectStyle,
	sourceText?: string
): DialectCheckResult {
	const text = output.trim();
	if (!text) return { ok: true, violations: [] };

	const violations: DialectViolation[] = [];
	const seenKeys = new Set<string>();
	const src = (sourceText ?? '').trim();

	// 1. Lexeme-level forbidden forms
	for (const rule of WORD_RULES) {
		if (rule.scope === 'traditional' && style !== 'traditional') continue;
		if (rule.skipIfSourceMatches && src && rule.skipIfSourceMatches.test(src)) continue;

		rule.pattern.lastIndex = 0;
		const match = rule.pattern.exec(text);
		if (match) {
			const found = match[0];
			const expected = rule.expected(style);
			addViolation(violations, seenKeys, {
				ruleId: rule.id,
				found,
				expected,
				hint: `Verwende «${expected}» statt «${found}»`,
				scope: rule.scope
			});
		}
	}

	// 2. Traditional pronoun consistency: flag «ich» when «ych» also occurs in the same output
	if (style === 'traditional') {
		const hasYch = /(?<![\p{L}])ych(?![\p{L}])/iu.test(text);
		const ichMatch = /(?<![\p{L}])ich(?![\p{L}])/iu.exec(text);
		if (hasYch && ichMatch) {
			addViolation(violations, seenKeys, {
				ruleId: 'trad-mixed-ych-ich',
				found: ichMatch[0],
				expected: 'ych',
				hint: `Verwende durchgehend «ych» statt «${ichMatch[0]}»`,
				scope: 'traditional'
			});
		}
	}

	// 3. Context-aware grammatical / lexical traps observed in LLM outputs
	if (src) {
		// «gegeben» mistakenly translated as «gäge» (= gegen)
		if (
			/(?<![\p{L}])gegeben(?![\p{L}])/iu.test(src) &&
			!/(?<![\p{L}])gegen(?![\p{L}])/iu.test(src)
		) {
			const gaegeMatch = /(?<![\p{L}])gää?ge(?![\p{L}])/iu.exec(text);
			if (gaegeMatch) {
				const expected = style === 'traditional' ? 'gää' : 'gäh';
				addViolation(violations, seenKeys, {
					ruleId: 'ctx-gegeben-gaege',
					found: gaegeMatch[0],
					expected,
					hint: `Verwende «${expected}» (Partizip von geben) statt «${gaegeMatch[0]}»`,
					scope: 'both'
				});
			}
		}

		// Perfekt with «sein» + «gegangen» wrongly using «hän»
		if (
			/(?<![\p{L}])sind(?![\p{L}])/iu.test(src) &&
			/(?<![\p{L}])gegangen(?![\p{L}])/iu.test(src) &&
			/(?<![\p{L}])hän(?![\p{L}])/iu.test(text) &&
			/(?<![\p{L}])g?gange(?![\p{L}])/iu.test(text)
		) {
			addViolation(violations, seenKeys, {
				ruleId: 'ctx-perfekt-sein-gange',
				found: 'hän … gange',
				expected: 'sinn … gange',
				hint: 'Verwende «sinn … gange» statt «hän … gange» (Perfekt mit «sein»)',
				scope: 'both'
			});
		}

		// «wir gehen» translated as bare infinitive «myr/mir go»
		if (/(?<![\p{L}])wir\s+gehen(?![\p{L}])/iu.test(src)) {
			const bareGo = /(?<![\p{L}])(m[iy]r\s+goo?h?)(?![\p{L}])/iu.exec(text);
			if (bareGo) {
				const expected = style === 'traditional' ? 'myr geen' : 'mir gön';
				addViolation(violations, seenKeys, {
					ruleId: 'ctx-wir-gehen',
					found: bareGo[1],
					expected,
					hint: `Verwende «${expected}» statt «${bareGo[1]}»`,
					scope: 'both'
				});
			}
		}

		// «Riehen» truncated to «Rieh»
		if (/(?<![\p{L}])Riehen(?![\p{L}])/iu.test(src)) {
			const riehMatch = /(?<![\p{L}])Rieh(?![\p{L}])/iu.exec(text);
			if (riehMatch) {
				addViolation(violations, seenKeys, {
					ruleId: 'ctx-riehen',
					found: riehMatch[0],
					expected: 'Rieche',
					hint: `Verwende «Rieche» statt «${riehMatch[0]}»`,
					scope: 'both'
				});
			}
		}

		// Traditional «Stück» as «Stugg» / «Stuck» instead of «Stigg»
		if (style === 'traditional' && /(?<![\p{L}])Stück(?![\p{L}])/iu.test(src)) {
			const stuggMatch = /(?<![\p{L}])St(?:ugg|uck)(?![\p{L}])/iu.exec(text);
			if (stuggMatch) {
				addViolation(violations, seenKeys, {
					ruleId: 'trad-stueck-stigg',
					found: stuggMatch[0],
					expected: 'Stigg',
					hint: `Verwende «Stigg» statt «${stuggMatch[0]}»`,
					scope: 'traditional'
				});
			}
		}
	}

	return {
		ok: violations.length === 0,
		violations
	};
}

/**
 * Formats concrete retry instructions («Verwende X statt Y») for a single LLM correction pass.
 */
export function formatDialectRetryInstruction(violations: DialectViolation[]): string {
	const bullets = violations.map((v) => `- ${v.hint}.`).join('\n');
	return `Deine vorherige Übersetzung enthält unerwünschte Nicht-Basler oder stilfremde Formen. Korrigiere die Übersetzung vollständig und beachte dabei zwingend:\n${bullets}\nLass dabei nichts weg (Modalverben, Hilfsverben und Verneinungen beibehalten) und antworte wieder ausschliesslich im vorgegebenen JSON-Format.`;
}
