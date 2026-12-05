#!/usr/bin/env bash
# Build gno, gnokey and gnodev from the exact release Onyx runs, into .tools/bin.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TAG="${GNO_TAG:-v1.8.1-rc.1}" # Onyx (onyx-1) runs v1.8.1-rc.1, commit 296f29ac3
GO="${GO:-$(command -v go || echo /opt/homebrew/bin/go)}"

mkdir -p "$ROOT/.tools/bin"
if [ ! -d "$ROOT/.tools/gno/.git" ]; then
  git clone --depth 1 --branch "$TAG" https://github.com/gnolang/gno.git "$ROOT/.tools/gno"
fi
cd "$ROOT/.tools/gno"
echo "gno checkout: $(git describe --tags) $(git rev-parse --short HEAD)"
GOBIN="$ROOT/.tools/bin" "$GO" install ./gnovm/cmd/gno ./gno.land/cmd/gnokey
(cd contribs/gnodev && GOBIN="$ROOT/.tools/bin" "$GO" install .)
ls "$ROOT/.tools/bin"
echo "Add to your shell: export PATH=\"$ROOT/.tools/bin:\$PATH\" GNOROOT=\"$ROOT/.tools/gno\""
