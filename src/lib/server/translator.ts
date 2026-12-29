import { assess } from '$lib/shared/quality';
import type { EntryRow } from './db/schema';
import { findRelevantEntries } from './db';
import {
	checkBsToDeOutput,
	checkDialectOutput,
	formatBsToDeRetryInstruction,
	formatDialectRetryInstruction,
	type DialectStyle
} from '$lib/shared/dialectCheck';
import { analyzeBaselLinguistics } from '$lib/shared/baselLinguistics';
import { ruleBasedFallback } from '$lib/shared/rules';
import { detectDirectionHint, type DirectionHint } from '$lib/shared/liveTranslate';
import { getLocalOnnxConfig, isLocalOnnxConfigured, translateWithLocalOnnx } from './localOnnxTranslator';

export type TranslationDirection = 'de-to-bs' | 'bs-to-de';
export type { DialectStyle, DirectionHint };

export type TranslationQualityStatus = 'verified' | 'unverified' | 'uncertain';

export interface TranslationResult {
	translation: string;
	otherStyleTranslation?: string;
	variants?: {
		modern: string[];
		traditional: string[];
	};
	grammarNotes: string;
	source: 'community-exact' | 'server-local-onnx' | 'server-llm' | 'glossary-fallback';
	qualityStatus?: TranslationQualityStatus;
	qualityWarnings?: string[];
	retried?: boolean;
	modelName?: string;
	matchedEntryId?: number;
	matchedEntry?: EntryRow;
	waitMs?: number;
	directionHint?: DirectionHint;
	matchedGlossary: EntryRow[];
	relatedEntries: EntryRow[];
}

export { getLocalOnnxConfig, isLocalOnnxConfigured };

export function isLlmConfigured(): boolean {
	return Boolean(process.env.LLM_API_URL && process.env.LLM_API_KEY);
}

/**
 * Resolves an optional fallback model for transient 5xx/429/timeout failures.
 * Uses LLM_FALLBACK_MODEL when set (set to "none" or "false" to disable).
 * For Public AI's 70B model, defaults to the 8B variant automatically.
 */
export function resolveFallbackModel(apiUrl: string, primaryModel: string): string | null {
	const envFallback = process.env.LLM_FALLBACK_MODEL?.trim();
	if (envFallback !== undefined && envFallback !== '') {
		const lower = envFallback.toLowerCase();
		if (lower === 'none' || lower === 'false' || lower === 'off') return null;
		return envFallback !== primaryModel ? envFallback : null;
	}
	if (/api\.publicai\.co/i.test(apiUrl) && primaryModel === 'swiss-ai/apertus-v1.5-70b') {
		return 'swiss-ai/apertus-v1.5-8b';
	}
	return null;
}

export function buildSystemPrompt(
	direction: TranslationDirection,
	style: DialectStyle,
	glossaryWords: EntryRow[],
	examplePhrases: EntryRow[]
): string {
	const glossaryLines = glossaryWords
		.filter((e) => e.status === 'verified')
		.slice(0, 16)
		.map((w) =>
			direction === 'bs-to-de'
				? `- «${w.bsModern}»${w.bsTraditional !== w.bsModern ? ` / «${w.bsTraditional}»` : ''} → ${w.de}${w.notes ? ` (${w.notes.slice(0, 90)})` : ''}`
				: `- ${w.de} → Modern: «${w.bsModern}» | Traditionell: «${w.bsTraditional}»${w.notes ? ` (${w.notes.slice(0, 90)})` : ''}`
		)
		.join('\n');

	const exampleLines = examplePhrases
		.filter((e) => e.status === 'verified')
		.slice(0, 6)
		.map((e) =>
			direction === 'bs-to-de'
				? `- BS (Modern): "${e.bsModern}" | BS (Trad.): "${e.bsTraditional}" → DE: "${e.de}"`
				: `- DE: "${e.de}" | Modernes Baseldütsch: "${e.bsModern}" | Traditionelles Baseldytsch: "${e.bsTraditional}"`
		)
		.join('\n');

	const styleRules =
		style === 'traditional'
			? `Zielvariante: TRADITIONELLES BASELDYTSCH (klassisches Stadtbaseldytsch):
- Konsequente Entrundung: ü → y/i (Baseldytsch, hyt, fyr, Hyyser, Lyt, Schlissel, Stigg statt Stugg), ö → e (scheen, greesser, Epfel, eppis, selle, myr geen), üe → ie (grien, friener, mied, Gmies, Brieder), eu/äu → ai (fraie, draime, kai).
- Niederalemannischer k-Anlaut statt ch-: Kind, koo, kunnsch, kunnt, kaa/ka, kenne, Kuchi, Kääs, Kopf, Kueche, kalt, kaufe, Käller (NIEMALS «cha», «cho», «chunsch», «Chind», «Chueche»!).
- Basler Konsonantenschwächung (Lenisierung): Daag, Disch, Däller, Dyyr, Dram, Brugg, dringge, Danggscheen, glai, Blaggedde, bass uff.
- Vokaldehnung in offener Tonsilbe & Rundung /aː/ → /oː/: Baasel, Oobe, goot, stoot, reed, vyyl, Joor, Hoor, Strooss, schloofe, frooge.
- Basler Morphologie: Negation bevorzugt «nit», auch «nid», kein «nöd», «kai/ghai» (nie «kei»!), «nyt», Pronomen durchgehend «ych» (nie im Satz zu «ich» wechseln!), Verbformen «ych ha, du hesch, är het, myr/ihr/si hän» (nie «händ»!), «myr/ihr/si sinn», «myr geen» (nie «myr go»!), «syy/gsyy», «gää» (geben/gegeben, nie «gäge»!), «saage/gsait», «goot» (nie «gaht»!).
- Kein Zürcher oder Berner Einheits-Schwiizerdütsch (kein «nöd», kein «gaht», kein «stah», kein «händ», kein «häsch», kein «säge», keine Berner l-Vokalisierung wie «Schueu»).`
			: `Zielvariante: MODERNES BASELDÜTSCH (heutige Alltagssprache in und um Basel):
- Natürliche, lockere Basler Umgangssprache von heute (Baseldütsch, hüt, für, Merci, goht, nid/nit, kei, nüt, Chind/Kind, Chunsch/Kunsch, Dram/Tram, Velo, poschte, luege, schaffe, briegge, Zmittag/Znacht).
- Klar baslerische Morphologie & Lautung: «nid/nit» (nie Zürcher «nöd»!), «goht/stoh» (nie «gaht/stah»!), «mir gön» (wir gehen), «du hesch» (nie «häsch»!), «mir/ihr/si hän» (nie «händ»!), «mir/ihr/si sinn» (baslerisch statt «sind»), «gäh» (geben/gegeben, nie «gäge»!), «sage/gsait» (nie Zürcher «säge»!), «sii/gsii», «öppis/öpper».
- Keine künstliche Archaik, aber eindeutig Basler Färbung (kein Züritüütsch, kein Berner l-Vokalismus wie «Schueu/Choufe»).`;

	const deToBsFidelityRules = `Wichtige Regeln für DE → BS (unbedingt einhalten!):
- Person, Numerus, Tempus, Modus und Aktiv/Passiv EXAKT beibehalten.
- Modalverben (können, müssen, dürfen, sollen, wollen), Hilfsverben im Perfekt (sein vs. haben — z. B. «wir sind gegangen» → «mir/myr sinn gange», NIEMALS «hän gange»!) und Verneinungen (nicht, kein, nichts) MÜSSEN vollständig erhalten bleiben.
- Lass nichts weg und dichte nichts hinzu.
- Einheitlichen Stil im ganzen Satz durchhalten (im Traditionellen z. B. durchgehend «ych», «nit», «kai» — niemals im selben Satz zwischen «ych» und «ich» oder «nit» und «nid» wechseln).
- Einzelwörter und regionale Eigennamen ins Baseldeutsche übertragen, sofern eine gebräuchliche Basler Form existiert (z. B. «Riehen» → «Rieche», «Marienkäfer» → «Himmelstierli / Jeesusdierli», «Johannisbeere» → «Santihanstrübeli / Santihanstryybel»).`;

	const bsToDeRules = `Übersetze den gegebenen baseldeutschen Text (modernes Baseldütsch oder traditionelles Baseldytsch) sinngemäss, präzise und grammatisch treu in klares, Schweizer Standarddeutsch (mit «ss» statt «ß»).

Wichtige Regeln für BS → DE (unbedingt einhalten!):
- Zulässig sind Schweizer Standardformen wie Velo, Trottoir, Billett, Sackmesser und Glace.
  • «Veelo» → «Velo», «Dram» → «Tram», «Zmiddaag» → «Mittagessen»
  • «Häärdepfel / Härdöpfel» → «Kartoffeln», «Angge / Anke» → «Butter», «Baaräbli» → «Regenschirm»
  • «poschte» → «einkaufen», «schaffe» → «arbeiten», «luege» → «schauen», «briegge» → «weinen», «zyygle / zügle» → «umziehen»
  • Prüfe die Bedeutung eines Glossareintrags im Satzkontext.
- Person, Numerus und Aktiv/Passiv EXAKT beibehalten! Löse alemannische Verschmelzungen (Enklise/Klisis) korrekt auf:
  • «hanis» / «han i s» = «habe ich es» (1. Person Aktiv, NIEMALS Passiv «ist es»!)
  • «hani» / «han i» = «habe ich», «heschs» = «hast du es», «hets» = «hat es», «häns» = «haben sie/wir es»
  • «bini» = «bin ich», «ischs» = «ist es», «gits» = «gibt es», «chani/kani» = «kann ich», «muessi» = «muss ich»
  • «ases» / «ass es» / «dasses» = «dass es» («ass» = Konjunktion «dass»)
  • «woni» = «als ich / wo ich»
- Modalverben und Bedeutung präzise treffen:
  • «sott» / «sött» / «sett» = «sollte» (Konjunktiv II von «sollen» — NIEMALS «darf»!)
  • «dörf» / «derf» = «darf», «muess» = «muss», «cha/ka» = «kann»
  • «längt» = «reicht / genügt», «ygstellt/igstellt» = «eingestellt», «sprütze» = «spritzen», «fürs erschte» = «fürs Erste / vorerst»
- Zahlen, Uhrzeiten & Einheiten NIEMALS verfälschen:
  • Im Schweizer Alltag bedeuten «20h», «um 20h», «am 20i», «am 8i», «am halbi sibni» UHRZEITEN («um 20 Uhr», «um 8 Uhr», «um 6:30 Uhr») — übersetze «20h» bei Zeitplänen/Tageszeiten NIEMALS als «20 Stunden»!
  • Nur wenn klar eine Dauer gemeint ist (z. B. «2 Stund lang»), übersetze als Stunden.
- Lass nichts weg und dichte nichts hinzu.`;

	const task =
		direction === 'de-to-bs'
			? `Übersetze den gegebenen hochdeutschen Text ins Baseldeutsche.\n${styleRules}\n\n${deToBsFidelityRules}`
			: bsToDeRules;

	return `Du bist die Übersetzungs-Engine von Bebbisch.ch, einer offenen Community-Plattform für Basler Mundart.
${task}

${glossaryLines ? `Verbindliche Glossar-Begriffe aus Bebbisch.ch (bevorzugt verwenden, grammatisch passend flektieren):\n${glossaryLines}\n` : ''}
Geprüfte Community-Satzbeispiele als Stil-Referenz:
${exampleLines || '(noch keine passenden Beispiele)'}

Antworte ausschliesslich als valides JSON-Objekt mit genau diesen Schlüsseln:
{
  "translation": "Hauptübersetzung",
  "variants": ["Optionale 1–2 gebräuchliche Basler Wort- oder Schreibvarianten, sonst leeres Array"],
  "grammarNotes": "1 kurzer, fachlich korrekter Satz zu tatsächlich im Eingabetext vorkommenden Basler Wörtern oder Formen. Erfinde NIEMALS Wörter oder Regeln, die nicht im Text stehen."
}`;
}

interface ParsedLlmOutput {
	translation: string;
	otherStyleTranslation?: string;
	variants?: {
		modern: string[];
		traditional: string[];
	};
	grammarNotes: string;
}

function parseLlmPayload(rawContent: string, style: DialectStyle): ParsedLlmOutput {
	// Extract JSON even if wrapped in ```json ... ``` fences or extra text
	const cleaned = rawContent
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/\s*```$/i, '')
		.trim();
	const jsonMatch = cleaned.match(/\{[\s\S]*\}/);

	try {
		const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
		const parsedVariants = Array.isArray(parsed.variants)
			? parsed.variants
					.filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0)
					.map((v: string) => v.trim())
					.slice(0, 4)
			: [];
		return {
			translation: String(parsed.translation ?? rawContent).trim(),
			otherStyleTranslation: parsed.otherStyleTranslation
				? String(parsed.otherStyleTranslation).trim()
				: undefined,
			variants:
				parsedVariants.length > 0
					? {
							modern: style === 'modern' ? parsedVariants : [],
							traditional: style === 'traditional' ? parsedVariants : []
						}
					: undefined,
			grammarNotes: String(parsed.grammarNotes ?? '').trim()
		};
	} catch {
		return {
			translation: rawContent,
			grammarNotes: ''
		};
	}
}

export async function translateOnServer(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle,
	signal?: AbortSignal
) {
	const response = await translateRaw(text, direction, style, signal);
	signal?.throwIfAborted();
	const checked = assess(
		{ text, direction, style },
		response.translation,
		response.matchedGlossary,
		response.qualityWarnings,
		response.matchedEntry
	);
	return {
		...response,
		...checked,
		modelVersion: response.modelName
			? response.modelName +
				(response.source === 'server-local-onnx' && process.env.LOCAL_ONNX_REVISION
					? '@' + process.env.LOCAL_ONNX_REVISION
					: '')
			: undefined,
		otherStyleTranslation: response.matchedEntry ? response.otherStyleTranslation : undefined
	};
}
async function translateRaw(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle,
	signal?: AbortSignal
): Promise<TranslationResult> {
	const { exact, glossaryWords, relatedPhrases } = await findRelevantEntries(text, direction, style);
	signal?.throwIfAborted();
	if (exact) {
		const translation =
			direction === 'bs-to-de' ? exact.de : style === 'modern' ? exact.bsModern : exact.bsTraditional;
		return {
			translation,
			source: 'community-exact',
			matchedEntry: exact,
			matchedEntryId: exact.id,
			otherStyleTranslation:
				direction === 'de-to-bs'
					? (style === 'modern' ? exact.bsTraditional : exact.bsModern) || undefined
					: undefined,
			variants: { modern: exact.variantsModern, traditional: exact.variantsTraditional },
			grammarNotes:
				exact.notes ||
				analyzeBaselLinguistics({
					sourceText: text,
					targetText: translation,
					direction,
					style,
					matchedGlossary: [exact]
				}).grammarNote,
			matchedGlossary: glossaryWords,
			relatedEntries: relatedPhrases
		};
	}
	const hintPool = [...(exact ? [exact] : []), ...glossaryWords, ...relatedPhrases];
	const directionHint = detectDirectionHint(text, direction, style, hintPool) ?? undefined;

	// 2. Own Self-Hosted Local ONNX Model on CPU (zero external API dependency!)
	if (isLocalOnnxConfigured()) {
		try {
			const localRes = await translateWithLocalOnnx({ text, direction, style, signal });
			if (localRes.translation) {
				const analysis = analyzeBaselLinguistics({
					sourceText: text,
					targetText: localRes.translation,
					direction,
					style,
					matchedGlossary: glossaryWords
				});

				return {
					translation: localRes.translation,
					variants: { modern: [], traditional: [] },
					grammarNotes:
						analysis.grammarNote || `Eigenes Bebbisch-ONNX-Modell lokal auf Server-CPU (${localRes.arch}).`,
					source: 'server-local-onnx',
					qualityWarnings: localRes.warnings,
					retried: localRes.retried,
					waitMs: localRes.waitMs,
					modelName: localRes.modelName,
					directionHint,
					matchedGlossary: glossaryWords,
					relatedEntries: relatedPhrases
				};
			}
		} catch (err) {
			signal?.throwIfAborted();
			console.error('[bebbisch] Lokale ONNX-Inferenz fehlgeschlagen, wechsle auf Fallback:', err);
		}
	}

	// 3. Optional OpenAI-compatible Server LLM (e.g. Apertus via Infomaniak / Public AI / Ollama)
	const apiUrl = process.env.LLM_API_URL?.trim();
	const apiKey = process.env.LLM_API_KEY?.trim();
	const primaryModel = process.env.LLM_MODEL?.trim() || 'Infomaniak-AI/Apertus-1.5-70B-Instruct';
	const fallbackModel = apiUrl ? resolveFallbackModel(apiUrl, primaryModel) : null;
	const candidateModels = fallbackModel ? [primaryModel, fallbackModel] : [primaryModel];
	const llmTimeoutMs = Math.max(5_000, Math.min(60_000, Number(process.env.LLM_TIMEOUT_MS) || 20_000));

	let llmFailureReason: string | null = null;

	if (!isLocalOnnxConfigured() && apiUrl && apiKey) {
		const endpoint = apiUrl.endsWith('/chat/completions')
			? apiUrl
			: `${apiUrl.replace(/\/$/, '')}/chat/completions`;

		const systemPrompt = buildSystemPrompt(direction, style, glossaryWords, relatedPhrases);

		type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

		const callApi = async (activeModel: string, messages: ChatMessage[], useJsonFormat: boolean) => {
			const payload: Record<string, unknown> = {
				model: activeModel,
				temperature: 0.1,
				messages
			};
			if (useJsonFormat) {
				payload.response_format = { type: 'json_object' };
			}
			return fetch(endpoint, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${apiKey}`,
					'User-Agent': 'Bebbisch.ch/0.9.0 (https://bebbisch.ch)'
				},
				body: JSON.stringify(payload),
				signal: signal
					? AbortSignal.any([signal, AbortSignal.timeout(llmTimeoutMs)])
					: AbortSignal.timeout(llmTimeoutMs)
			});
		};

		const initialMessages: ChatMessage[] = [
			{ role: 'system', content: systemPrompt },
			{ role: 'user', content: text }
		];

		for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx++) {
			const activeModel = candidateModels[modelIdx];
			const hasNextFallback = modelIdx + 1 < candidateModels.length;

			try {
				let supportsJsonFormat = true;
				let response = await callApi(activeModel, initialMessages, true);

				// Many OpenAI-compatible / vLLM / Apertus endpoints reject response_format: json_object
				if (!response.ok && (response.status === 400 || response.status === 422)) {
					const errPreview = await response.text().catch(() => '');
					console.warn(
						`LLM returned ${response.status} with response_format, retrying without it:`,
						errPreview.slice(0, 300)
					);
					supportsJsonFormat = false;
					response = await callApi(activeModel, initialMessages, false);
				}

				if (response.ok) {
					const data = await response.json();
					const rawContent: string = String(data?.choices?.[0]?.message?.content ?? '').trim();
					let finalParsed = parseLlmPayload(rawContent, style);
					let retried = false;
					let qualityWarnings: string[] = [];
					let qualityStatus: TranslationQualityStatus = 'unverified';

					const runOutputCheck = (candidate: string) =>
						direction === 'de-to-bs'
							? checkDialectOutput(candidate, style, text)
							: checkBsToDeOutput(candidate, text, glossaryWords, 'ch');

					// Post-translation rule check (DE -> BS forbidden dialect forms; BS -> DE untranslated dialect/Helvetism words) with 1 corrective retry
					if (finalParsed.translation) {
						const initialCheck = runOutputCheck(finalParsed.translation);
						if (!initialCheck.ok) {
							retried = true;
							const retryPrompt =
								direction === 'de-to-bs'
									? formatDialectRetryInstruction(initialCheck.violations)
									: formatBsToDeRetryInstruction(initialCheck.violations);
							const retryMessages: ChatMessage[] = [
								...initialMessages,
								{ role: 'assistant', content: rawContent },
								{ role: 'user', content: retryPrompt }
							];

							try {
								const retryResp = await callApi(activeModel, retryMessages, supportsJsonFormat);
								if (retryResp.ok) {
									const retryData = await retryResp.json();
									const retryRaw = String(retryData?.choices?.[0]?.message?.content ?? '').trim();
									if (retryRaw) {
										const retryParsed = parseLlmPayload(retryRaw, style);
										const retryCheck = runOutputCheck(retryParsed.translation);
										if (retryCheck.violations.length <= initialCheck.violations.length) {
											finalParsed = retryParsed;
											qualityWarnings = retryCheck.violations.map((v) => v.hint);
											qualityStatus = retryCheck.ok ? 'unverified' : 'uncertain';
										} else {
											qualityWarnings = initialCheck.violations.map((v) => v.hint);
											qualityStatus = 'uncertain';
										}
									} else {
										qualityWarnings = initialCheck.violations.map((v) => v.hint);
										qualityStatus = 'uncertain';
									}
								} else {
									qualityWarnings = initialCheck.violations.map((v) => v.hint);
									qualityStatus = 'uncertain';
								}
							} catch {
								qualityWarnings = initialCheck.violations.map((v) => v.hint);
								qualityStatus = 'uncertain';
							}
						}
					}

					const deterministicAnalysis = analyzeBaselLinguistics({
						sourceText: text,
						targetText: finalParsed.translation,
						direction,
						style,
						matchedGlossary: glossaryWords
					});

					return {
						...finalParsed,
						grammarNotes: deterministicAnalysis.grammarNote || finalParsed.grammarNotes,
						source: 'server-llm',
						qualityStatus,
						qualityWarnings: qualityWarnings.length > 0 ? qualityWarnings : undefined,
						retried,
						modelName: activeModel,
						directionHint,
						matchedGlossary: glossaryWords,
						relatedEntries: relatedPhrases
					};
				} else {
					await response.body?.cancel();
					llmFailureReason = `HTTP ${response.status}`;
					console.error(`Server LLM call to ${endpoint} (model=${activeModel}) failed:`, llmFailureReason);
					const shouldTryFallback =
						hasNextFallback && (response.status >= 500 || response.status === 429 || response.status === 404);
					if (shouldTryFallback) {
						console.warn(
							`Falling back from ${activeModel} to ${candidateModels[modelIdx + 1]} after HTTP ${response.status}`
						);
						continue;
					}
					break;
				}
			} catch (err) {
				signal?.throwIfAborted();
				llmFailureReason = 'Netzwerkfehler';
				console.error(`Server LLM call to ${endpoint} (model=${activeModel}) failed:`, err);
				if (hasNextFallback) {
					console.warn(
						`Falling back from ${activeModel} to ${candidateModels[modelIdx + 1]} after network/timeout error`
					);
					continue;
				}
				break;
			}
		}
	}

	// 3. Transparent Glossary + Rule Fallback
	const fallback = ruleBasedFallback(text, direction, style, glossaryWords);
	if (llmFailureReason) {
		fallback.grammarNotes = 'Server-KI kurzzeitig nicht erreichbar – über Wörterbuch & Basisregeln übersetzt.';
	}
	return {
		...fallback,
		variants: { modern: [], traditional: [] },
		source: 'glossary-fallback',
		qualityWarnings:
			isLocalOnnxConfigured() || llmFailureReason
				? ['Modell nicht verfügbar. Ersatzübersetzung mit Wortliste und Regeln.']
				: [],
		directionHint,
		matchedGlossary: glossaryWords,
		relatedEntries: relatedPhrases
	};
}
