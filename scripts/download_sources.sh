#!/usr/bin/env bash
# Download the latest Goonberg Data pack and the Forever item tables. Does not rebuild.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
exec node --experimental-strip-types analysis/update.ts --download-only
