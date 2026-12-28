#!/usr/bin/env bash
set -euo pipefail
export HOST=127.0.0.1 PORT="${PORT:-4193}"
export ORIGIN="http://$HOST:$PORT"
mkdir -p .cache
node build &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..30}; do
  if curl -fsS "$ORIGIN/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
kill -0 "$pid"
node scripts/smoke.mjs "$ORIGIN"
args=(--url="$ORIGIN")
if [[ "$1" == onnx ]]; then
  args+=(--expect-model="$LOCAL_ONNX_MODEL" --expect-revision="$LOCAL_ONNX_REVISION")
  npm run eval:all -- "${args[@]}" --raw --out=.cache/eval-raw.json
  args+=(--expect-count=156)
fi
npm run eval:all -- "${args[@]}" --out=".cache/eval-$1.json"
