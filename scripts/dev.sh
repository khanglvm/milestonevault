#!/usr/bin/env bash
# Start a local gnodev node with MilestoneVault loaded and demo accounts funded.
# Web UI: http://127.0.0.1:8888/r/nym-khanglvm001/milestonevault
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$ROOT/.tools/bin:$PATH"
export GNOROOT="${GNOROOT:-$ROOT/.tools/gno}"
KEYHOME="${KEYHOME:-$ROOT/.gnokey}"

accounts=()
while read -r name addr; do
  accounts+=(-add-account "$addr=1000000000000ugnot")
done < <(gnokey list -home "$KEYHOME" | sed -nE 's/^[0-9]+\. ([a-z0-9-]+) \(local\) - addr: (g1[a-z0-9]+).*/\1 \2/p')

exec gnodev local -C "$ROOT/gno" -no-watch -empty-blocks "${accounts[@]}" "$@"
