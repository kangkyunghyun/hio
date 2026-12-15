#!/usr/bin/env bash
# Runs tests/muse-composer.js: the Muse input box finder (adapters/muse/composer.js) on made-up trees, under node.
# Skipped when node is missing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
if ! command -v node >/dev/null; then echo "muse composer finder: skipped (node not found)"; exit 0; fi
node "$here/muse-composer.js"
