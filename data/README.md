# Sprachdaten (`data/`)

In diesem Verzeichnis sammeln wir offene, strukturierte Sprachdaten für **modernes Baslerdütsch** und **traditionelles Baseldytsch** unter der Lizenz [CC BY-SA 4.0](../DATA_LICENSE.md).

## Beispiel-Format

Ein einzelner Eintrag in JSON sieht aktuell so aus (siehe [`examples/starter-phrases.json`](examples/starter-phrases.json)):

```json
{
  "id": "bs-0001",
  "de": "Ich spreche Baseldeutsch.",
  "bs_modern": "Ich red Baslerdütsch.",
  "bs_traditional": "Ych reed Baseldytsch.",
  "variants": {
    "bs_modern": ["I red Baslerdütsch."],
    "bs_traditional": ["I reed Baseldytsch."]
  },
  "grammar_tags": ["entrundung", "vokallaenge"],
  "notes": "Im traditionellen Baseldytsch ist die Entrundung (ü → y) ein zentrales Merkmal."
}
```

## Felder

| Feld | Pflicht | Beschreibung |
| :--- | :---: | :--- |
| `id` | ja | Eindeutige Kennung des Eintrags |
| `de` | ja | Hochdeutsche Referenz (Schweizer Standarddeutsch, ohne `ß`) |
| `bs_modern` | ja | Natürliches, heutiges Baslerdütsch |
| `bs_traditional` | ja | Traditionelles Baseldytsch (klassische Lautung & Grammatik) |
| `variants` | nein | Weitere gebräuchliche Schreibweisen oder Formulierungen |
| `grammar_tags` | nein | Schlagwörter zu sprachlichen Phänomenen (z. B. `entrundung`, `k-anlaut`, `lexik`) |
| `notes` | nein | Kurze Erklärung für Lernende oder zur Herkunft/Grammatik |
