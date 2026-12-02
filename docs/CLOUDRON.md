# Installation als Cloudron Community App

`Bebbisch.ch` ist direkt als **Cloudron Community App** vorbereitet — inklusive automatischer Updates, Managed PostgreSQL und Backups.

---

## 1. Einmalig auf GitHub: erstes Release bauen & Image öffentlich machen

1. Erstelle ein Release-Tag (z. B. `v0.1.0`) oder starte den Workflow **„CI & Cloudron Community App Release“** unter *GitHub → Actions* manuell (`workflow_dispatch`).
2. GitHub Actions baut automatisch das Docker-Image `ghcr.io/bebbisch/bebbisch:0.1.0` und aktualisiert `CloudronVersions.json`.
3. **Wichtig (einmalig):** Gehe in der GitHub-Organisation `bebbisch` auf **Packages → `bebbisch` → Package settings → Change visibility → Public**, damit dein Cloudron-Server das Image ohne Login ziehen kann.

---

## 2. In Cloudron installieren (mit Auto-Updates!)

1. Öffne dein Cloudron-Dashboard.
2. Klicke auf **App Store → Add custom app → Community app** (bzw. per CLI: `cloudron install --versions-url ...`).
3. Füge folgende Versions-URL ein:
   ```text
   https://raw.githubusercontent.com/bebbisch/bebbisch/main/CloudronVersions.json
   ```
4. Wähle deine Domain (z. B. `bebbisch.ch`) und installiere die App.
   - Cloudron legt automatisch die **PostgreSQL-Datenbank** an, richtet SSL ein und prüft `/api/health`.
   - Bei jedem neuen Git-Tag (`v0.2.0`, `v0.3.0`, ...) aktualisiert Cloudron die App automatisch inkl. vorherigem Backup.

---

## 3. Optional: Server-KI (z. B. Apertus) konfigurieren

Die App funktioniert ab Start sofort mit dem **Community-Glossar** und dem **Im-Browser-Modus (WebGPU/WASM)**.

Wenn du zusätzlich eine Server-KI (z. B. **Apertus** über Infomaniak AI oder einen eigenen OpenAI-kompatiblen Endpunkt) aktivieren möchtest:

1. Öffne in Cloudron den **File Manager** der App `Bebbisch.ch`.
2. Bearbeite die automatisch angelegte Datei `/app/data/env`:
   ```bash
   LLM_API_URL=https://api.infomaniak.com/1/ai/<product_id>/openai/v1
   LLM_API_KEY=dein-geheimer-key
   LLM_MODEL=swiss-ai/apertus-70b-instruct
   ```
3. Starte die App in Cloudron neu — fertig!
