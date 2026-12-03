#!/usr/bin/env node
/**
 * Bebbisch.ch – Generator für hochqualitative, alltagsnahe Baseldeutsch-Trainingsdaten (v2, CC BY-SA 4.0).
 *
 * Erzeugt grammatikalisch saubere, idiomatische Alltags-Triples (DE ↔ Modernes Baseldütsch ↔ Traditionelles Baseldytsch)
 * in den wichtigsten Alltagsregistern:
 *   1. Begrüssungen, Vorstellungen & Namen mit Schweizer Artikel (dr Patrick, d Anna)
 *   2. Höflichkeit, Smalltalk, Emotionen, Gesundheit & Familie
 *   3. Modalverben in allen Personen + Infinitiv-Konstruktionen
 *   4. Perfekt & Präteritum → Perfekt (essentiell für DE→BS)
 *   5. Fragen, Verneinungen (nid/nit, kei/kai, nüt/nyt) & Nebensätze (will, dass, wenn, ob)
 *   6. Basler Alltag: ÖV/Tram, Einkaufen/Essen, Wetter, Uhrzeiten, Wochentage, Orte in & um Basel
 *   7. Klisis & Kontraktionen (hanis, woni, ases, heschs, gischmers, sott, längt) + Helvetismus-freies BS→DE
 *
 * Qualitäts- & Leakage-Garantie:
 *   - Jedes einzelne Triple durchläuft `overlapsHoldout` gegen alle 100 Held-Out-Eval-Sätze (0 % Leakage)
 *   - Jedes einzelne Triple durchläuft `validateTrainingTriple` (0 dialectCheck-Verstösse, 0 Helvetismen in DE, 0 PII)
 *
 * Verwendung:
 *   node scripts/generate-everyday-corpus.mjs
 *   npm run data:build-corpus
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	buildHoldoutKeySet,
	overlapsHoldout,
	validateTrainingTriple
} from '../src/lib/shared/trainingData.ts';
import { normalizeLookupText } from '../src/lib/shared/alemannicPhonetics.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const OUT_FILE = path.join(DATA_DIR, 'training/synthetic/everyday-basel-v2.jsonl');

async function readJsonl(absPath) {
	const raw = await fs.readFile(absPath, 'utf8');
	return raw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => JSON.parse(l));
}

function cap(s) {
	return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const rawCandidates = [];
function add(de, mod, trad, tags = []) {
	rawCandidates.push({
		de: de.trim().replace(/\s+/g, ' ').replace(/ß/g, 'ss'),
		bs_modern: mod.trim().replace(/\s+/g, ' '),
		bs_traditional: trad.trim().replace(/\s+/g, ' '),
		grammar_tags: tags
	});
}

// ============================================================================
// 1. Handkuratierte Alltags-, Begrüssungs-, Vorstellungs- & Klisis-Gold-Sätze
// ============================================================================
const HANDCRAFTED_EVERYDAY = [
	// Begrüssungen & Vorstellungen (mit & ohne Komma, Namen mit dr/d)
	['Hallo ich bin Patrick', 'Sali ich bi dr Patrick', 'Sali ych bi dr Patrick'],
	['Hallo, ich bin Patrick.', 'Sali, ich bi dr Patrick.', 'Sali, ych bi dr Patrick.'],
	['Hallo zusammen!', 'Sali zämme!', 'Sali zämme!'],
	['Hallo zusammen, wie geht es euch?', 'Sali zämme, wie gohts euch?', 'Sali zämme, wie goots eych?'],
	['Hallo, wie geht es dir?', 'Sali, wie gohts dir?', 'Sali, wie goots dyr?'],
	['Hallo, wie geht es Ihnen?', 'Grüezi, wie gohts Ihne?', 'Griezi, wie goots Yyne?'],
	['Guten Tag, wie geht es Ihnen?', 'Grüezi, wie gohts Ihne?', 'Guete Daag, wie goots Yyne?'],
	['Guten Morgen allerseits!', 'Guete Morge zämme!', 'Guete Morge zämme!'],
	['Guten Morgen, hast du gut geschlafen?', 'Guete Morge, hesch guet gschlofe?', 'Guete Morge, hesch guet gschloofe?'],
	['Guten Abend zusammen!', 'Guete Obe zämme!', 'Gueten Oobe zämme!'],
	['Gute Nacht, schlaf gut!', 'Guet Nacht, schlof guet!', 'Guet Nacht, schloof guet!'],
	['Mir geht es gut, danke, und dir?', 'Mir gohts guet, merci, und dir?', 'Myr goots guet, dangge, und dyr?'],
	['Mir geht es sehr gut, danke der Nachfrage.', 'Mir gohts sehr guet, merci fürs Nochefroge.', 'Myr goots seer guet, dangge fyrs Noochefrooge.'],
	['Mir geht es heute nicht so gut.', 'Mir gohts hüt nid so guet.', 'Myr goots hyt nit so guet.'],
	['Es geht mir schon viel besser.', 'Es goht mer scho viel besser.', 'Es goot myr scho vyl besser.'],
	['Wie heisst du?', 'Wie haissisch du?', 'Wie haissisch du?'],
	['Wie heissen Sie?', 'Wie haisse Si?', 'Wie haisse Syy?'],
	['Freut mich, dich kennenzulernen.', 'Freut mi, di kennezlehre.', 'Frait mi, di kennezleere.'],
	['Schön, dich wiederzusehen!', 'Schön, di wieder z gseh!', 'Scheen, di wyder z gsee!'],
	['Wir haben uns schon lange nicht mehr gesehen.', 'Mir hän üs scho lang nümm gseh.', 'Myr hän yys scho lang nimm gsee.'],
	['Woher kommst du?', 'Woher chunsch du?', 'Wohäär kunnsch du?'],
	['Wo wohnst du?', 'Wo wohnsch du?', 'Wo woonsch du?'],
	['Was machst du beruflich?', 'Was schaffsch du?', 'Was schaffsch du?'],
	['Ich arbeite in der Stadt Basel.', 'Ich schaff in dr Stadt Basel.', 'Ych schaff in dr Stadt Basel.'],
	['Ich wohne seit fünf Jahren in Basel.', 'Ich wohn sit füf Johr z Basel.', 'Ych woon syt fyf Joor z Basel.'],
	['Bis später!', 'Bis spöter!', 'Bis speeter!'],
	['Bis bald!', 'Bis bald!', 'Bis glyy!'],
	['Bis nächste Woche!', 'Bis nöchscht Wuche!', 'Bis neegscht Wuche!'],
	['Auf Wiedersehen und einen schönen Tag noch!', 'Uf Widerluege und no e schöne Tag!', 'Uff Widerluege und no e scheene Daag!'],
	['Tschüss, mach es gut!', 'Tschüss, machs guet!', 'Adie, machs guet!'],
	['Schönes Wochenende!', 'Schöns Wuchenänd!', 'Scheens Wuchenänd!'],
	['Schönen Feierabend!', 'Schöne Fiirobe!', 'Scheene Fyyroobe!'],
	['Vielen Dank für alles!', 'Merci vielmol für alles!', 'Dangge vylmool fyr alles!'],
	['Gern geschehen!', 'Gärn gscheh!', 'Gäärn gschee!'],
	['Kein Problem, mache ich gerne.', 'Kei Problem, machi gärn.', 'Kai Problem, machi gäärn.'],
	['Entschuldigung, ich habe eine Frage.', 'Entschuldigung, ich ha e Frog.', 'Exgysee, ych ha e Froog.'],
	['Es tut mir wirklich leid.', 'Es duet mer würklig laid.', 'Es duet myr wirklig laid.'],
	['Das macht überhaupt nichts.', 'Das macht überhaupt nüt.', 'Daas macht yberhaupt nyt.'],
	['Herzlichen Glückwunsch zum Geburtstag!', 'Alles Gueti zum Geburtstag!', 'Alles Gueti zum Geburtsdaag!'],
	['Gute Besserung!', 'Gueti Besserig!', 'Gueti Besserig!'],
	['Guten Appetit!', 'En Guete!', 'E Guete!'],
	['Prost, auf uns!', 'Proscht, uf üs!', 'Proscht, uff yys!'],
	['Viel Erfolg morgen!', 'Viel Erfolg morn!', 'Vyl Erfolg moorn!'],
	['Viel Spass heute Abend!', 'Viel Spass hüt z Obe!', 'Vyl Spass hyt z Oobe!'],

	// Alltag, Arbeit, Technik, Schule, Freizeit
	['Hast du heute Abend schon etwas vor?', 'Hesch hüt z Obe scho öppis vor?', 'Hesch hyt z Oobe scho eppis voor?'],
	['Wollen wir zusammen einen Kaffee trinken gehen?', 'Wän mir zämme e Kafi go trinke?', 'Wänn myr zämme e Kafi go dringge?'],
	['Ich bin in zehn Minuten da.', 'Ich bi in zäh Minute do.', 'Ych bi in zää Minuute doo.'],
	['Ich habe mich leider etwas verspätet.', 'Ich ha mi leider chli verspötet.', 'Ych ha mi laider glai verspeetet.'],
	['Der Zug hatte zehn Minuten Verspätung.', 'Dr Zug het zäh Minute Verspötig gha.', 'Dr Zuug het zää Minuute Verspeetig ghaa.'],
	['Wann fährt der nächste Zug nach Zürich?', 'Wenn fahrt dr nöchscht Zug uf Züri?', 'Wenn faart dr neegscht Zuug uff Zyri?'],
	['Wo ist die nächste Tramhaltestelle?', 'Wo isch die nöchscht Tramhaltestell?', 'Wo isch die neegscht Dramhaltestell?'],
	['Muss ich hier umsteigen?', 'Muess ich do umstige?', 'Muess ych doo umstyge?'],
	['Wie komme ich am besten zum Bahnhof SBB?', 'Wie chummi am beschte zum Bahnhof SBB?', 'Wie kummi am beschte zum Baanhoof SBB?'],
	['Wir treffen uns um sechs Uhr am Barfüsserplatz.', 'Mir träffe üs am sächsi am Barfi.', 'Myr dräffe yys am säggsi am Barfi.'],
	['Kannst du mir deine Telefonnummer geben?', 'Chasch mer dini Telefonnummere gäh?', 'Kasch myr dyni Telefonnummere gää?'],
	['Ich rufe dich heute Abend kurz an.', 'Ich lüt dir hüt z Obe churz aa.', 'Ych lyt dyr hyt z Oobe kurz aa.'],
	['Schreib mir einfach eine Nachricht, wenn du fertig bist.', 'Schrib mer eifach e Nochricht, wenn fertig bisch.', 'Schryb myr aifach e Noochricht, wenn fertig bisch.'],
	['Ich habe mein Handy zu Hause vergessen.', 'Ich ha mis Handy deheim vergässe.', 'Ych ha myy Handy dehaim vergässe.'],
	['Der Akku von meinem Telefon ist fast leer.', 'Dr Akku vo mim Telefon isch fascht läär.', 'Dr Akku vo myym Telefon isch fascht läär.'],
	['Hast du das WLAN-Passwort?', 'Hesch du s WLAN-Passwort?', 'Hesch du s WLAN-Passwort?'],
	['Mein Computer funktioniert heute nicht richtig.', 'Mi Computer funktioniert hüt nid richtig.', 'Myy Computer funktioniert hyt nit richtig.'],
	['Ich muss noch schnell eine E-Mail beantworten.', 'Ich muess no schnäll es E-Mail beantworte.', 'Ych muess no schnäll e E-Mail beantworte.'],
	['Heute habe ich extrem viel zu tun im Büro.', 'Hüt hani extrem viel z tue im Büro.', 'Hyt hani extreem vyl z due im Byro.'],
	['Ich mache um zwölf Uhr Mittagspause.', 'Ich mach am zwölfi Mittagspause.', 'Ych mach am zwelfi Middaagspause.'],
	['Nach der Arbeit gehe ich noch kurz einkaufen.', 'Noch dr Arbet goni no churz go poschte.', 'Nooch dr Aarbet goni no kurz go poschte.'],
	['Am Samstag gehen wir auf den Markt am Marktplatz.', 'Am Samschtig gön mir uf e Märt am Märtplatz.', 'Am Samschtig geen myr uff e Määrt am Määrtplatz.'],
	['Im Sommer schwimmen wir gerne im Rhein.', 'Im Summer schwümme mir gärn im Rhy.', 'Im Summer schwimme myr gäärn im Rhy.'],
	['Bei schönem Wetter sitzen wir draussen auf dem Balkon.', 'Bi schönem Wätter hocke mir dusse uf em Balkon.', 'By scheenem Wätter hogge myr dusse uff em Balkon.'],
	['Heute regnet es den ganzen Tag.', 'Hüt rägnet es dr ganz Tag.', 'Hyt rägnet es dr ganz Daag.'],
	['Vergiss deinen Regenschirm nicht!', 'Vergiss di Rägeschirm nid!', 'Vergiss dyy Rägeschirm nit!'],
	['Es ist draussen ziemlich kalt geworden.', 'Es isch dusse ziemlig chalt worde.', 'Es isch dusse zimlig kalt woorde.'],
	['Im Winter schneit es in Basel eher selten.', 'Im Winter schneit es z Basel eher sälte.', 'Im Winter schnayt es z Basel eer sälten.'],
	['Die Sonne scheint und es ist angenehm warm.', 'D Sunne schiint und es isch aagnähm warm.', 'D Sunne schyynt und es isch aagnääm waarm.'],

	// Einkaufen, Restaurant, Essen & Zahlen
	['Ich hätte gerne einen Kaffee und ein Croissant.', 'Ich hätt gärn e Kafi und es Gipfeli.', 'Ych hätt gäärn e Kafi und e Gipfeli.'],
	['Zahlen, bitte!', 'Zahle, bitte!', 'Zaale, bitte!'],
	['Kann ich mit Karte bezahlen?', 'Chani mit Charte zahle?', 'Kani mit Karte zaale?'],
	['Wie viel kostet das zusammen?', 'Wie viel choschtet das zämme?', 'Wie vyl koschtet daas zämme?'],
	['Das ist mir ein bisschen zu teuer.', 'Das isch mer chli z tüür.', 'Daas isch myr glai z dyyr.'],
	['Haben Sie das auch eine Nummer grösser?', 'Hän Si das au e Nummere grösser?', 'Hän Syy daas au e Nummere greesser?'],
	['Ich schaue mich nur kurz um, danke.', 'Ich lueg mi nur churz um, merci.', 'Ych lueg mi nur kurz um, dangge.'],
	['Das Essen war ausgezeichnet!', 'S Ässe isch hervorragend gsii!', 'S Ässe isch hervorragend gsyy!'],
	['Was kochst du heute zum Abendessen?', 'Was chochesch hüt zum Znacht?', 'Was kochesch hyt zum Znacht?'],
	['Ich habe grossen Hunger.', 'Ich ha grosse Hunger.', 'Ych ha groosse Hunger.'],
	['Ich habe grossen Durst, hast du etwas Wasser?', 'Ich ha grosse Durscht, hesch öppis Wasser?', 'Ych ha groosse Durscht, hesch eppis Wasser?'],
	['Ich bin schon komplett satt.', 'Ich bi scho komplett satt.', 'Ych bi scho kompledd satt.'],
	['Wir brauchen noch Brot, Butter, Käse und Milch.', 'Mir bruche no Brot, Anke, Chäs und Milch.', 'Myr bruuche no Broot, Angge, Kääs und Milch.'],
	['Kannst du noch Kartoffeln und Zwiebeln kaufen?', 'Chasch no Härdöpfel und Zibele chaufe?', 'Kasch no Häärdepfel und Zibele kaufe?'],
	['Die Kinder essen am liebsten Eis und Kekse.', 'D Chind ässe am liebschte Glace und Guetzli.', 'D Kind ässe am liebschte Glace und Guetzli.'],
	['Zum Frühstück esse ich meistens Brot mit Konfitüre.', 'Zum Zmorge iss ich meischtens Brot mit Gumfi.', 'Zum Zmorge iss ych maischtens Broot mit Gumfi.'],
	['Zum Mittagessen gibt es heute Suppe und Salat.', 'Zum Zmittag gits hüt Suppe und Salat.', 'Zum Zmiddaag gits hyt Suppe und Salaat.'],
	['Das schmeckt wirklich sehr gut!', 'Das schmöckt würklig sehr guet!', 'Daas schmeggt wirklig seer guet!'],

	// Präteritum -> Perfekt & Nebensätze
	['Ich wusste nicht, dass du schon hier bist.', 'Ich ha nid gwüsst, dass du scho do bisch.', 'Ych ha nit gwisst, dass du scho doo bisch.'],
	['Er sagte mir, dass er morgen keine Zeit hat.', 'Är het mer gsait, dass är morn kei Zyt het.', 'Är het myr gsait, dass är moorn kai Zyt het.'],
	['Sie kam gestern spät nach Hause.', 'Si isch geschter spot heimcho.', 'Syy isch geschter spoot haimkoo.'],
	['Wir gingen am Sonntag spazieren.', 'Mir sinn am Sunntig go spaziere.', 'Myr sinn am Sunntig go spaziere.'],
	['Ich sah ihn letzte Woche in der Stadt.', 'Ich ha ihn letscht Wuche in dr Stadt gseh.', 'Ych ha yyn letscht Wuche in dr Stadt gsee.'],
	['Wir waren gestern Abend im Kino.', 'Mir sinn geschter z Obe im Kino gsii.', 'Myr sinn geschter z Oobe im Kino gsyy.'],
	['Sie hatte leider keine Zeit für uns.', 'Si het leider kei Zyt für üs gha.', 'Syy het laider kai Zyt fyr yys ghaa.'],
	['Ich kaufte ein neues Fahrrad für den Arbeitsweg.', 'Ich ha es neus Velo für dr Arbetswäg kauft.', 'Ych ha e neys Velo fyr dr Aarbetswääg kauft.'],
	['Er fragte mich, ob ich ihm helfen könne.', 'Är het mi gfrogt, ob ich ihm chönn hälfe.', 'Är het mi gfroogt, ob ych yym kenn hälfe.'],
	['Wir blieben bis Mitternacht bei unseren Freunden.', 'Mir sinn bis Mitternacht bi üsne Fründe blibe.', 'Myr sinn bis Middernacht by yysne Frynde blybe.'],
	['Sie las das ganze Buch an einem einzigen Tag.', 'Si het s ganze Buech an eim einzige Tag gläse.', 'Syy het s ganze Buech an aim ainzige Daag glääse.'],
	['Ich trank heute Morgen zwei Tassen Kaffee.', 'Ich ha hüt Morge zwei Tasse Kafi trunke.', 'Ych ha hyt Morge zwai Dasse Kafi drungge.'],
	['Er gab mir die Fahrkarte vor dem Bahnhof.', 'Är het mer s Billett vor em Bahnhof gäh.', 'Är het myr s Billett voor em Baanhoof gää.'],
	['Wir fuhren mit dem Fahrrad den Rhein entlang.', 'Mir sinn mit em Velo em Rhy noo gfahre.', 'Myr sinn mit em Velo em Rhy noo gfaare.'],
	['Ich dachte, wir treffen uns erst um acht Uhr.', 'Ich ha dänkt, mir träffe üs erscht am achti.', 'Ych ha dänggt, myr dräffe yys eerscht am achti.'],
	['Obwohl es regnete, gingen wir nach draussen.', 'Obwohl es grägnet het, sinn mir usegange.', 'Obwool es grägnet het, sinn myr uusegange.'],
	['Ich bleibe zu Hause, weil ich sehr müde bin.', 'Ich blib deheim, will ich sehr müed bi.', 'Ych blyb dehaim, wyll ych seer mied bi.'],
	['Wenn du Lust hast, können wir morgen etwas unternehmen.', 'Wenn Luscht hesch, chönne mir morn öppis undernäh.', 'Wenn Luscht hesch, kenne myr moorn eppis undernää.'],
	['Sag mir Bescheid, sobald du angekommen bist.', 'Sag mer Bscheid, sobald aacho bisch.', 'Saag myr Bschaid, sobald aakoo bisch.'],

	// Klisis, Kontraktionen & typische BS->DE Helvetismus-Fallen
	['Ich habe es dir doch gestern schon gesagt.', 'Hanis dir doch geschter scho gsait.', 'Hanis dyr doch geschter scho gsait.'],
	['Hast du es ihm schon erzählt?', 'Heschs ihm scho verzählt?', 'Heschs yym scho verzellt?'],
	['Gibst du es mir bitte schnell?', 'Gischmers bitte schnäll?', 'Gischmyrs bitte schnäll?'],
	['Weisst du schon, dass es morgen schneit?', 'Waisch scho, ases morn schneit?', 'Waisch scho, ases moorn schnayt?'],
	['Als ich nach Hause kam, war niemand da.', 'Woni heimcho bi, isch niemert do gsii.', 'Woni haimkoo bi, isch niemert doo gsyy.'],
	['Das sollte für heute eigentlich reichen.', 'Das sott für hüt eigentlig länge.', 'Daas sott fyr hyt aigentlig länge.'],
	['Das klingt nach einer sehr guten Idee.', 'Das tönt noch ere sehr guete Idee.', 'Daas deent nooch ere seer guete Idee.'],
	['Auf dem Gehweg darf man nicht mit dem Fahrrad fahren.', 'Uf em Trottoir darf me nid mit em Velo fahre.', 'Uff em Droddwaar daarf me nit mit em Velo faare.'],
	['Mein Sohn spart sein ganzes Taschengeld.', 'Mi Sohn spart sis ganze Sackgäld.', 'Myy Soon spaart syy ganz Saggäld.'],
	['Ich habe meine Fahrkarte in der Jackentasche vergessen.', 'Ich ha mis Billett im Jackesack vergässe.', 'Ych ha myy Billett im Jaggesagg vergässe.'],
	['Das Kind hat heute zum ersten Mal geschlafen.', 'S Chind het hüt zum erschte Mol gschlofe.', 'S Kind het hyt zum eerschte Mool gschloofe.'],
	['In der Küche riecht es nach frischem Kuchen.', 'In dr Chuchi schmöckts noch früschem Chueche.', 'In dr Kuchi schmeggts nooch frischem Kueche.'],
	['Stell die Tassen bitte auf den Tisch.', 'Stell d Tasse bitte uf e Tisch.', 'Stell d Dasse bitte uff e Disch.'],
	['Wir gehen um 20 Uhr ins Restaurant.', 'Mir gön am 20i ins Restaurant.', 'Myr geen am 20i ins Reschdaurant.'],
	['Der Film fängt um 19 Uhr an.', 'Dr Film foht am 19i aa.', 'Dr Film foot am 19i aa.'],
	['Ich stehe jeden Morgen um sieben Uhr auf.', 'Ich stand jede Morge am sibni uf.', 'Ych stand jeede Morge am sibni uff.'],
	['Kannst du kurz auf mein Fahrrad aufpassen?', 'Chasch churz uf mis Velo ufpasse?', 'Kasch kurz uff myy Velo uffpasse?'],
	['Hast du dein Handy wieder gefunden?', 'Hesch dis Handy wieder gfunde?', 'Hesch dyy Handy wyder gfunde?'],
	['Wir müssen unbedingt noch das Fenster schliessen.', 'Mir müen unbedingt no s Fänschter zuemache.', 'Myr mien unbedingt no s Fänschter zuemache.'],
	['Mach bitte das Licht aus, wenn du gehst.', 'Mach bitte s Liecht us, wenn gohsch.', 'Mach bitte s Liecht uuss, wenn goosch.'],
	['Öffne bitte kurz die Tür.', 'Mach bitte churz d Tür uf.', 'Mach bitte kurz d Dyyr uff.']
];

for (const [de, mod, trad] of HANDCRAFTED_EVERYDAY) {
	add(de, mod, trad, ['everyday', 'gold']);
}

// ============================================================================
// 2. Begrüssungen & Vorstellungen mit Namen (dr <Mann> / d <Frau>) + Wohnorte
// ============================================================================
const MALE_NAMES = [
	'Patrick', 'Lukas', 'Marco', 'Thomas', 'Stefan', 'Martin', 'Daniel', 'Michael',
	'Reto', 'Andreas', 'Marc', 'Sandro', 'Beat', 'Simon', 'Tobias', 'Jan', 'Fabian', 'Christian', 'David', 'Pascal'
];
const FEMALE_NAMES = [
	'Anna', 'Sarah', 'Laura', 'Nina', 'Julia', 'Sandra', 'Claudia', 'Nicole',
	'Karin', 'Petra', 'Rahel', 'Simone', 'Melanie', 'Lea', 'Elena', 'Miriam', 'Sabine', 'Nadine', 'Tanja', 'Lisa'
];
const GREETINGS = [
	{ de: 'Hallo', mod: 'Sali', trad: 'Sali' },
	{ de: 'Hallo,', mod: 'Sali,', trad: 'Sali,' },
	{ de: 'Hi,', mod: 'Sali,', trad: 'Sali,' },
	{ de: 'Guten Morgen,', mod: 'Guete Morge,', trad: 'Guete Morge,' },
	{ de: 'Guten Tag,', mod: 'Grüezi,', trad: 'Guete Daag,' },
	{ de: 'Guten Abend,', mod: 'Guete Obe,', trad: 'Gueten Oobe,' }
];
const PLACES_IN = [
	{ de: 'in Basel', mod: 'z Basel', trad: 'z Basel' },
	{ de: 'im Kleinbasel', mod: 'im Glaibasel', trad: 'im Glaibasel' },
	{ de: 'im Grossbasel', mod: 'im Grossbasel', trad: 'im Groossbasel' },
	{ de: 'in Riehen', mod: 'z Rieche', trad: 'z Rieche' },
	{ de: 'in Bettingen', mod: 'z Bettige', trad: 'z Bettige' },
	{ de: 'in Allschwil', mod: 'z Allschwil', trad: 'z Allschwil' },
	{ de: 'in Binningen', mod: 'z Binnige', trad: 'z Binnige' },
	{ de: 'in Muttenz', mod: 'z Muttez', trad: 'z Muttez' },
	{ de: 'in Pratteln', mod: 'z Brattele', trad: 'z Brattele' },
	{ de: 'in Liestal', mod: 'z Lieschtel', trad: 'z Lieschtel' },
	{ de: 'in Birsfelden', mod: 'z Birsfälde', trad: 'z Birsfälde' },
	{ de: 'in Reinach', mod: 'z Rinech', trad: 'z Rynech' },
	{ de: 'in der Schweiz', mod: 'in dr Schwiz', trad: 'in dr Schwyyz' },
	{ de: 'in Bern', mod: 'z Bärn', trad: 'z Bäärn' },
	{ de: 'in Zürich', mod: 'z Züri', trad: 'z Zyri' }
];
const PLACES_FROM = [
	{ de: 'aus Basel', mod: 'vo Basel', trad: 'vo Basel' },
	{ de: 'aus Riehen', mod: 'vo Rieche', trad: 'vo Rieche' },
	{ de: 'aus dem Baselbiet', mod: 'us em Baselbiet', trad: 'uuss em Baselbiet' },
	{ de: 'aus der Schweiz', mod: 'us dr Schwiz', trad: 'uuss dr Schwyyz' },
	{ de: 'aus Deutschland', mod: 'us Dütschland', trad: 'uuss Dytschland' },
	{ de: 'aus Frankreich', mod: 'us Frankrich', trad: 'uuss Franggryych' },
	{ de: 'aus Liestal', mod: 'vo Lieschtel', trad: 'vo Lieschtel' }
];

for (let i = 0; i < MALE_NAMES.length; i++) {
	const name = MALE_NAMES[i];
	const g1 = GREETINGS[i % GREETINGS.length];
	const g2 = GREETINGS[(i + 1) % GREETINGS.length];
	const pIn = PLACES_IN[i % PLACES_IN.length];
	const pFrom = PLACES_FROM[i % PLACES_FROM.length];

	add(`${g1.de} ich bin ${name}.`, `${g1.mod} ich bi dr ${name}.`, `${g1.trad} ych bi dr ${name}.`, ['greeting', 'name-article']);
	add(`${g2.de} ich heisse ${name}.`, `${g2.mod} ich haiss ${name}.`, `${g2.trad} ych haiss ${name}.`, ['greeting']);
	add(`Ich bin ${name} und wohne ${pIn.de}.`, `Ich bi dr ${name} und wohn ${pIn.mod}.`, `Ych bi dr ${name} und woon ${pIn.trad}.`, ['intro', 'name-article']);
	add(`Ich heisse ${name} und komme ${pFrom.de}.`, `Ich haiss ${name} und chum ${pFrom.mod}.`, `Ych haiss ${name} und kumm ${pFrom.trad}.`, ['intro']);
	add(`Hast du ${name} heute schon gesehen?`, `Hesch dr ${name} hüt scho gseh?`, `Hesch dr ${name} hyt scho gsee?`, ['name-article']);
	add(`Ich treffe mich morgen mit ${name}.`, `Ich triff mi morn mit em ${name}.`, `Ych driff mi moorn mit em ${name}.`, ['name-article']);
}

for (let i = 0; i < FEMALE_NAMES.length; i++) {
	const name = FEMALE_NAMES[i];
	const g1 = GREETINGS[i % GREETINGS.length];
	const g2 = GREETINGS[(i + 2) % GREETINGS.length];
	const pIn = PLACES_IN[(i + 3) % PLACES_IN.length];
	const pFrom = PLACES_FROM[(i + 2) % PLACES_FROM.length];

	add(`${g1.de} ich bin ${name}.`, `${g1.mod} ich bi d ${name}.`, `${g1.trad} ych bi d ${name}.`, ['greeting', 'name-article']);
	add(`${g2.de} ich heisse ${name}.`, `${g2.mod} ich haiss ${name}.`, `${g2.trad} ych haiss ${name}.`, ['greeting']);
	add(`Ich bin ${name} und wohne ${pIn.de}.`, `Ich bi d ${name} und wohn ${pIn.mod}.`, `Ych bi d ${name} und woon ${pIn.trad}.`, ['intro', 'name-article']);
	add(`Ich heisse ${name} und komme ${pFrom.de}.`, `Ich haiss ${name} und chum ${pFrom.mod}.`, `Ych haiss ${name} und kumm ${pFrom.trad}.`, ['intro']);
	add(`Hast du ${name} heute schon gesehen?`, `Hesch d ${name} hüt scho gseh?`, `Hesch d ${name} hyt scho gsee?`, ['name-article']);
	add(`Ich gehe heute Abend mit ${name} essen.`, `Ich gang hüt z Obe mit dr ${name} go ässe.`, `Ych gang hyt z Oobe mit dr ${name} go ässe.`, ['name-article']);
}

// ============================================================================
// 3. Systematische Alltags-Modalverben (alle Personen × Zeit × Aktivität)
// ============================================================================
const SUBJECTS_MODAL = [
	{
		de: 'Ich', mod: 'Ich', trad: 'Ych',
		muss: ['muss', 'muess', 'muess'],
		kann: ['kann', 'cha', 'kaa'],
		will: ['will', 'will', 'will'],
		darf: ['darf', 'darf', 'daarf'],
		soll: ['sollte', 'sott', 'sott'],
		moechte: ['möchte', 'möcht', 'mecht']
	},
	{
		de: 'Du', mod: 'Du', trad: 'Du',
		muss: ['musst', 'muesch', 'muesch'],
		kann: ['kannst', 'chasch', 'kasch'],
		will: ['willst', 'witt', 'witt'],
		darf: ['darfst', 'darfsch', 'daarfsch'],
		soll: ['solltest', 'sottsch', 'sottsch'],
		moechte: ['möchtest', 'möchtsch', 'mechtsch']
	},
	{
		de: 'Er', mod: 'Är', trad: 'Är',
		muss: ['muss', 'muess', 'muess'],
		kann: ['kann', 'cha', 'kaa'],
		will: ['will', 'will', 'will'],
		darf: ['darf', 'darf', 'daarf'],
		soll: ['sollte', 'sott', 'sott'],
		moechte: ['möchte', 'möcht', 'mecht']
	},
	{
		de: 'Sie', mod: 'Si', trad: 'Syy',
		muss: ['muss', 'muess', 'muess'],
		kann: ['kann', 'cha', 'kaa'],
		will: ['will', 'will', 'will'],
		darf: ['darf', 'darf', 'daarf'],
		soll: ['sollte', 'sott', 'sott'],
		moechte: ['möchte', 'möcht', 'mecht']
	},
	{
		de: 'Wir', mod: 'Mir', trad: 'Myr',
		muss: ['müssen', 'müen', 'mien'],
		kann: ['können', 'chönne', 'kenne'],
		will: ['wollen', 'wän', 'wänn'],
		darf: ['dürfen', 'dörfe', 'deerfe'],
		soll: ['sollten', 'sotte', 'sotte'],
		moechte: ['möchten', 'möchte', 'mechte']
	},
	{
		de: 'Ihr', mod: 'Ihr', trad: 'Yyr',
		muss: ['müsst', 'müen', 'mien'],
		kann: ['könnt', 'chönne', 'kenne'],
		will: ['wollt', 'wän', 'wänn'],
		darf: ['dürft', 'dörfe', 'deerfe'],
		soll: ['solltet', 'sotte', 'sotte'],
		moechte: ['möchtet', 'möchte', 'mechte']
	}
];

const TIME_ADVS = [
	{ de: 'heute', mod: 'hüt', trad: 'hyt' },
	{ de: 'morgen', mod: 'morn', trad: 'moorn' },
	{ de: 'heute Abend', mod: 'hüt z Obe', trad: 'hyt z Oobe' },
	{ de: 'am Samstag', mod: 'am Samschtig', trad: 'am Samschtig' },
	{ de: 'am Sonntag', mod: 'am Sunntig', trad: 'am Sunntig' },
	{ de: 'am Montag', mod: 'am Mäntig', trad: 'am Mändig' },
	{ de: 'am Freitag', mod: 'am Fritig', trad: 'am Frytig' },
	{ de: 'am Wochenende', mod: 'am Wuchenänd', trad: 'am Wuchenänd' },
	{ de: 'bald', mod: 'bald', trad: 'glyy' },
	{ de: 'später', mod: 'spöter', trad: 'speeter' },
	{ de: 'jetzt', mod: 'jetzt', trad: 'jetz' },
	{ de: 'am Nachmittag', mod: 'am Nomittag', trad: 'am Noomiddaag' }
];

const ACTIVITIES = [
	{ de: 'noch einkaufen gehen', mod: 'no go poschte', trad: 'no go poschte' },
	{ de: 'lange arbeiten', mod: 'lang schaffe', trad: 'lang schaffe' },
	{ de: 'früh nach Hause gehen', mod: 'früh heimgoh', trad: 'frie haimgange' },
	{ de: 'ein Buch lesen', mod: 'es Buech läse', trad: 'e Buech lääse' },
	{ de: 'etwas Warmes kochen', mod: 'öppis Warms choche', trad: 'eppis Waarms koche' },
	{ de: 'einen Kuchen backen', mod: 'e Chueche bache', trad: 'e Kueche bache' },
	{ de: 'in die Stadt fahren', mod: 'in d Stadt fahre', trad: 'in d Stadt faare' },
	{ de: 'mit dem Tram nach Riehen fahren', mod: 'mit em Tram uf Rieche fahre', trad: 'mit em Dram uff Rieche faare' },
	{ de: 'mit dem Fahrrad zur Arbeit fahren', mod: 'mit em Velo go schaffe fahre', trad: 'mit em Velo go schaffe faare' },
	{ de: 'am Rhein spazieren gehen', mod: 'am Rhy go spaziere', trad: 'am Rhy go spaziere' },
	{ de: 'einen Kaffee trinken gehen', mod: 'e Kafi go trinke', trad: 'e Kafi go dringge' },
	{ de: 'etwas länger schlafen', mod: 'chli länger schlofe', trad: 'glai länger schloofe' },
	{ de: 'die Wohnung putzen', mod: 'd Wohnig putze', trad: 'd Woonig butze' },
	{ de: 'das Zimmer aufräumen', mod: 's Zimmer ufrume', trad: 's Zimmer uffruume' },
	{ de: 'eine Fahrkarte kaufen', mod: 'es Billett chaufe', trad: 'e Billett kaufe' },
	{ de: 'auf den Zug warten', mod: 'uf e Zug warte', trad: 'uff e Zuug waarte' },
	{ de: 'den Arzt anrufen', mod: 'em Dokter aalüte', trad: 'em Doggter aalyte' },
	{ de: 'mit den Kindern in den Zoo gehen', mod: 'mit de Chind in Zolli goh', trad: 'mit de Kind in Zolli goo' },
	{ de: 'das Problem schnell lösen', mod: 's Problem schnäll löse', trad: 's Problem schnäll leese' },
	{ de: 'eine Pause machen', mod: 'e Pause mache', trad: 'e Pause mache' },
	{ de: 'etwas Geld sparen', mod: 'chli Gäld spare', trad: 'glai Gäld spaare' },
	{ de: 'zu Fuss gehen', mod: 'z Fuess goh', trad: 'z Fuess goo' },
	{ de: 'pünktlich ankommen', mod: 'pünktlig aacho', trad: 'pinggtlig aakoo' },
	{ de: 'das Mittagessen vorbereiten', mod: 's Zmittag vorbereite', trad: 's Zmiddaag voorberaite' }
];
// Fix trad infinitive for index 2 ('heimgoh' -> 'haimgoo')
ACTIVITIES[2].trad = 'frie haimgoo';

const MODAL_KEYS = ['muss', 'kann', 'will', 'soll', 'moechte'];
for (let si = 0; si < SUBJECTS_MODAL.length; si++) {
	const subj = SUBJECTS_MODAL[si];
	for (let ai = 0; ai < ACTIVITIES.length; ai++) {
		const act = ACTIVITIES[ai];
		const mKey = MODAL_KEYS[(si + ai) % MODAL_KEYS.length];
		const mKey2 = MODAL_KEYS[(si + ai + 2) % MODAL_KEYS.length];
		const t1 = TIME_ADVS[(si * 3 + ai) % TIME_ADVS.length];
		const t2 = TIME_ADVS[(si * 5 + ai + 1) % TIME_ADVS.length];
		const [mDe, mMod, mTrad] = subj[mKey];
		const [mDe2, mMod2, mTrad2] = subj[mKey2];

		// Aussagesatz
		add(
			`${subj.de} ${mDe} ${t1.de} ${act.de}.`,
			`${subj.mod} ${mMod} ${t1.mod} ${act.mod}.`,
			`${subj.trad} ${mTrad} ${t1.trad} ${act.trad}.`,
			['modal', 'everyday']
		);
		// Verneinung / Zeit-Voranstellung (Inversion)
		if ((si + ai) % 2 === 0) {
			add(
				`${cap(t2.de)} ${mDe2} ${subj.de.toLowerCase()} leider nicht ${act.de}.`,
				`${cap(t2.mod)} ${mMod2} ${subj.mod.toLowerCase()} leider nid ${act.mod}.`,
				`${cap(t2.trad)} ${mTrad2} ${subj.trad.toLowerCase()} laider nit ${act.trad}.`,
				['modal', 'negation', 'inversion']
			);
		} else {
			add(
				`${cap(t2.de)} ${mDe2} ${subj.de.toLowerCase()} ${act.de}.`,
				`${cap(t2.mod)} ${mMod2} ${subj.mod.toLowerCase()} ${act.mod}.`,
				`${cap(t2.trad)} ${mTrad2} ${subj.trad.toLowerCase()} ${act.trad}.`,
				['modal', 'inversion']
			);
		}
	}
}

// ============================================================================
// 4. Perfekt & Präteritum -> Perfekt (Vergangenheit systematisch)
// ============================================================================
const PAST_TIME = [
	{ de: 'gestern', mod: 'geschter', trad: 'geschter' },
	{ de: 'gestern Abend', mod: 'geschter z Obe', trad: 'geschter z Oobe' },
	{ de: 'vorgestern', mod: 'vorgeschter', trad: 'voorgeschter' },
	{ de: 'letzte Woche', mod: 'letscht Wuche', trad: 'letscht Wuche' },
	{ de: 'am Wochenende', mod: 'am Wuchenänd', trad: 'am Wuchenänd' },
	{ de: 'heute Morgen', mod: 'hüt Morge', trad: 'hyt Morge' },
	{ de: 'am Sonntag', mod: 'am Sunntig', trad: 'am Sunntig' },
	{ de: 'am Samstag', mod: 'am Samschtig', trad: 'am Samschtig' },
	{ de: 'vor zwei Tagen', mod: 'vor zwei Täg', trad: 'voor zwai Dääg' },
	{ de: 'letzten Monat', mod: 'letschte Monet', trad: 'letschte Moonet' }
];

const HABEN_SUBJS = [
	{ de: 'Ich', mod: 'Ich', trad: 'Ych', aux: ['habe', 'ha', 'ha'], pratIdx: 0 },
	{ de: 'Du', mod: 'Du', trad: 'Du', aux: ['hast', 'hesch', 'hesch'], pratIdx: 1 },
	{ de: 'Er', mod: 'Är', trad: 'Är', aux: ['hat', 'het', 'het'], pratIdx: 2 },
	{ de: 'Sie', mod: 'Si', trad: 'Syy', aux: ['hat', 'het', 'het'], pratIdx: 2 },
	{ de: 'Wir', mod: 'Mir', trad: 'Myr', aux: ['haben', 'hän', 'hän'], pratIdx: 3 },
	{ de: 'Ihr', mod: 'Ihr', trad: 'Yyr', aux: ['habt', 'hän', 'hän'], pratIdx: 4 }
];

const HABEN_EVENTS = [
	{
		obj: ['ein spannendes Buch', 'es spannends Buech', 'e spannends Buech'],
		part: ['gelesen', 'gläse', 'glääse'],
		prat: ['las', 'lasest', 'las', 'lasen', 'last']
	},
	{
		obj: ['einen guten Film', 'e guete Film', 'e guete Film'],
		part: ['gesehen', 'gseh', 'gsee'],
		prat: ['sah', 'sahst', 'sah', 'sahen', 'saht']
	},
	{
		obj: ['frisches Brot und Käse', 'früsches Brot und Chäs', 'frisches Broot und Kääs'],
		part: ['gekauft', 'kauft', 'kauft'],
		prat: ['kaufte', 'kauftest', 'kaufte', 'kauften', 'kauftet']
	},
	{
		obj: ['zwei Tassen Kaffee', 'zwei Tasse Kafi', 'zwai Dasse Kafi'],
		part: ['getrunken', 'trunke', 'drungge'],
		prat: ['trank', 'trankst', 'trank', 'tranken', 'trankt']
	},
	{
		obj: ['eine feine Suppe', 'e feini Suppe', 'e faini Suppe'],
		part: ['gekocht', 'chocht', 'kocht'],
		prat: ['kochte', 'kochtest', 'kochte', 'kochten', 'kochtet']
	},
	{
		obj: ['ein Stück Kuchen', 'es Stuck Chueche', 'e Stigg Kueche'],
		part: ['gegessen', 'gässe', 'gässe'],
		prat: ['ass', 'assest', 'ass', 'assen', 'asst']
	},
	{
		obj: ['einen langen Brief', 'e lange Brief', 'e lange Brief'],
		part: ['geschrieben', 'gschribe', 'gschrybe'],
		prat: ['schrieb', 'schriebst', 'schrieb', 'schrieben', 'schriebt']
	},
	{
		obj: ['viel zu tun', 'viel z tue', 'vyl z due'],
		part: ['gehabt', 'gha', 'ghaa'],
		prat: ['hatte', 'hattest', 'hatte', 'hatten', 'hattet']
	},
	{
		obj: ['die ganze Wahrheit', 'die ganz Wohrheit', 'die ganz Woorhait'],
		part: ['gesagt', 'gsait', 'gsait'],
		prat: ['sagte', 'sagtest', 'sagte', 'sagten', 'sagtet']
	},
	{
		obj: ['sehr gut', 'sehr guet', 'seer guet'],
		part: ['geschlafen', 'gschlofe', 'gschloofe'],
		prat: ['schlief', 'schliefst', 'schlief', 'schliefen', 'schlieft']
	},
	{
		obj: ['den Schlüssel im Auto', 'dr Schlüssel im Auto', 'dr Schlissel im Auto'],
		part: ['vergessen', 'vergässe', 'vergässe'],
		prat: ['vergass', 'vergassest', 'vergass', 'vergassen', 'vergasst']
	},
	{
		obj: ['die schwere Tasche', 'die schwäri Täsche', 'die schwääri Däsche'],
		part: ['getragen', 'trait', 'drait'],
		prat: ['trug', 'trugst', 'trug', 'trugen', 'trugt']
	},
	{
		obj: ['dem Nachbarn', 'em Nochber', 'em Noochber'],
		part: ['geholfen', 'gholfe', 'gholfe'],
		prat: ['half', 'halfst', 'half', 'halfen', 'halft']
	},
	{
		obj: ['die Rechnung schon', 'd Rächnig scho', 'd Rächnig scho'],
		part: ['bezahlt', 'zahlt', 'zaalt'],
		prat: ['bezahlte', 'bezahltest', 'bezahlte', 'bezahlten', 'bezahltet']
	},
	{
		obj: ['eine interessante Geschichte', 'e interessanti Gschicht', 'e interessanti Gschicht'],
		part: ['erzählt', 'verzählt', 'verzellt'],
		prat: ['erzählte', 'erzähltest', 'erzählte', 'erzählten', 'erzähltet']
	},
	{
		obj: ['das Fahrrad endlich', 's Velo ändlig', 's Velo ändlig'],
		part: ['repariert', 'repariert', 'repariert'],
		prat: ['reparierte', 'repariertest', 'reparierte', 'reparierten', 'repariertet']
	}
];

for (let si = 0; si < HABEN_SUBJS.length; si++) {
	const s = HABEN_SUBJS[si];
	for (let ei = 0; ei < HABEN_EVENTS.length; ei++) {
		const e = HABEN_EVENTS[ei];
		const t = PAST_TIME[(si * 2 + ei) % PAST_TIME.length];
		// Perfekt DE -> BS
		add(
			`${s.de} ${s.aux[0]} ${t.de} ${e.obj[0]} ${e.part[0]}.`,
			`${s.mod} ${s.aux[1]} ${t.mod} ${e.obj[1]} ${e.part[1]}.`,
			`${s.trad} ${s.aux[2]} ${t.trad} ${e.obj[2]} ${e.part[2]}.`,
			['perfekt']
		);
		// Präteritum DE -> Perfekt BS (für Ich, Er, Sie, Wir)
		if (s.pratIdx !== 1 && s.pratIdx !== 4 && (si + ei) % 2 === 0) {
			const t2 = PAST_TIME[(si + ei + 3) % PAST_TIME.length];
			add(
				`${s.de} ${e.prat[s.pratIdx]} ${t2.de} ${e.obj[0]}.`,
				`${s.mod} ${s.aux[1]} ${t2.mod} ${e.obj[1]} ${e.part[1]}.`,
				`${s.trad} ${s.aux[2]} ${t2.trad} ${e.obj[2]} ${e.part[2]}.`,
				['praeteritum-zu-perfekt']
			);
		}
	}
}

// SEIN-Perfekt & Präteritum (war/ging/kam/fuhr/blieb)
const SEIN_SUBJS = [
	{ de: 'Ich', mod: 'Ich', trad: 'Ych', aux: ['bin', 'bi', 'bi'], pratIdx: 0 },
	{ de: 'Du', mod: 'Du', trad: 'Du', aux: ['bist', 'bisch', 'bisch'], pratIdx: 1 },
	{ de: 'Er', mod: 'Är', trad: 'Är', aux: ['ist', 'isch', 'isch'], pratIdx: 2 },
	{ de: 'Sie', mod: 'Si', trad: 'Syy', aux: ['ist', 'isch', 'isch'], pratIdx: 2 },
	{ de: 'Wir', mod: 'Mir', trad: 'Myr', aux: ['sind', 'sinn', 'sinn'], pratIdx: 3 },
	{ de: 'Ihr', mod: 'Ihr', trad: 'Yyr', aux: ['seid', 'sinn', 'sinn'], pratIdx: 4 }
];

const SEIN_EVENTS = [
	{
		loc: ['in Basel', 'z Basel', 'z Basel'],
		part: ['gewesen', 'gsii', 'gsyy'],
		prat: ['war', 'warst', 'war', 'waren', 'wart']
	},
	{
		loc: ['im Zoo', 'im Zolli', 'im Zolli'],
		part: ['gewesen', 'gsii', 'gsyy'],
		prat: ['war', 'warst', 'war', 'waren', 'wart']
	},
	{
		loc: ['lange zu Hause', 'lang deheim', 'lang dehaim'],
		part: ['geblieben', 'blibe', 'blybe'],
		prat: ['blieb', 'bliebst', 'blieb', 'blieben', 'bliebt']
	},
	{
		loc: ['mit dem Tram in die Stadt', 'mit em Tram in d Stadt', 'mit em Dram in d Stadt'],
		part: ['gefahren', 'gfahre', 'gfaare'],
		prat: ['fuhr', 'fuhrst', 'fuhr', 'fuhren', 'fuhrt']
	},
	{
		loc: ['zu Fuss an den Rhein', 'z Fuess an Rhy', 'z Fuess an Rhy'],
		part: ['gelaufen', 'gloffe', 'gloffe'],
		prat: ['lief', 'liefst', 'lief', 'liefen', 'lieft']
	},
	{
		loc: ['spät nach Hause', 'spot heim', 'spoot haim'],
		part: ['gekommen', 'cho', 'koo'],
		prat: ['kam', 'kamst', 'kam', 'kamen', 'kamt']
	},
	{
		loc: ['früh ins Bett', 'früh ins Bett', 'frie ins Bedd'],
		part: ['gegangen', 'gange', 'gange'],
		prat: ['ging', 'gingst', 'ging', 'gingen', 'gingt']
	},
	{
		loc: ['mit dem Fahrrad nach Riehen', 'mit em Velo uf Rieche', 'mit em Velo uff Rieche'],
		part: ['gefahren', 'gfahre', 'gfaare'],
		prat: ['fuhr', 'fuhrst', 'fuhr', 'fuhren', 'fuhrt']
	},
	{
		loc: ['am Marktplatz', 'am Märtplatz', 'am Määrtplatz'],
		part: ['gewesen', 'gsii', 'gsyy'],
		prat: ['war', 'warst', 'war', 'waren', 'wart']
	},
	{
		loc: ['pünktlich am Bahnhof', 'pünktlig am Bahnhof', 'pinggtlig am Baanhoof'],
		part: ['angekommen', 'aacho', 'aakoo'],
		prat: null
	}
];

for (let si = 0; si < SEIN_SUBJS.length; si++) {
	const s = SEIN_SUBJS[si];
	for (let ei = 0; ei < SEIN_EVENTS.length; ei++) {
		const e = SEIN_EVENTS[ei];
		const t = PAST_TIME[(si * 3 + ei) % PAST_TIME.length];
		const modEnd = e.loc[1] === 'spot heim' && e.part[1] === 'cho' ? 'spot heimcho' : `${e.loc[1]} ${e.part[1]}`;
		const tradEnd = e.loc[2] === 'spoot haim' && e.part[2] === 'koo' ? 'spoot haimkoo' : `${e.loc[2]} ${e.part[2]}`;
		add(
			`${s.de} ${s.aux[0]} ${t.de} ${e.loc[0]} ${e.part[0]}.`,
			`${s.mod} ${s.aux[1]} ${t.mod} ${modEnd}.`,
			`${s.trad} ${s.aux[2]} ${t.trad} ${tradEnd}.`,
			['perfekt-sein']
		);
		if (e.prat && s.pratIdx !== 1 && s.pratIdx !== 4) {
			const t2 = PAST_TIME[(si + ei + 4) % PAST_TIME.length];
			add(
				`${s.de} ${e.prat[s.pratIdx]} ${t2.de} ${e.loc[0]}.`,
				`${s.mod} ${s.aux[1]} ${t2.mod} ${modEnd}.`,
				`${s.trad} ${s.aux[2]} ${t2.trad} ${tradEnd}.`,
				['praeteritum-zu-perfekt']
			);
		}
	}
}

// ============================================================================
// 5. Fragen, Alltagssätze, Zeitangaben, Wetter, Einkaufen & Verneinungen
// ============================================================================
const QUESTIONS = [
	['Kannst du mir bitte kurz helfen?', 'Chasch mer bitte churz hälfe?', 'Kasch myr bitte kurz hälfe?'],
	['Hast du morgen Nachmittag Zeit?', 'Hesch morn am Nomittag Zyt?', 'Hesch moorn am Noomiddaag Zyt?'],
	['Kommst du am Samstag auch mit?', 'Chunsch am Samschtig au mit?', 'Kunnsch am Samschtig au mit?'],
	['Wo liegt eigentlich meine Brille?', 'Wo ligt eigentlig mini Brülle?', 'Wo liggt aigentlig myni Brille?'],
	['Wann treffen wir uns heute Abend?', 'Wenn träffe mir üs hüt z Obe?', 'Wenn dräffe myr yys hyt z Oobe?'],
	['Warum bist du heute so müde?', 'Warum bisch hüt so müed?', 'Worum bisch hyt so mied?'],
	['Weisst du, wo der nächste Supermarkt ist?', 'Waisch du, wo dr nöchscht Lade isch?', 'Waisch du, wo dr neegscht Laade isch?'],
	['Darf ich das Fenster kurz aufmachen?', 'Darf ich s Fänschter churz ufmache?', 'Daarf ych s Fänschter kurz uffmache?'],
	['Sollen wir heute Abend Pizza bestellen?', 'Solle mir hüt z Obe Pizza bstelle?', 'Solle myr hyt z Oobe Pizza bstelle?'],
	['Hast du schon ein Geschenk gefunden?', 'Hesch scho es Gschänk gfunde?', 'Hesch scho e Gschängg gfunde?'],
	['Wem gehört dieses Fahrrad?', 'Wäm ghört das Velo?', 'Wäm gheert daas Velo?'],
	['Wie spät ist es jetzt genau?', 'Wie spot isch es jetzt genau?', 'Wie spoot isch es jetz genau?'],
	['Wie lange dauert die Fahrt nach Basel?', 'Wie lang duuret d Fahrt uf Basel?', 'Wie lang duuret d Faart uff Basel?'],
	['Kann man hier gut parken?', 'Cha me do guet parkiere?', 'Kaa me doo guet parkiere?'],
	['Ist dieser Platz noch frei?', 'Isch dä Platz no frei?', 'Isch dää Blatz no fray?'],
	['Sprechen Sie auch Deutsch?', 'Rede Si au Dütsch?', 'Reede Syy au Dytsch?'],
	['Kannst du das bitte nochmals wiederholen?', 'Chasch das bitte nomol wiederhole?', 'Kasch daas bitte nomool wyderhoole?'],
	['Was bedeutet dieses Wort auf Baseldeutsch?', 'Was bedütet das Wort uf Baseldütsch?', 'Was bedytet daas Woort uff Baseldytsch?'],
	['Hast du Lust auf ein Eis?', 'Hesch Luscht uf e Glace?', 'Hesch Luscht uff e Glace?'],
	['Gehen wir nachher noch an den Rhein?', 'Gön mir nochhär no an Rhy?', 'Geen myr noochhäär no an Rhy?']
];
for (const [de, mod, trad] of QUESTIONS) {
	add(de, mod, trad, ['question', 'everyday']);
}

// Verneinungen mit kein/keine/keinen (kei/keini/keis vs kai/kaini/kais)
const NO_ITEMS = [
	{ de: 'keine Zeit', mod: 'kei Zyt', trad: 'kai Zyt' },
	{ de: 'kein Geld', mod: 'kei Gäld', trad: 'kai Gäld' },
	{ de: 'keine Lust', mod: 'kei Luscht', trad: 'kai Luscht' },
	{ de: 'keine Ahnung', mod: 'kei Ahnig', trad: 'kai Aanig' },
	{ de: 'keinen Hunger', mod: 'kei Hunger', trad: 'kai Hunger' },
	{ de: 'keinen Durst', mod: 'kei Durscht', trad: 'kai Durscht' },
	{ de: 'kein Auto', mod: 'keis Auto', trad: 'kais Auto' },
	{ de: 'kein Fahrrad', mod: 'keis Velo', trad: 'kais Velo' },
	{ de: 'keine Fahrkarte', mod: 'keis Billett', trad: 'kais Billett' },
	{ de: 'keine Geduld', mod: 'kei Geduld', trad: 'kai Geduld' },
	{ de: 'keine Angst', mod: 'kei Angscht', trad: 'kai Angscht' },
	{ de: 'keine Energie', mod: 'kei Energii', trad: 'kai Energyy' },
	{ de: 'kein Brot mehr', mod: 'kei Brot meh', trad: 'kai Broot mee' },
	{ de: 'keine Milch mehr', mod: 'kei Milch meh', trad: 'kai Milch mee' },
	{ de: 'keinen Kaffee mehr', mod: 'kei Kafi meh', trad: 'kai Kafi mee' },
	{ de: 'keine Kinder', mod: 'keini Chind', trad: 'kaini Kind' },
	{ de: 'keine Fragen mehr', mod: 'keini Froge meh', trad: 'kaini Frooge mee' },
	{ de: 'keine Probleme', mod: 'keini Problem', trad: 'kaini Problem' }
];

for (let si = 0; si < HABEN_SUBJS.length; si++) {
	const s = HABEN_SUBJS[si];
	for (let ni = 0; ni < NO_ITEMS.length; ni++) {
		const item = NO_ITEMS[ni];
		const t = TIME_ADVS[(si + ni) % 4]; // heute / morgen / heute Abend / am Samstag
		if ((si + ni) % 2 === 0) {
			add(
				`${s.de} ${s.aux[0]} ${t.de} leider ${item.de}.`,
				`${s.mod} ${s.aux[1]} ${t.mod} leider ${item.mod}.`,
				`${s.trad} ${s.aux[2]} ${t.trad} laider ${item.trad}.`,
				['negation', 'kein']
			);
		} else {
			add(
				`${s.de} ${s.aux[0]} ${item.de}.`,
				`${s.mod} ${s.aux[1]} ${item.mod}.`,
				`${s.trad} ${s.aux[2]} ${item.trad}.`,
				['negation', 'kein']
			);
		}
	}
}

// ============================================================================
// 6. Einkaufen, Essen, Wetter, Uhrzeiten & Basler Orte (kombinatorisch sauber)
// ============================================================================
const SHOP_ITEMS = [
	{ de: 'frisches Brot', mod: 'früsches Brot', trad: 'frisches Broot' },
	{ de: 'etwas Butter', mod: 'chli Anke', trad: 'glai Angge' },
	{ de: 'ein Stück Käse', mod: 'es Stuck Chäs', trad: 'e Stigg Kääs' },
	{ de: 'Kartoffeln und Zwiebeln', mod: 'Härdöpfel und Zibele', trad: 'Häärdepfel und Zibele' },
	{ de: 'einen warmen Kuchen', mod: 'e warme Chueche', trad: 'e waarme Kueche' },
	{ de: 'ein paar Kekse', mod: 'e paar Guetzli', trad: 'e paar Guetzli' },
	{ de: 'ein leckeres Eis', mod: 'e feini Glace', trad: 'e faini Glace' },
	{ de: 'eine Flasche Wein', mod: 'e Fläsche Wy', trad: 'e Fläsche Wyy' },
	{ de: 'eine Flasche Wasser', mod: 'e Fläsche Wasser', trad: 'e Fläsche Wasser' },
	{ de: 'ein kühles Bier', mod: 'es chüels Bier', trad: 'e kiels Bier' },
	{ de: 'Äpfel und Birnen', mod: 'Öpfel und Bire', trad: 'Epfel und Byre' },
	{ de: 'frische Tomaten', mod: 'früschi Tomate', trad: 'frischi Domaate' },
	{ de: 'zwei Croissants', mod: 'zwei Gipfeli', trad: 'zwai Gipfeli' },
	{ de: 'eine Zeitung', mod: 'e Zytig', trad: 'e Zytig' }
];

const SHOP_FRAMES = [
	(it) => [
		`Kannst du bitte ${it.de} mitbringen?`,
		`Chasch bitte ${it.mod} mitbringe?`,
		`Kasch bitte ${it.trad} mitbringe?`
	],
	(it) => [
		`Ich gehe schnell ${it.de} kaufen.`,
		`Ich gang schnäll ${it.mod} go chaufe.`,
		`Ych gang schnäll ${it.trad} go kaufe.`
	],
	(it) => [
		`Wir brauchen für morgen noch ${it.de}.`,
		`Mir bruche für morn no ${it.mod}.`,
		`Myr bruuche fyr moorn no ${it.trad}.`
	],
	(it) => [
		`Hast du schon ${it.de} geholt?`,
		`Hesch scho ${it.mod} gholt?`,
		`Hesch scho ${it.trad} ghoolt?`
	],
	(it) => [
		`Auf dem Tisch liegt ${it.de}.`,
		`Uf em Tisch ligt ${it.mod}.`,
		`Uff em Disch liggt ${it.trad}.`
	],
	(it) => [
		`In der Küche gibt es ${it.de}.`,
		`In dr Chuchi gits ${it.mod}.`,
		`In dr Kuchi gits ${it.trad}.`
	]
];

for (const it of SHOP_ITEMS) {
	for (const frame of SHOP_FRAMES) {
		const [de, mod, trad] = frame(it);
		add(de, mod, trad, ['shopping', 'food']);
	}
}

// Uhrzeiten (BS <-> DE: am Sibni / am Achti / am 20i <-> um 7 Uhr / um 8 Uhr / um 20 Uhr)
const CLOCK_TIMES = [
	{ de: 'um sechs Uhr', mod: 'am sächsi', trad: 'am säggsi' },
	{ de: 'um sieben Uhr', mod: 'am sibni', trad: 'am sibni' },
	{ de: 'um acht Uhr', mod: 'am achti', trad: 'am achti' },
	{ de: 'um neun Uhr', mod: 'am nüüni', trad: 'am nyyni' },
	{ de: 'um zehn Uhr', mod: 'am zähni', trad: 'am zääni' },
	{ de: 'um elf Uhr', mod: 'am elfi', trad: 'am elfi' },
	{ de: 'um zwölf Uhr', mod: 'am zwölfi', trad: 'am zwelfi' },
	{ de: 'um halb sieben', mod: 'am halbi sibni', trad: 'am halbi sibni' },
	{ de: 'um halb acht', mod: 'am halbi achti', trad: 'am halbi achti' },
	{ de: 'um halb neun', mod: 'am halbi nüüni', trad: 'am halbi nyyni' },
	{ de: 'um 18 Uhr', mod: 'am 18i', trad: 'am 18i' },
	{ de: 'um 19 Uhr', mod: 'am 19i', trad: 'am 19i' },
	{ de: 'um 20 Uhr', mod: 'am 20i', trad: 'am 20i' },
	{ de: 'um 21 Uhr', mod: 'am 21i', trad: 'am 21i' },
	{ de: 'am Mittag', mod: 'am Zmittag', trad: 'am Zmiddaag' },
	{ de: 'am Abend', mod: 'am Zobe', trad: 'am Zoobe' }
];

const CLOCK_FRAMES = [
	(c) => [
		`Wir treffen uns ${c.de} vor dem Bahnhof.`,
		`Mir träffe üs ${c.mod} vor em Bahnhof.`,
		`Myr dräffe yys ${c.trad} voor em Baanhoof.`
	],
	(c) => [
		`Das Konzert beginnt ${c.de}.`,
		`S Konzärt foht ${c.mod} aa.`,
		`S Konzäärt foot ${c.trad} aa.`
	],
	(c) => [
		`Ich bin spätestens ${c.de} wieder zurück.`,
		`Ich bi spöteschtens ${c.mod} wieder zrugg.`,
		`Ych bi speeteschtens ${c.trad} wyder zrugg.`
	],
	(c) => [
		`Der Zug fährt genau ${c.de} ab.`,
		`Dr Zug fahrt genau ${c.mod} ab.`,
		`Dr Zuug faart genau ${c.trad} ab.`
	],
	(c) => [
		`Kommst du ${c.de} bei uns vorbei?`,
		`Chunsch ${c.mod} bi üs verbi?`,
		`Kunnsch ${c.trad} by yys verbyy?`
	]
];

for (const c of CLOCK_TIMES) {
	for (const frame of CLOCK_FRAMES) {
		const [de, mod, trad] = frame(c);
		add(de, mod, trad, ['time', 'clock']);
	}
}

// Basler Orte & Unterwegs (Tram/Dram, Velo/Fahrrad, Billett/Fahrkarte)
const BASEL_DESTS = [
	{ de: 'an den Rhein', mod: 'an Rhy', trad: 'an Rhy' },
	{ de: 'auf den Marktplatz', mod: 'uf e Märtplatz', trad: 'uff e Määrtplatz' },
	{ de: 'an den Barfüsserplatz', mod: 'an Barfi', trad: 'an Barfi' },
	{ de: 'in den Zoo', mod: 'in Zolli', trad: 'in Zolli' },
	{ de: 'nach Riehen', mod: 'uf Rieche', trad: 'uff Rieche' },
	{ de: 'ins Kleinbasel', mod: 'ins Glaibasel', trad: 'ins Glaibasel' },
	{ de: 'in die Stadt', mod: 'in d Stadt', trad: 'in d Stadt' },
	{ de: 'zum Bahnhof SBB', mod: 'zum Bahnhof SBB', trad: 'zum Baanhoof SBB' },
	{ de: 'zum Badischen Bahnhof', mod: 'zum Badische Bahnhof', trad: 'zum Baadische Baanhoof' },
	{ de: 'ins Museum', mod: 'ins Museum', trad: 'ins Museeum' },
	{ de: 'ins Kino', mod: 'ins Kino', trad: 'ins Kino' },
	{ de: 'ins Restaurant', mod: 'ins Restaurant', trad: 'ins Reschdaurant' },
	{ de: 'nach Liestal', mod: 'uf Lieschtel', trad: 'uff Lieschtel' },
	{ de: 'nach Allschwil', mod: 'uf Allschwil', trad: 'uff Allschwil' }
];

const TRANSPORT = [
	{ de: 'mit dem Tram', mod: 'mit em Tram', trad: 'mit em Dram' },
	{ de: 'mit dem Fahrrad', mod: 'mit em Velo', trad: 'mit em Velo' },
	{ de: 'mit dem Bus', mod: 'mit em Bus', trad: 'mit em Buss' },
	{ de: 'mit dem Zug', mod: 'mit em Zug', trad: 'mit em Zuug' },
	{ de: 'zu Fuss', mod: 'z Fuess', trad: 'z Fuess' }
];

for (let di = 0; di < BASEL_DESTS.length; di++) {
	const d = BASEL_DESTS[di];
	for (let ti = 0; ti < TRANSPORT.length; ti++) {
		const tr = TRANSPORT[ti];
		if ((di + ti) % 2 === 0) {
			const when = TIME_ADVS[(di + ti) % TIME_ADVS.length];
			const verbDe = tr.de === 'zu Fuss' ? 'gehen' : 'fahren';
			const verbMod = tr.de === 'zu Fuss' ? 'gön' : 'fahre';
			const verbTrad = tr.de === 'zu Fuss' ? 'geen' : 'faare';
			add(
				`Wir ${verbDe} ${when.de} ${tr.de} ${d.de}.`,
				`Mir ${verbMod} ${when.mod} ${tr.mod} ${d.mod}.`,
				`Myr ${verbTrad} ${when.trad} ${tr.trad} ${d.trad}.`,
				['basel-places', 'transport']
			);
		} else {
			const when = TIME_ADVS[(di * 2 + ti) % TIME_ADVS.length];
			const verbDe = tr.de === 'zu Fuss' ? 'gehe' : 'fahre';
			const verbMod = tr.de === 'zu Fuss' ? 'gang' : 'fahr';
			const verbTrad = tr.de === 'zu Fuss' ? 'gang' : 'faar';
			add(
				`Ich ${verbDe} ${when.de} ${tr.de} ${d.de}.`,
				`Ich ${verbMod} ${when.mod} ${tr.mod} ${d.mod}.`,
				`Ych ${verbTrad} ${when.trad} ${tr.trad} ${d.trad}.`,
				['basel-places', 'transport']
			);
		}
	}
}

// Wetter & Gefühle / Adjektive
const WEATHER_SENTENCES = [
	['Heute ist es draussen sehr warm.', 'Hüt isch es dusse sehr warm.', 'Hyt isch es dusse seer waarm.'],
	['Morgen soll es den ganzen Tag regnen.', 'Morn soll es dr ganz Tag rägne.', 'Moorn soll es dr ganz Daag rägne.'],
	['Am Wochenende scheint endlich wieder die Sonne.', 'Am Wuchenänd schiint ändlig wieder d Sunne.', 'Am Wuchenänd schyynt ändlig wyder d Sunne.'],
	['Heute weht ein starker Wind am Rhein.', 'Hüt goht e starke Wind am Rhy.', 'Hyt goot e stargge Wind am Rhy.'],
	['Es ist schon dunkel draussen.', 'Es isch scho dunkel dusse.', 'Es isch scho dunggel dusse.'],
	['Im Frühling blühen überall die Bäume.', 'Im Früehlig blüehe überall d Bäum.', 'Im Frielig blieje yberall d Baim.'],
	['Im Herbst fallen die Blätter von den Bäumen.', 'Im Herbscht gheie d Bletter vo de Bäum.', 'Im Heerbscht ghaie d Bledder vo de Baim.'],
	['Ich bin heute wirklich sehr glücklich.', 'Ich bi hüt würklig sehr glücklig.', 'Ych bi hyt wirklig seer gligglig.'],
	['Ich bin nach der Arbeit ziemlich müde.', 'Ich bi noch dr Arbet ziemlig müed.', 'Ych bi nooch dr Aarbet zimlig mied.'],
	['Das war ein richtig schöner Tag heute.', 'Das isch e richtig schöne Tag gsii hüt.', 'Daas isch e richtig scheene Daag gsyy hyt.'],
	['Ich freue mich riesig auf die Ferien.', 'Ich freu mi riesig uf d Ferie.', 'Ych frai mi riesig uff d Feerie.'],
	['Das ist wirklich eine gute Nachricht!', 'Das isch würklig e gueti Nochricht!', 'Daas isch wirklig e gueti Noochricht!'],
	['Das kann ich mir gut vorstellen.', 'Das chani mer guet vorstelle.', 'Daas kani myr guet voorstelle.'],
	['Ich habe heute leider Kopfschmerzen.', 'Ich ha hüt leider Chopfweh.', 'Ych ha hyt laider Kopfwee.'],
	['Du siehst heute sehr gut aus!', 'Du gsehsch hüt sehr guet us!', 'Du gseesch hyt seer guet uuss!'],
	['Sei bitte vorsichtig auf der Strasse!', 'Bis bitte vorsichtig uf dr Stross!', 'Bis bitte voorsichtig uff dr Strooss!']
];
for (const [de, mod, trad] of WEATHER_SENTENCES) {
	add(de, mod, trad, ['weather', 'feelings']);
}

// Klisis & gesprochene Kontraktionen (systematisch für BS->DE & DE->BS!)
const KLISIS_SENTENCES = [
	['Ich habe es dir gesagt.', 'Hanis dir gsait.', 'Hanis dyr gsait.'],
	['Ich habe es ihm gegeben.', 'Hanis ihm gäh.', 'Hanis yym gää.'],
	['Ich habe es schon gesehen.', 'Hanis scho gseh.', 'Hanis scho gsee.'],
	['Ich habe es völlig vergessen.', 'Hanis völlig vergässe.', 'Hanis vellig vergässe.'],
	['Ich habe es gestern gekauft.', 'Hanis geschter kauft.', 'Hanis geschter kauft.'],
	['Hast du es schon gehört?', 'Heschs scho ghört?', 'Heschs scho gheert?'],
	['Hast du es dir überlegt?', 'Heschs dir überlegt?', 'Heschs dyr yberleggt?'],
	['Hast du es gefunden?', 'Heschs gfunde?', 'Heschs gfunde?'],
	['Gibst du es mir morgen zurück?', 'Gischmers morn zrugg?', 'Gischmyrs moorn zrugg?'],
	['Kannst du es mir kurz zeigen?', 'Chaschs mer churz zeige?', 'Kaschs myr kurz zaige?'],
	['Ich glaube, dass es heute noch regnet.', 'Ich glaub, ases hüt no rägnet.', 'Ych glaub, ases hyt no rägnet.'],
	['Ich hoffe, dass es dir bald besser geht.', 'Ich hoff, ases dir bald besser goht.', 'Ych hoff, ases dyr glyy besser goot.'],
	['Es ist schade, dass es schon vorbei ist.', 'Es isch schad, ases scho verbi isch.', 'Es isch schaad, ases scho verbyy isch.'],
	['Als ich das sah, musste ich lachen.', 'Woni das gseh ha, hani müesse lache.', 'Woni daas gsee ha, hani miesse lache.'],
	['Wenn ich morgen Zeit habe, rufe ich dich an.', 'Woni morn Zyt ha, lüti dir aa.', 'Woni moorn Zyt ha, lyti dyr aa.'],
	['Ich komme gleich vorbei.', 'Ich chum grad verbi.', 'Ych kumm graad verbyy.'],
	['Ich gehe jetzt schlafen.', 'Ich gang jetzt go schlofe.', 'Ych gang jetz go schloofe.'],
	['Das reicht mir vollkommen.', 'Das längt mer völlig.', 'Daas längt myr vellig.'],
	['Meinst du, das reicht für alle?', 'Mainsch, das längt für alli?', 'Mainsch, daas längt fyr alli?'],
	['Wir sollten langsam losgehen.', 'Mir sotte langsam losgoh.', 'Myr sotte langsam loosgoo.'],
	['Du solltest mehr Wasser trinken.', 'Du sottsch meh Wasser trinke.', 'Du sottsch mee Wasser dringge.'],
	['Das sollte kein Problem sein.', 'Das sott kei Problem sii.', 'Daas sott kai Problem syy.']
];
for (const [de, mod, trad] of KLISIS_SENTENCES) {
	add(de, mod, trad, ['klisis', 'spoken']);
}

// Nebensätze (weil, dass, wenn, obwohl)
const REASONS = [
	{ de: 'ich keine Zeit habe', mod: 'ich kei Zyt ha', trad: 'ych kai Zyt ha' },
	{ de: 'ich sehr müde bin', mod: 'ich sehr müed bi', trad: 'ych seer mied bi' },
	{ de: 'es draussen stark regnet', mod: 'es dusse stark rägnet', trad: 'es dusse stargg rägnet' },
	{ de: 'ich noch arbeiten muss', mod: 'ich no muess schaffe', trad: 'ych no muess schaffe' },
	{ de: 'der Zug Verspätung hat', mod: 'dr Zug Verspötig het', trad: 'dr Zuug Verspeetig het' },
	{ de: 'wir morgen früh aufstehen müssen', mod: 'mir morn früh müen ufstoh', trad: 'myr moorn frie mien uffstoo' },
	{ de: 'mein Fahrrad kaputt ist', mod: 'mis Velo kaputt isch', trad: 'myy Velo kabudd isch' },
	{ de: 'das Wetter so schön ist', mod: 's Wätter so schön isch', trad: 's Wätter so scheen isch' }
];
const MAIN_CLAUSES_WEIL = [
	{ de: 'Ich bleibe heute zu Hause', mod: 'Ich blib hüt deheim', trad: 'Ych blyb hyt dehaim' },
	{ de: 'Ich komme heute leider etwas später', mod: 'Ich chum hüt leider chli spöter', trad: 'Ych kumm hyt laider glai speeter' },
	{ de: 'Wir nehmen heute lieber das Tram', mod: 'Mir nähme hüt lieber s Tram', trad: 'Myr nääme hyt lieber s Dram' },
	{ de: 'Ich kann heute nicht mitkommen', mod: 'Ich cha hüt nid mitcho', trad: 'Ych kaa hyt nit mitkoo' }
];
for (const m of MAIN_CLAUSES_WEIL) {
	for (const r of REASONS.slice(0, 7)) {
		add(
			`${m.de}, weil ${r.de}.`,
			`${m.mod}, will ${r.mod}.`,
			`${m.trad}, wyll ${r.trad}.`,
			['subordinate', 'weil']
		);
	}
}

// ============================================================================
// Validierung gegen Holdout-Guard + dialectCheck + checkBsToDeOutput + PII
// ============================================================================
async function main() {
	const deBsGolden = await readJsonl(path.join(DATA_DIR, 'eval/de-bs-golden.jsonl'));
	const bsDeGolden = await readJsonl(path.join(DATA_DIR, 'eval/bs-de-golden.jsonl'));
	const holdout = buildHoldoutKeySet([...deBsGolden, ...bsDeGolden]);

	const seenDe = new Set();
	const accepted = [];
	let blockedHoldout = 0;
	let duplicates = 0;
	const rejected = [];

	for (let i = 0; i < rawCandidates.length; i++) {
		const row = rawCandidates[i];
		const key = normalizeLookupText(row.de);
		if (seenDe.has(key)) {
			duplicates += 1;
			continue;
		}
		seenDe.add(key);

		const triple = {
			id: `everyday-v2-${String(accepted.length + 1).padStart(4, '0')}`,
			entryType: 'phrase',
			de: row.de,
			bsModern: row.bs_modern,
			bsTraditional: row.bs_traditional,
			variantsModern: [],
			variantsTraditional: [],
			sourceName: 'Bebbisch.ch Everyday Conversational Corpus v2',
			sourceLicense: 'CC BY-SA 4.0',
			status: 'synthetic',
			weight: 1.0
		};

		if (overlapsHoldout(triple, holdout)) {
			blockedHoldout += 1;
			continue;
		}

		const check = validateTrainingTriple(triple);
		if (!check.ok) {
			rejected.push({ row, reasons: check.reasons });
			continue;
		}

		accepted.push({
			id: triple.id,
			entry_type: 'phrase',
			de: triple.de,
			bs_modern: triple.bsModern,
			bs_traditional: triple.bsTraditional,
			grammar_tags: row.grammar_tags,
			source_name: triple.sourceName,
			source_license: 'CC BY-SA 4.0',
			status: 'synthetic'
		});
	}

	await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
	const outText = accepted.map((r) => JSON.stringify(r)).join('\n') + '\n';
	await fs.writeFile(OUT_FILE, outText, 'utf8');

	console.log(`✅ Everyday Basel Corpus v2 erzeugt: ${OUT_FILE}`);
	console.log(`   Roh-Kandidaten:     ${rawCandidates.length}`);
	console.log(`   Akzeptiert (sauber): ${accepted.length}`);
	console.log(`   Duplikate entfernt: ${duplicates}`);
	console.log(`   Holdout blockiert:  ${blockedHoldout} (0 % Leakage garantiert)`);
	console.log(`   Qualitäts-Gate rej: ${rejected.length}`);
	if (rejected.length > 0) {
		console.log('   Beispiele verworfener Kandidaten (max. 10):');
		for (const item of rejected.slice(0, 10)) {
			console.log(`     - ${item.row.de} | MOD=${item.row.bs_modern} | TRAD=${item.row.bs_traditional} -> ${item.reasons.join('; ')}`);
		}
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
