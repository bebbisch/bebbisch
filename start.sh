#!/bin/bash
set -euo pipefail

export NODE_ENV=production
export HOST=0.0.0.0
export PORT=3000
export BODY_SIZE_LIMIT=1048576

# Cloudron sets CLOUDRON_APP_ORIGIN (e.g. https://bebbisch.ch) – required for SvelteKit CSRF protection
if [[ -n "${CLOUDRON_APP_ORIGIN:-}" ]]; then
    export ORIGIN="${CLOUDRON_APP_ORIGIN}"
fi

mkdir -p /app/data

# Persist a stable random session secret across container restarts
if [[ ! -f /app/data/.session_secret ]]; then
    node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > /app/data/.session_secret
    chmod 600 /app/data/.session_secret
fi
export SESSION_SECRET="$(cat /app/data/.session_secret)"

# Create an optional env file template in persistent /app/data on first boot
if [[ ! -f /app/data/env ]]; then
    cat <<'EOF' > /app/data/env
# Optionale Konfiguration für Bebbisch.ch (nach Änderungen App in Cloudron neu starten)
# OpenAI-kompatibler Endpunkt (z. B. Public AI / Infomaniak / Ollama):
# LLM_API_URL=https://api.publicai.co/v1
# LLM_API_KEY=dein-api-key
# LLM_MODEL=swiss-ai/apertus-v1.5-70b
# LLM_FALLBACK_MODEL=swiss-ai/apertus-v1.5-8b   # Optionales Ausweichmodell bei 5xx/Timeout (bei Public AI 70b→8b automatisch aktiv; "none" deaktiviert)
#
# Optional: Moderation & Community-Verhalten
# COMMUNITY_DIRECT_REVIEW=false   # true = PII-geprüfte Einträge sofort in Community-Abstimmung
# ADMIN_EMAILS=                   # leer = alle über Cloudron OIDC berechtigten User dürfen moderieren
EOF
fi

# Load optional custom env settings from /app/data/env
set -a
# shellcheck disable=SC1091
source /app/data/env
set +a

export EVAL_REGRESSION_PATH="/app/data/de-bs-regressions.jsonl"
chown -R cloudron:cloudron /app/data

echo "==> Starting Bebbisch.ch on port ${PORT}..."
exec gosu cloudron:cloudron node /app/code/build/index.js
