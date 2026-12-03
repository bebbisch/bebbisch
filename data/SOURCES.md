# Offene Sprachquellen & Quellenangaben (`data/`)

Alle Sprachdaten in `data/` stehen unter **[CC BY-SA 4.0](../DATA_LICENSE.md)** oder stammen aus nachweislich kompatiblen, frei lizenzierten / gemeinfreien Quellen.

## Eingebundene Quellen & Pflichtangaben (Attribution)

| Datei | Inhalt | Lizenz | Pflichtangabe / Quelle |
| :--- | :--- | :--- | :--- |
| `examples/starter-phrases.json` | 5 Starter-Sätze | CC BY-SA 4.0 | Bebbisch.ch Contributors |
| `core-phrases.json` | 100 kuratierte Alltagssätze & Redewendungen (Modern & Traditionell) | CC BY-SA 4.0 | Bebbisch.ch Contributors |
| `core-glossary.json` | 172 kuratierte Basler Kernvokabeln (Substantive, Verben, Adjektive, Funktionswörter) | CC BY-SA 4.0 | Bebbisch.ch Contributors |
| `expanded-verbs.json` | 112 Verben, Partizipien, Modalverben & Konjunktiv-Formen (`community`) | CC BY-SA 4.0 | Bebbisch.ch Contributors |
| `expanded-vocabulary.json` | 140 Alltagsbegriffe, Quartiere, Zeiten & Zahlen (`community`) | CC BY-SA 4.0 | Bebbisch.ch Contributors |
| `expanded-phrases.json` | 80 thematische Alltagssätze für RAG & Wörterbuch (`community`) | CC BY-SA 4.0 | Bebbisch.ch Contributors |
| `eval/de-bs-golden.jsonl` | 60 DE→BS-Testsätze für Regressionstests (`npm run eval`) | CC BY-SA 4.0 | Bebbisch.ch Contributors |
| `imported/open-sources.json` | Live-Import aus SDS (`BA 1` Basel), BS/BL-Ortsnamen, Deutschem Wiktionary & Idiotikon-Belegen | **CC BY-SA 4.0** | Siehe Einzelangaben unten |
| `imported/wikipedia-baseldytsch-samples.jsonl` | 635 Beispielsätze aus `Kategorie:Artikel uf Baseldytsch` (für Phase 2 / Evaluierung) | **CC BY-SA 4.0** | Autoren der Alemannischen Wikipedia (`als.wikipedia.org`) |

### Verwendete Drittquellen (CC BY-SA 4.0)

1. **Sprachatlas der deutschen Schweiz (SDS)**  
   - **Attribution:** *Sprachatlas der deutschen Schweiz (SDS) – https://sprachatlas.ch. Digitalisiert vom Schweizerischen Idiotikon.*  
   - **Lizenz:** CC BY-SA 4.0 (REST-API: https://api.sprachatlas.ch/static/api/docs/index.html)  
   - **Verwendung:** Wortkarten für Aufnahmeort **BA 1 (Basel)** als Startbasis im Community-Abstimmungsstatus (`status: "community"`).

2. **Schweizerisches Idiotikon digital**  
   - **Attribution:** *Schweizerisches Idiotikon `<Band>`, `<Spalte>`. https://www.idiotikon.ch*  
   - **Lizenz:** CC BY-SA 4.0 (REST-API: https://digital.idiotikon.ch/api/docs/)  
   - **Verwendung:** Lexikalische Belege & Direktlinks im `notes`-Feld.

3. **Alemannische Wikipedia (`als.wikipedia.org`)**  
   - **Attribution:** Autoren der Alemannischen Wikipedia (`Kategorie:Artikel_uf_Baseldytsch`, `Gemeinden_des_Kantons_Basel-Stadt`, `Gemeinden_des_Kantons_Basel-Landschaft` & `Wort:Schweizer_Vokabeln`).  
   - **Lizenz:** CC BY-SA 4.0.

4. **Deutsches Wiktionary (`de.wiktionary.org`)**  
   - **Attribution:** Autoren des Deutschen Wiktionary (Abschnitt *Dialektausdrücke → Baseldeutsch*, Links je Eintrag im Feld `source_url`).  
   - **Lizenz:** CC BY-SA 4.0 / GFDL.

## Bewusst ausgeschlossene Quellen (nicht CC BY-SA 4.0-kompatibel)

Folgende bekannte Schweizerdeutsch-Korpora und Werke werden **nicht** in `data/` importiert:
- **Non-Commercial / Research-Only Korpora:** *SwissDial* (ETH), *ArchiMob* (UZH, CC BY-NC-SA), *SwissCrawl* (CC BY-NC), *STT4SG-350 / SDS-200* (META-SHARE NonCommercial NoRedistribution), *What's up, Switzerland?*, *Swiss SMS Corpus*.
- **Urheberrechtlich geschützte Verlagswerke:** *Baseldeutsch-Wörterbuch* (Suter), *Neues Baseldeutsch-Wörterbuch* (Christoph Merian Verlag), *Baselbieter Wörterbuch* sowie private Dialekt-Websites ohne offene Lizenz.

## Daten aktualisieren (Reproduzierbarer Import)

```bash
# Glossar-Einträge aus SDS (Basel BA 1), Wiktionary, Alemannic Wiki & Idiotikon aktualisieren:
npm run data:import

# Zusätzlich Baseldytsch-Beispielsätze aus der Alemannischen Wikipedia exportieren:
npm run data:import:corpus
```
