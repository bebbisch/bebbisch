import type { EntryRow } from './db/schema';
import { listEntries } from './db';

export type TranslationDirection = 'de-to-bs' | 'bs-to-de';
export type DialectStyle = 'modern' | 'traditional';

export interface TranslationResult {
	translation: string;
	otherStyleTranslation?: string;
	grammarNotes: string;
	source: 'community-exact' | 'server-llm' | 'glossary-fallback';
	modelName?: string;
	matchedEntryId?: number;
	relatedEntries: EntryRow[];
}

export function isLlmConfigured(): boolean {
	return Boolean(process.env.LLM_API_URL && process.env.LLM_API_KEY);
}

function normalize(text: string): string {
	return text
		.toLowerCase()
		.replace(/[.,!?;:"'„“‚‘()]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function findBestMatches(text: string, entries: EntryRow[]): { exact: EntryRow | null; related: EntryRow[] } {
	const norm = normalize(text);
	const tokens = new Set(norm.split(' ').filter((t) => t.length > 2));

	let exact: EntryRow | null = null;
	const scored: Array<{ entry: EntryRow; score: number }> = [];

	for (const entry of entries) {
		const candidates = [
			entry.de,
			entry.bsModern,
			entry.bsTraditional,
			...entry.variantsModern,
			...entry.variantsTraditional
		];

		if (!exact && candidates.some((c) => normalize(c) === norm)) {
			exact = entry;
		}

		const entryTokens = new Set(
			candidates
				.map(normalize)
				.join(' ')
				.split(' ')
				.filter((t) => t.length > 2)
		);

		let overlap = 0;
		for (const t of tokens) {
			if (entryTokens.has(t)) overlap += 1;
		}
		if (overlap > 0) {
			scored.push({ entry, score: overlap });
		}
	}

	scored.sort((a, b) => b.score - a.score);
	const related = scored.slice(0, 5).map((s) => s.entry);
	return { exact, related };
}

function buildSystemPrompt(
	direction: TranslationDirection,
	style: DialectStyle,
	examples: EntryRow[]
): string {
	const exampleLines = examples
		.slice(0, 6)
		.map(
			(e) =>
				`- DE: "${e.de}" | Modernes Baslerdütsch: "${e.bsModern}" | Traditionelles Baseldytsch: "${e.bsTraditional}"`
		)
		.join('\n');

	const styleRules =
		style === 'traditional'
			? `Zielvariante: TRADITIONELLES BASELDYTSCH (klassisches Stadtbasel):
- Konsequente Entrundung: ü → y/i (z. B. Baseldytsch, hyt, fyr, Hyyser), ö → e (z. B. scheen, greeßer), eu/äu → ai/ei.
- Typisch niederalemannischer k-Anlaut statt ch- (z. B. Kind, Kunnsch, Kuchi statt Chind, Chunsch, Chuchi).
- Klassischer Basler Wortschatz und gedehnte Vokale (z. B. danggscheen, Oobe, goot, nit, kai/ghai, ych/i).
- Kein Zürcher oder Berner Einheits-Schwiizerdütsch.`
			: `Zielvariante: MODERNES BASLERDÜTSCH (heutige Alltagssprache in Basel):
- Natürliche, lockere Basler Umgangssprache von heute (z. B. Baslerdütsch, hüt, für, Merci, goht, nid/nit).
- Keine übertriebene künstliche Archaik, aber klar baslerisch geprägt (nicht Zürcher/Berner Dialekt).`;

	const task =
		direction === 'de-to-bs'
			? `Übersetze den gegebenen hochdeutschen Text ins Baseldeutsche.\n${styleRules}`
			: `Übersetze den gegebenen baseldeutschen Text (modernes Baslerdütsch oder traditionelles Baseldytsch) in natürliches Schweizer Standarddeutsch (ohne ß, immer ss).`;

	return `Du bist die Übersetzungs-Engine von Bebbisch.ch, einer offenen Community-Plattform für Basler Mundart.
${task}

Geprüfte Community-Beispiele als Stil-Referenz:
${exampleLines || '(noch keine passenden Beispiele)'}

Antworte ausschliesslich als valides JSON-Objekt mit genau diesen Schlüsseln:
{
  "translation": "Hauptübersetzung",
  "otherStyleTranslation": "Bei DE→BS: die jeweils andere Basler Variante (Modern bzw. Traditionell). Bei BS→DE: leerer String",
  "grammarNotes": "Kurzer, hilfreicher Hinweis zu Basler Lautung, Wortschatz oder Grammatik (1-2 Sätze auf Deutsch)"
}`;
}

/**
 * Lightweight deterministic fallback when no LLM API key is configured yet.
 * Transparently demonstrates Basel dialect rules so the UI is useful out-of-the-box.
 */
function ruleBasedFallback(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle
): { translation: string; otherStyleTranslation?: string; grammarNotes: string } {
	if (direction === 'bs-to-de') {
		return {
			translation: text,
			grammarNotes:
				'Noch kein Community-Treffer und keine Server-KI konfiguriert. Aktiviere oben den «Im-Browser»-Modus (WebGPU/WASM) oder hinterlege einen API-Key (z. B. Apertus) in /app/data/env.'
		};
	}

	const replacementsModern: Array<[RegExp, string]> = [
		[/\bGuten Tag\b/gi, 'Sali'],
		[/\bHallo\b/gi, 'Sali'],
		[/\bDanke\b/gi, 'Merci'],
		[/\bVielen Dank\b/gi, 'Merci vilmol'],
		[/\bheute\b/gi, 'hüt'],
		[/\bnicht\b/gi, 'nid'],
		[/\bkein\b/gi, 'kei'],
		[/\bkeine\b/gi, 'kei'],
		[/\bRhein\b/gi, 'Rhy'],
		[/\bBaseldeutsch\b/gi, 'Baslerdütsch'],
		[/\bgehen\b/gi, 'goh'],
		[/\bgeht\b/gi, 'goht'],
		[/\bist\b/gi, 'isch'],
		[/\bund\b/gi, 'und'],
		[/\bfür\b/gi, 'für'],
		[/\bich\b/gi, 'ich']
	];

	const replacementsTraditional: Array<[RegExp, string]> = [
		[/\bGuten Tag\b/gi, 'Sali'],
		[/\bHallo\b/gi, 'Sali'],
		[/\bVielen Dank\b/gi, 'Danggscheen vyylmol'],
		[/\bDanke\b/gi, 'Danggscheen'],
		[/\bheute\b/gi, 'hyt'],
		[/\bnicht\b/gi, 'nit'],
		[/\bkein\b/gi, 'kai'],
		[/\bkeine\b/gi, 'kai'],
		[/\bRhein\b/gi, 'Rhy'],
		[/\bBaseldeutsch\b/gi, 'Baseldytsch'],
		[/\bKind\b/gi, 'Kind'],
		[/\bAbend\b/gi, 'Oobe'],
		[/\bgeht\b/gi, 'goot'],
		[/\bist\b/gi, 'isch'],
		[/\bfür\b/gi, 'fyr'],
		[/\bich\b/gi, 'ych'],
		[/ü/g, 'y'],
		[/Ü/g, 'Y'],
		[/ö/g, 'e'],
		[/Ö/g, 'E']
	];

	const applyRules = (input: string, rules: Array<[RegExp, string]>) => {
		let out = input;
		for (const [pattern, repl] of rules) {
			out = out.replace(pattern, repl);
		}
		return out;
	};

	const modern = applyRules(text, replacementsModern);
	const traditional = applyRules(text, replacementsTraditional);

	return {
		translation: style === 'traditional' ? traditional : modern,
		otherStyleTranslation: style === 'traditional' ? modern : traditional,
		grammarNotes:
			'Vorschau über einfache Basisregeln (noch kein Server-LLM-Key in /app/data/env hinterlegt). Nutze den «Im-Browser»-Modus für lokale KI oder reiche den Satz direkt als Community-Beitrag ein!'
	};
}

export async function translateOnServer(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle
): Promise<TranslationResult> {
	const entries = await listEntries(undefined, 100);
	const { exact, related } = findBestMatches(text, entries);

	// 1. Exact Community Glossary Match
	if (exact) {
		const translation =
			direction === 'bs-to-de'
				? exact.de
				: style === 'traditional'
					? exact.bsTraditional
					: exact.bsModern;

		const otherStyleTranslation =
			direction === 'de-to-bs'
				? style === 'traditional'
					? exact.bsModern
					: exact.bsTraditional
				: undefined;

		return {
			translation,
			otherStyleTranslation,
			grammarNotes:
				exact.notes || 'Geprüfter Eintrag direkt aus dem offenen Bebbisch.ch Community-Glossar.',
			source: 'community-exact',
			matchedEntryId: exact.id,
			relatedEntries: related.filter((e) => e.id !== exact.id)
		};
	}

	// 2. OpenAI-compatible Server LLM (e.g. Apertus via Infomaniak / Swiss AI / Ollama)
	const apiUrl = process.env.LLM_API_URL;
	const apiKey = process.env.LLM_API_KEY;
	const model = process.env.LLM_MODEL ?? 'swiss-ai/apertus-70b-instruct';

	if (apiUrl && apiKey) {
		const endpoint = apiUrl.endsWith('/chat/completions')
			? apiUrl
			: `${apiUrl.replace(/\/$/, '')}/chat/completions`;

		const systemPrompt = buildSystemPrompt(
			direction,
			style,
			related.length > 0 ? related : entries.slice(0, 5)
		);

		try {
			const response = await fetch(endpoint, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${apiKey}`
				},
				body: JSON.stringify({
					model,
					temperature: 0.2,
					response_format: { type: 'json_object' },
					messages: [
						{ role: 'system', content: systemPrompt },
						{ role: 'user', content: text }
					]
				})
			});

			if (response.ok) {
				const data = await response.json();
				const rawContent: string = data?.choices?.[0]?.message?.content ?? '';
				try {
					const parsed = JSON.parse(rawContent);
					return {
						translation: String(parsed.translation ?? rawContent).trim(),
						otherStyleTranslation: parsed.otherStyleTranslation
							? String(parsed.otherStyleTranslation).trim()
							: undefined,
						grammarNotes: String(parsed.grammarNotes ?? '').trim(),
						source: 'server-llm',
						modelName: model,
						relatedEntries: related
					};
				} catch {
					return {
						translation: rawContent.trim(),
						grammarNotes: 'Automatisch übersetzt via Open-Weight-Sprachmodell.',
						source: 'server-llm',
						modelName: model,
						relatedEntries: related
					};
				}
			}
		} catch (err) {
			console.error('Server LLM call failed, falling back to rules:', err);
		}
	}

	// 3. Transparent Rule/Glossary Fallback
	const fallback = ruleBasedFallback(text, direction, style);
	return {
		...fallback,
		source: 'glossary-fallback',
		relatedEntries: related
	};
}
