import type { TranslationDirection, DialectStyle, GlossaryLikeEntry } from './offlineTranslator.ts';
import { analyzeBaselLinguistics, convertBaselStyle } from './baselLinguistics.ts';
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

/**
 * Bidirectional glossary + rule-based fallback when no LLM API key is configured.
 * Uses live matched glossary words first, then clean Basel morphological/phonological rules.
 */
export function ruleBasedFallback(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle,
	glossaryWords: GlossaryLikeEntry[]
): { translation: string; grammarNotes: string } {
	if (direction === 'bs-to-de') {
		let out = text;
		const replacements: Array<[string, string]> = [];

		for (const w of glossaryWords) {
			const forms = [w.bsTraditional, w.bsModern, ...w.variantsTraditional, ...w.variantsModern].filter(
				(f) => f && f.length >= 2
			);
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
				: 'Aus Wörterbuch & Basisregeln übersetzt. Bitte Bedeutung und Grammatik prüfen.'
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
			rules.push([new RegExp(`(?<![\\p{L}])${escapeRegExp(w.de)}(?![\\p{L}])`, 'giu'), target]);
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
			rules.push([new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu'), dst]);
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

	const target = applyWordRules(text, style);
	const translation =
		style === 'traditional' ? convertBaselStyle(target, 'traditional', glossaryWords) : target;
	const analysis = analyzeBaselLinguistics({
		sourceText: text,
		targetText: translation,
		direction,
		style,
		matchedGlossary: glossaryWords
	});

	return {
		translation,

		grammarNotes: analysis.grammarNote
			? `${analysis.grammarNote} (${glossaryWords.length > 0 ? `Wörterbuch: ${glossaryWords.length} Treffer` : 'Basisregeln'})`
			: glossaryWords.length > 0
				? `Aus Wörterbuch (${glossaryWords.length} Treffer) & Basisregeln übersetzt.`
				: 'Aus Basisregeln übersetzt. Bitte Bedeutung und Grammatik prüfen.'
	};
}
