#!/usr/bin/env bash
# Offline functional gates after dependencies have been installed.
set -euo pipefail
cd "$(dirname "$0")/.."
python -m pip check
python -m pytest -q tests/test_security.py tests/test_planner.py tests/test_geo_provider.py
export NODE_PATH="${NODE_PATH:-$PWD/tests/node_modules}"
node tests/test_migration.cjs
(cd frontend && npm run build && test ! -e dist/qa/preview.html)
if [[ -n "${CHROMIUM_PATH:-}" || "${RUN_BROWSER_TESTS:-}" == "true" ]]; then
  (cd frontend && ./node_modules/.bin/vite --host 127.0.0.1 --port 5173 --strictPort) &
  pid=$!; trap 'kill "$pid" 2>/dev/null || true' EXIT
  for _ in {1..20}; do curl -fsS http://127.0.0.1:5173/qa/preview.html >/dev/null 2>&1 && break; sleep 1; done
  node tests/test_ui_smoke.cjs
else
  echo "Browser smoke test not run: set RUN_BROWSER_TESTS=true with Playwright Chromium installed, or set CHROMIUM_PATH."
fi
