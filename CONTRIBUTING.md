# Mitmachen bei Bebbisch.ch

Schön, dass du mithelfen möchtest! `Bebbisch.ch` lebt von Menschen, die die Basler Mundart lieben, sprechen, erforschen oder einfach Lust auf ein offenes Community-Projekt haben.

---

## Wie du beitragen kannst

### 1. Sprachdaten & Übersetzungen (auch ohne Programmierkenntnisse!)
- Eröffne ein **Issue** mit einem neuen Satz, einer Redewendung oder einer Korrektur.
- Gib nach Möglichkeit an, ob es sich um **modernes Baslerdütsch** oder **traditionelles Baseldytsch** handelt.
- Erkläre kurz den Kontext oder sprachliche Besonderheiten (z. B. Aussprache, Herkunft, typischer Gebrauch).

### 2. Code, UI/UX & KI/NLP
- Schau in die offenen Issues und die [Roadmap](docs/ROADMAP.md).
- Erstelle für größere Änderungen vorab ein kurzes Issue zur Abstimmung.
- Arbeite in einem Fork oder Feature-Branch und öffne einen Pull Request gegen `main`.

---

## Richtlinien für Mundart-Einträge

Schweizerdeutsch hat keine amtliche Rechtschreibung. Damit der Datensatz konsistent und für Mensch & Maschine nutzbar bleibt, halten wir uns an folgende Grundsätze:

1. **Zwei Stile klar unterscheiden:**
   - **`bs_modern` (Modernes Baslerdütsch):** Natürliche Alltagssprache, wie sie heute in Basel gesprochen und geschrieben wird.
   - **`bs_traditional` (Traditionelles Baseldytsch):** Klassische Lautung und Formen (z. B. Entrundung *ü → y*, *ö → e*, niederalemannisches *k-* statt *ch-* am Wortanfang, traditioneller Wortschatz und Grammatik).
2. **Varianten zulassen statt streiten:** Wenn es mehrere echte, gebräuchliche Formen gibt, bilden wir sie als `variants` ab, statt eine einzige Schreibweise dogmatisch durchzudrücken.
3. **Echtes Alltags- und Kultursprachgut:** Natürliche ganze Sätze sind besonders wertvoll (für Kontext, Grammatik und spätere KI-Modelle).
4. **Kein Copy-Paste aus geschützten Werken:** Bitte **keine** Einträge aus urheberrechtlich geschützten Wörterbüchern oder Verlagsbüchern übernehmen. Alle Beiträge müssen eigenständig formuliert sein und stehen unter [CC BY-SA 4.0](DATA_LICENSE.md).

---

## Pull-Request-Checkliste

- [ ] Mein Beitrag ist eigenständig verfasst (keine geschützten Quellen kopiert).
- [ ] Bei Datenänderungen in `data/`: JSON ist valide und folgt dem Schema in [`data/README.md`](data/README.md).
- [ ] Ich bin einverstanden, dass Code unter MIT und Sprachdaten unter CC BY-SA 4.0 veröffentlicht werden.
