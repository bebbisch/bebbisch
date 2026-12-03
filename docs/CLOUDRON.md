# Installation als Cloudron Community App

`Bebbisch.ch` ist direkt als **Cloudron Community App** vorbereitet — inklusive automatischer Updates, Managed PostgreSQL und Backups.

---

## 1. Einmalig auf GitHub: erstes Release bauen & Image öffentlich machen

1. Erstelle ein Release-Tag (z. B. `v0.6.0`) oder starte den Workflow **„CI & Cloudron Community App Release“** unter *GitHub → Actions* manuell (`workflow_dispatch`).
2. GitHub Actions baut automatisch das Docker-Image `ghcr.io/bebbisch/bebbisch:<version>` und aktualisiert `CloudronVersions.json`.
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
   - Das Standard-Speicherlimit (`1.5 GB`) ist bereits für den lokalen ONNX-CPU-Betrieb ausgelegt.

---

## 3. Empfohlen: Eigenes lokales ONNX-Modell ohne Fremd-API (CPU-only)

Sobald euer eigenes Modell über [`ml/README.md`](../ml/README.md) trainiert und als ONNX exportiert wurde, läuft Bebbisch.ch **100 % eigenständig auf der Cloudron-CPU** (ohne externe API-Keys oder laufende Kosten):

1. Öffne in Cloudron den **File Manager** der App `Bebbisch.ch`.
2. Bearbeite `/app/data/env` und setze entweder eine Hugging-Face-ID oder einen lokalen Ordner unter `/app/data/models/`:
   ```bash
   # Variante A: Vom eigenen Hugging-Face-Repo (wird einmalig in /app/data/model-cache gespeichert)
   LOCAL_ONNX_MODEL=patattzel/bebbisch-mt-v1-onnx
   LOCAL_ONNX_ARCH=byt5
   LOCAL_ONNX_DTYPE=q8
   BROWSER_ONNX_MODEL=patattzel/bebbisch-mt-v1-onnx
   BROWSER_ONNX_ARCH=byt5

   # Variante B: 100 % offline aus dem Cloudron-Dateisystem
   # LOCAL_ONNX_MODEL=/app/data/models/bebbisch-mt-v1-onnx
   ```
3. Starte die App in Cloudron neu — `/api/health` zeigt jetzt `localOnnxConfigured: true`.

---

## 4. Optional / Fallback: Externe OpenAI-kompatible Server-KI (z. B. Apertus)

Wenn kein `LOCAL_ONNX_MODEL` gesetzt ist, kann weiterhin optional ein externer OpenAI-kompatibler Endpunkt in `/app/data/env` eingetragen werden:

```bash
LLM_API_URL=https://api.infomaniak.com/1/ai/<product_id>/openai/v1
LLM_API_KEY=dein-geheimer-key
LLM_MODEL=swiss-ai/apertus-70b-instruct
```
