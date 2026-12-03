import type { EntryRow } from './db/schema';
import { findRelevantEntries } from './db';
import {
	checkBsToDeOutput,
	checkDialectOutput,
	formatBsToDeRetryInstruction,
	formatDialectRetryInstruction,
	type DialectStyle
} from '$lib/shared/dialectCheck';
import { analyzeBaselLinguistics, convertBaselStyle } from '$lib/shared/baselLinguistics';
import { normalizeAlemannicPhonetic, normalizeLookupText } from '$lib/shared/alemannicPhonetics';
import { detectDirectionHint, type DirectionHint } from '$lib/shared/liveTranslate';
import {
	getLocalOnnxConfig,
	isLocalOnnxConfigured,
	translateWithLocalOnnx
} from './localOnnxTranslator';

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

function escapeRegExp(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function preserveCase(source: string, target: string): string {
	if (!source || !target) return target;
	if (source === source.toUpperCase() && source.length > 1) {
		return target.toUpperCase();
	}
	const first = source[0];
	if (first === first.toUpperCase() && first !== first.toLowerCase()) {
		return target[0].toUpperCase() + target.slice(1);
	}
	return target[0].toLowerCase() + target.slice(1);
}

export function buildSystemPrompt(
	direction: TranslationDirection,
	style: DialectStyle,
	glossaryWords: EntryRow[],
	examplePhrases: EntryRow[]
): string {
	const glossaryLines = glossaryWords
		.slice(0, 16)
		.map((w) =>
			direction === 'bs-to-de'
				? `- «${w.bsModern}»${w.bsTraditional !== w.bsModern ? ` / «${w.bsTraditional}»` : ''} → ${w.de}${w.notes ? ` (${w.notes.slice(0, 90)})` : ''}`
				: `- ${w.de} → Modern: «${w.bsModern}» | Traditionell: «${w.bsTraditional}»${w.notes ? ` (${w.notes.slice(0, 90)})` : ''}`
		)
		.join('\n');

	const exampleLines = examplePhrases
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
- Basler Morphologie: Negation «nit» (nie «nid» oder «nöd»!), «kai/ghai» (nie «kei»!), «nyt», Pronomen durchgehend «ych» (nie im Satz zu «ich» wechseln!), Verbformen «ych ha, du hesch, är het, myr/ihr/si hän» (nie «händ»!), «myr/ihr/si sinn», «myr geen» (nie «myr go»!), «syy/gsyy», «gää» (geben/gegeben, nie «gäge»!), «saage/gsait», «goot» (nie «gaht»!).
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

	const bsToDeRules = `Übersetze den gegebenen baseldeutschen Text (modernes Baseldütsch oder traditionelles Baseldytsch) sinngemäss, präzise und grammatisch treu in klares, allgemeines Hochdeutsch (Standarddeutsch, mit «ss» statt «ß»).

Wichtige Regeln für BS → DE (unbedingt einhalten!):
- Übersetze auch typisch schweizerdeutsche bzw. helvetische Alltagswörter konsequent ins allgemeine Hochdeutsch — übernimm sie NIEMALS unübersetzt aus dem Dialekt:
  • «Velo / Veelo» → «Fahrrad», «Dram» → «Strassenbahn», «Billett» → «Fahrkarte», «Trottoir» → «Gehsteig / Bürgersteig»
  • «Zmittag / Zmiddaag» → «Mittagessen», «Znacht» → «Abendessen», «Zmorge» → «Frühstück», «Glace» → «Eis»
  • «Häärdepfel / Härdöpfel» → «Kartoffeln», «Angge / Anke» → «Butter», «Baaräbli» → «Regenschirm», «Sackmesser» → «Taschenmesser»
  • «poschte» → «einkaufen», «schaffe» → «arbeiten», «luege» → «schauen», «briegge» → «weinen», «zyygle / zügle» → «umziehen»
  • Wenn unten in den verbindlichen Glossar-Begriffen eine hochdeutsche Entsprechung steht (z. B. «Velo» → Fahrrad), MUSS diese hochdeutsche Form zwingend verwendet werden.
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
  "otherStyleTranslation": "Bei DE→BS: die jeweils andere Basler Variante (Modern bzw. Traditionell). Bei BS→DE: leerer String",
  "variants": ["Optionale 1–2 gebräuchliche Basler Wort- oder Schreibvarianten, sonst leeres Array"],
  "grammarNotes": "1 kurzer, fachlich korrekter Satz zu tatsächlich im Eingabetext vorkommenden Basler Wörtern oder Formen. Erfinde NIEMALS Wörter oder Regeln, die nicht im Text stehen."
}`;
}

/**
 * Bidirectional glossary + rule-based fallback when no LLM API key is configured.
 * Uses live matched glossary words first, then clean Basel morphological/phonological rules.
 */
function ruleBasedFallback(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle,
	glossaryWords: EntryRow[]
): { translation: string; otherStyleTranslation?: string; grammarNotes: string } {
	if (direction === 'bs-to-de') {
		let out = text;
		const replacements: Array<[string, string]> = [];

		for (const w of glossaryWords) {
			const forms = [
				w.bsTraditional,
				w.bsModern,
				...w.variantsTraditional,
				...w.variantsModern
			].filter((f) => f && f.length >= 2);
			for (const f of forms) {
				replacements.push([f, w.de]);
			}
		}

		// Essential Basel function words & spoken contractions (Klisis) for BS -> DE fallback
		const baseBsToDe: Array<[string, string]> = [
			['danggscheen vyylmol', 'vielen Dank'],
			['merci vilmol', 'vielen Dank'],
			['mol fürs erschte', 'mal fürs Erste'],
			['fürs erschte', 'fürs Erste'],
			['fyrs eerschte', 'fürs Erste'],
			['danggscheen', 'danke'],
			['baseldytsch', 'Baseldeutsch'],
			['baseldütsch', 'Baseldeutsch'],
			['baslerdütsch', 'Baseldeutsch'],
			['bürofänschter', 'Bürofenster'],
			['fänschter', 'Fenster'],
			['häärdepfel', 'Kartoffeln'],
			['härdöpfel', 'Kartoffeln'],
			['baaräbli', 'Regenschirm'],
			['blaggedde', 'Plakette'],
			['nomidaag', 'Nachmittag'],
			['noomidaag', 'Nachmittag'],
			['wuchenänd', 'Wochenende'],
			['yygstellt', 'eingestellt'],
			['ygstellt', 'eingestellt'],
			['igstellt', 'eingestellt'],
			['sprütze', 'spritzen'],
			['geschter', 'gestern'],
			['friener', 'früher'],
			['früener', 'früher'],
			['solang', 'solange'],
			['scheen', 'schön'],
			['dringge', 'trinken'],
			['poschte', 'einkaufen'],
			['schaffe', 'arbeiten'],
			['briegge', 'weinen'],
			['kunnsch', 'kommst'],
			['chunsch', 'kommst'],
			['bi euch', 'bei euch'],
			['byy aich', 'bei euch'],
			['hanis', 'habe ich es'],
			['hani', 'habe ich'],
			['heschs', 'hast du es'],
			['hets', 'hat es'],
			['bini', 'bin ich'],
			['ischs', 'ist es'],
			['gits', 'gibt es'],
			['chani', 'kann ich'],
			['muessi', 'muss ich'],
			['wotti', 'will ich'],
			['woni', 'als ich'],
			['ases', 'dass es'],
			['dasses', 'dass es'],
			['sott', 'sollte'],
			['sött', 'sollte'],
			['sett', 'sollte'],
			['längt', 'reicht'],
			['gsyy', 'gewesen'],
			['gsii', 'gewesen'],
			['goot', 'geht'],
			['goht', 'geht'],
			['isch', 'ist'],
			['hän', 'haben'],
			['hesch', 'hast'],
			['het', 'hat'],
			['eppis', 'etwas'],
			['öppis', 'etwas'],
			['öbbis', 'etwas'],
			['ebbis', 'etwas'],
			['epper', 'jemand'],
			['öpper', 'jemand'],
			['niemer', 'niemand'],
			['numme', 'nur'],
			['hyt', 'heute'],
			['hüt', 'heute'],
			['morn', 'morgen'],
			['oobe', 'Abend'],
			['obe', 'Abend'],
			['daag', 'Tag'],
			['dram', 'Tram'],
			['velo', 'Fahrrad'],
			['anke', 'Butter'],
			['angge', 'Butter'],
			['kuchi', 'Küche'],
			['chuchi', 'Küche'],
			['kääs', 'Käse'],
			['chääs', 'Käse'],
			['glai', 'klein'],
			['chlai', 'klein'],
			['luege', 'schauen'],
			['nit', 'nicht'],
			['nid', 'nicht'],
			['nyt', 'nichts'],
			['nüt', 'nichts'],
			['kai', 'kein'],
			['ghai', 'kein'],
			['kei', 'kein'],
			['fyr', 'für'],
			['yyber', 'über'],
			['ych', 'ich'],
			['myr', 'wir'],
			['mir', 'wir'],
			['sali', 'hallo'],
			['adee', 'auf Wiedersehen'],
			['ade', 'tschüss'],
			['rhy', 'Rhein']
		];

		replacements.push(...baseBsToDe);
		replacements.sort((a, b) => b[0].length - a[0].length);

		const applied = new Set<string>();
		for (const [src, dst] of replacements) {
			const key = src.toLowerCase();
			if (applied.has(key)) continue;
			applied.add(key);
			const re = new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu');
			out = out.replace(re, (m) => preserveCase(m, dst));
		}

		const analysis = analyzeBaselLinguistics({
			sourceText: text,
			targetText: out,
			direction,
			style,
			matchedGlossary: glossaryWords
		});

		return {
			translation: out,
			grammarNotes: analysis.grammarNote
				? `${analysis.grammarNote} (Wörterbuch & Basisregeln)`
				: 'Aus Wörterbuch & Basisregeln übersetzt. Für freie Sätze «Lokal» aktivieren oder Variante vorschlagen.'
		};
	}

	// DE -> BS: combine live matched glossary entries with curated Basel rules
	const buildRules = (targetStyle: DialectStyle): Array<[RegExp, string]> => {
		const rules: Array<[RegExp, string]> = [];

		// 1. Live matched glossary words (longest first)
		const sortedGlossary = [...glossaryWords].sort((a, b) => b.de.length - a.de.length);
		for (const w of sortedGlossary) {
			const target = targetStyle === 'traditional' ? w.bsTraditional : w.bsModern;
			if (!w.de || !target) continue;
			rules.push([
				new RegExp(`(?<![\\p{L}])${escapeRegExp(w.de)}(?![\\p{L}])`, 'giu'),
				target
			]);
		}

		// 2. Core function words & common everyday forms
		const corePairs: Array<[string, string]> =
			targetStyle === 'traditional'
				? [
						['Guten Morgen', 'Guete Morge'],
						['Guten Abend', 'Guete Oobe'],
						['Guten Tag', 'Sali'],
						['Auf Wiedersehen', 'Adee'],
						['Vielen Dank', 'Danggscheen vyylmol'],
						['Entschuldigung', 'Exgysee'],
						['Baseldeutsch', 'Baseldytsch'],
						['Kleinbasel', 'Glaibasel'],
						['Wochenende', 'Wuchenänd'],
						['Nachmittag', 'Noomidaag'],
						['Kartoffeln', 'Häärdepfel'],
						['Kartoffel', 'Häärdepfel'],
						['Regenschirm', 'Baaräbli'],
						['Strassenbahn', 'Dram'],
						['Straßenbahn', 'Dram'],
						['wir haben', 'myr hän'],
						['wir sind', 'myr sinn'],
						['wir gehen', 'myr geen'],
						['wir müssen', 'myr mien'],
						['wir können', 'myr kenne'],
						['kommst du', 'kunnsch'],
						['hast du', 'hesch'],
						['bist du', 'bisch'],
						['ich bin', 'ych bi'],
						['ich habe', 'ych ha'],
						['ich gehe', 'ych gang'],
						['ich spreche', 'ych reed'],
						['ich weiss', 'ych waiss'],
						['ich weiß', 'ych waiss'],
						['danke', 'danggscheen'],
						['hallo', 'sali'],
						['heute', 'hyt'],
						['morgen', 'morn'],
						['gestern', 'geschter'],
						['nicht', 'nit'],
						['nichts', 'nyt'],
						['keinen', 'kai'],
						['keine', 'kai'],
						['kein', 'kai'],
						['etwas', 'eppis'],
						['jemand', 'epper'],
						['niemand', 'niemer'],
						['warum', 'worumm'],
						['weil', 'wyyl'],
						['nur', 'numme'],
						['viel', 'vyyl'],
						['immer', 'alewyyl'],
						['Abend', 'Oobe'],
						['Tag', 'Daag'],
						['Jahr', 'Joor'],
						['Jahre', 'Joor'],
						['Jahren', 'Joor'],
						['Zeit', 'Zytt'],
						['Woche', 'Wuche'],
						['Rhein', 'Rhy'],
						['Kind', 'Kind'],
						['Kinder', 'Kinder'],
						['Küche', 'Kuchi'],
						['Käse', 'Kääs'],
						['Butter', 'Angge'],
						['Fahrrad', 'Veelo'],
						['Treppe', 'Stääge'],
						['Brücke', 'Brugg'],
						['Tisch', 'Disch'],
						['Tür', 'Dyyr'],
						['Häuser', 'Hyyser'],
						['Leute', 'Lyt'],
						['Gemüse', 'Gmies'],
						['schön', 'scheen'],
						['grün', 'grien'],
						['klein', 'glai'],
						['kalt', 'kalt'],
						['müde', 'mied'],
						['teuer', 'dyyr'],
						['spät', 'spoot'],
						['früher', 'friener'],
						['einkaufen', 'poschte'],
						['arbeiten', 'schaffe'],
						['schauen', 'luege'],
						['trinken', 'dringge'],
						['weinen', 'briegge'],
						['gehen', 'goo'],
						['geht', 'goot'],
						['gegangen', 'gange'],
						['stehen', 'stoo'],
						['steht', 'stoot'],
						['kommen', 'koo'],
						['kommt', 'kunnt'],
						['kommst', 'kunnsch'],
						['gegeben', 'gää'],
						['kann', 'kaa'],
						['Stück', 'Stigg'],
						['Riehen', 'Rieche'],
						['haben', 'hän'],
						['ist', 'isch'],
						['sind', 'sinn'],
						['hat', 'het'],
						['hast', 'hesch'],
						['für', 'fyr'],
						['über', 'yyber'],
						['ich', 'ych'],
						['wir', 'myr']
					]
				: [
						['Guten Morgen', 'Guete Morge'],
						['Guten Abend', 'Guete Obe'],
						['Guten Tag', 'Sali'],
						['Auf Wiedersehen', 'Ade'],
						['Vielen Dank', 'Merci vilmol'],
						['Entschuldigung', 'Äxgüsi'],
						['Baseldeutsch', 'Baseldütsch'],
						['Kleinbasel', 'Chleibasel'],
						['Wochenende', 'Wuchenänd'],
						['Nachmittag', 'Nomidaag'],
						['Kartoffeln', 'Härdöpfel'],
						['Kartoffel', 'Härdöpfel'],
						['Strassenbahn', 'Dram'],
						['Straßenbahn', 'Dram'],
						['wir haben', 'mir hän'],
						['wir sind', 'mir sinn'],
						['wir gehen', 'mir gön'],
						['wir müssen', 'mir müen'],
						['wir können', 'mir chönne'],
						['kommst du', 'chunsch'],
						['hast du', 'hesch'],
						['bist du', 'bisch'],
						['ich bin', 'ich bi'],
						['ich habe', 'ich ha'],
						['ich gehe', 'ich gang'],
						['ich spreche', 'ich red'],
						['danke', 'merci'],
						['hallo', 'sali'],
						['heute', 'hüt'],
						['morgen', 'morn'],
						['gestern', 'geschter'],
						['nicht', 'nid'],
						['nichts', 'nüt'],
						['keinen', 'kei'],
						['keine', 'kei'],
						['kein', 'kei'],
						['etwas', 'öppis'],
						['jemand', 'öpper'],
						['niemand', 'niemer'],
						['warum', 'wieso'],
						['weil', 'wil'],
						['viel', 'vil'],
						['Abend', 'Obe'],
						['Tag', 'Daag'],
						['Jahr', 'Johr'],
						['Jahre', 'Johr'],
						['Jahren', 'Johr'],
						['Zeit', 'Zyt'],
						['Woche', 'Wuche'],
						['Rhein', 'Rhy'],
						['Riehen', 'Rieche'],
						['Stück', 'Stuck'],
						['Kind', 'Chind'],
						['Kinder', 'Chinder'],
						['Küche', 'Chuchi'],
						['Käse', 'Chääs'],
						['Butter', 'Anke'],
						['Fahrrad', 'Velo'],
						['Treppe', 'Stääge'],
						['Brücke', 'Brugg'],
						['Häuser', 'Hüüser'],
						['Leute', 'Lüt'],
						['Gemüse', 'Gmües'],
						['grün', 'grüen'],
						['klein', 'chlai'],
						['kalt', 'chalt'],
						['müde', 'müed'],
						['teuer', 'tüür'],
						['spät', 'spot'],
						['früher', 'früener'],
						['einkaufen', 'poschte'],
						['arbeiten', 'schaffe'],
						['schauen', 'luege'],
						['weinen', 'briegge'],
						['gehen', 'goh'],
						['geht', 'goht'],
						['gegangen', 'gange'],
						['stehen', 'stoh'],
						['steht', 'stoht'],
						['kommen', 'cho'],
						['kommt', 'chunnt'],
						['kommst', 'chunsch'],
						['gegeben', 'gäh'],
						['kann', 'cha'],
						['haben', 'hän'],
						['sind', 'sinn'],
						['ist', 'isch'],
						['hat', 'het'],
						['hast', 'hesch'],
						['wir', 'mir']
					];

		for (const [src, dst] of corePairs) {
			rules.push([
				new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu'),
				dst
			]);
		}

		return rules;
	};

	const applyWordRules = (input: string, targetStyle: DialectStyle): string => {
		let out = input.replace(/ß/g, 'ss');
		const rules = buildRules(targetStyle);
		for (const [re, repl] of rules) {
			out = out.replace(re, (match) => preserveCase(match, repl));
		}
		if (targetStyle === 'traditional') {
			// Gentle traditional Entrundung on remaining Standard German umlauts
			out = out
				.replace(/üe/g, 'ie')
				.replace(/Üe/g, 'Ie')
				.replace(/äu/g, 'ai')
				.replace(/Äu/g, 'Ai')
				.replace(/ü/g, 'y')
				.replace(/Ü/g, 'Y')
				.replace(/ö/g, 'e')
				.replace(/Ö/g, 'E');
		}
		return out;
	};

	const modern = applyWordRules(text, 'modern');
	const traditional = convertBaselStyle(applyWordRules(text, 'traditional'), 'traditional', glossaryWords);
	const translation = style === 'traditional' ? traditional : modern;
	const otherStyleTranslation = style === 'traditional' ? modern : traditional;
	const analysis = analyzeBaselLinguistics({
		sourceText: text,
		targetText: translation,
		direction,
		style,
		matchedGlossary: glossaryWords
	});

	return {
		translation,
		otherStyleTranslation,
		grammarNotes: analysis.grammarNote
			? `${analysis.grammarNote} (${glossaryWords.length > 0 ? `Wörterbuch: ${glossaryWords.length} Treffer` : 'Basisregeln'})`
			: glossaryWords.length > 0
				? `Aus Wörterbuch (${glossaryWords.length} Treffer) & Basisregeln übersetzt.`
				: 'Aus Basisregeln übersetzt. Für freie Sätze «Lokal» aktivieren oder Variante vorschlagen.'
	};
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

function matchesSourceSide(
	entry: EntryRow,
	text: string,
	direction: TranslationDirection
): boolean {
	const norm = normalizeLookupText(text);
	if (!norm) return false;
	const phonQuery = normalizeAlemannicPhonetic(norm);
	const isSingleWord = !norm.includes(' ') && norm.length >= 4 && phonQuery.length >= 4;

	const forms =
		direction === 'de-to-bs'
			? [entry.de]
			: [
					entry.bsModern,
					entry.bsTraditional,
					...(entry.variantsModern ?? []),
					...(entry.variantsTraditional ?? [])
				];

	for (const f of forms) {
		const fn = normalizeLookupText(f);
		if (!fn) continue;
		if (fn === norm) return true;
		if (isSingleWord && !fn.includes(' ') && fn.length >= 4 && normalizeAlemannicPhonetic(fn) === phonQuery) {
			return true;
		}
	}
	return false;
}

export async function translateOnServer(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle
): Promise<TranslationResult> {
	const { exact, glossaryWords, relatedPhrases } = await findRelevantEntries(text);

	// 1. Exact Community Glossary / Phrase Match (only when matching the selected source language!)
	if (exact && matchesSourceSide(exact, text, direction)) {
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

		// Merge duplicate DB entries sharing the same normalized High German term into variants
		// and omit them from the bottom "Wörter:" chip bar.
		const exactDeNorm = normalizeLookupText(exact.de);
		const duplicateEntries = glossaryWords.filter(
			(e) => e.id !== exact.id && normalizeLookupText(e.de) === exactDeNorm
		);
		const mergedModern = [...(exact.variantsModern ?? [])];
		const mergedTraditional = [...(exact.variantsTraditional ?? [])];
		for (const dup of duplicateEntries) {
			for (const v of [dup.bsModern, ...(dup.variantsModern ?? [])]) {
				if (
					v &&
					normalizeLookupText(v) !== normalizeLookupText(exact.bsModern) &&
					!mergedModern.some((m) => normalizeLookupText(m) === normalizeLookupText(v))
				) {
					mergedModern.push(v);
				}
			}
			for (const v of [dup.bsTraditional, ...(dup.variantsTraditional ?? [])]) {
				if (
					v &&
					normalizeLookupText(v) !== normalizeLookupText(exact.bsTraditional) &&
					!mergedTraditional.some((m) => normalizeLookupText(m) === normalizeLookupText(v))
				) {
					mergedTraditional.push(v);
				}
			}
		}

		const duplicateIds = new Set<number>([exact.id, ...duplicateEntries.map((d) => d.id)]);

		const attributionSuffix =
			exact.sourceName && exact.sourceName !== 'Bebbisch.ch Kuratiert' && exact.sourceName !== 'Bebbisch.ch Community'
				? ` · Quelle: ${exact.sourceName}`
				: '';

		const baseNotes =
			exact.notes ||
			analyzeBaselLinguistics({
				sourceText: text,
				targetText: translation,
				direction,
				style,
				matchedGlossary: [exact, ...glossaryWords]
			}).grammarNote;

		return {
			translation,
			otherStyleTranslation,
			variants: {
				modern: mergedModern,
				traditional: mergedTraditional
			},
			grammarNotes: baseNotes + attributionSuffix,
			source: 'community-exact',
			qualityStatus: 'verified',
			matchedEntryId: exact.id,
			matchedGlossary: glossaryWords.filter((e) => !duplicateIds.has(e.id)),
			relatedEntries: relatedPhrases.filter((e) => !duplicateIds.has(e.id))
		};
	}

	const hintPool = [...(exact ? [exact] : []), ...glossaryWords, ...relatedPhrases];
	const directionHint = detectDirectionHint(text, direction, style, hintPool) ?? undefined;

	// 2. Own Self-Hosted Local ONNX Model on CPU (zero external API dependency!)
	if (isLocalOnnxConfigured()) {
		try {
			const localRes = await translateWithLocalOnnx({ text, direction, style });
			if (localRes.translation) {
				const check =
					direction === 'de-to-bs'
						? checkDialectOutput(localRes.translation, style, text)
						: checkBsToDeOutput(localRes.translation, text, glossaryWords);
				const otherStyleTranslation =
					direction === 'de-to-bs'
						? convertBaselStyle(
								localRes.translation,
								style === 'traditional' ? 'modern' : 'traditional',
								glossaryWords
							)
						: undefined;
				const analysis = analyzeBaselLinguistics({
					sourceText: text,
					targetText: localRes.translation,
					direction,
					style,
					matchedGlossary: glossaryWords
				});

				return {
					translation: localRes.translation,
					otherStyleTranslation,
					variants: { modern: [], traditional: [] },
					grammarNotes:
						analysis.grammarNote ||
						`Eigenes Bebbisch-ONNX-Modell lokal auf Server-CPU (${localRes.arch}).`,
					source: 'server-local-onnx',
					qualityStatus: check.ok ? 'unverified' : 'uncertain',
					qualityWarnings: check.ok ? undefined : check.violations.map((v) => v.hint),
					modelName: localRes.modelName,
					directionHint,
					matchedGlossary: glossaryWords,
					relatedEntries: relatedPhrases
				};
			}
		} catch (err) {
			console.error('[bebbisch] Lokale ONNX-Inferenz fehlgeschlagen, wechsle auf Fallback:', err);
		}
	}

	// 3. Optional OpenAI-compatible Server LLM (e.g. Apertus via Infomaniak / Public AI / Ollama)
	const apiUrl = process.env.LLM_API_URL?.trim();
	const apiKey = process.env.LLM_API_KEY?.trim();
	const primaryModel = process.env.LLM_MODEL?.trim() || 'Infomaniak-AI/Apertus-1.5-70B-Instruct';
	const fallbackModel = apiUrl ? resolveFallbackModel(apiUrl, primaryModel) : null;
	const candidateModels = fallbackModel ? [primaryModel, fallbackModel] : [primaryModel];
	const llmTimeoutMs = Math.max(
		5_000,
		Math.min(60_000, Number(process.env.LLM_TIMEOUT_MS) || 20_000)
	);

	let llmFailureReason: string | null = null;

	if (apiUrl && apiKey) {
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
					'User-Agent': 'Bebbisch.ch/0.5.2 (https://bebbisch.ch)'
				},
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(llmTimeoutMs)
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
							: checkBsToDeOutput(candidate, text, glossaryWords);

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

					const otherStyleTranslation =
						direction === 'de-to-bs'
							? finalParsed.otherStyleTranslation ||
								convertBaselStyle(
									finalParsed.translation,
									style === 'traditional' ? 'modern' : 'traditional',
									glossaryWords
								)
							: undefined;

					return {
						...finalParsed,
						otherStyleTranslation,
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
					const errBody = await response.text().catch(() => '');
					llmFailureReason = `HTTP ${response.status} (${errBody.slice(0, 180) || response.statusText})`;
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
				llmFailureReason = err instanceof Error ? err.message : 'Netzwerkfehler';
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
	const fallbackCheck =
		direction === 'de-to-bs'
			? checkDialectOutput(fallback.translation, style, text)
			: checkBsToDeOutput(fallback.translation, text, glossaryWords);
	return {
		...fallback,
		variants: { modern: [], traditional: [] },
		source: 'glossary-fallback',
		qualityStatus: fallbackCheck.ok ? 'unverified' : 'uncertain',
		qualityWarnings: fallbackCheck.ok ? undefined : fallbackCheck.violations.map((v) => v.hint),
		directionHint,
		matchedGlossary: glossaryWords,
		relatedEntries: relatedPhrases
	};
}
