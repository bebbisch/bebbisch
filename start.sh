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

# Create an optional env file template in persistent /app/data on first boot
if [[ ! -f /app/data/env ]]; then
    cat <<'EOF' > /app/data/env
# Optionale Konfiguration für Bebbisch.ch (nach Änderungen App in Cloudron neu starten)
# OpenAI-kompatibler Endpunkt (z. B. Apertus via Infomaniak / Swiss AI / Ollama):
# LLM_API_URL=https://api.infomaniak.com/1/ai/<product_id>/openai/v1
# LLM_API_KEY=dein-api-key
# LLM_MODEL=swiss-ai/apertus-70b-instruct
EOF
fi

# Load optional custom env settings from /app/data/env
set -a
# shellcheck disable=SC1091
source /app/data/env
set +a

chown -R cloudron:cloudron /app/data

echo "==> Starting Bebbisch.ch on port ${PORT}..."
exec gosu cloudron:cloudron node /app/code/build/index.js
