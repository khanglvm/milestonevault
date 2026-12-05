#!/usr/bin/env bash
# Deploy MilestoneVault to the Onyx testnet (chain onyx-1) and seed demo vaults.
#
# Onyx facts this script relies on (checked against v1.8.1-rc.1, commit 296f29ac3):
#   - Namespaces are enforced. Self-service names must match nym-<5-13 letters><3 digits>,
#     so the deployer registers nym-khanglvm001 (free) through r/sys/namereg/v0.
#   - code_submission_policy is "inert": addpkg parks the package until the gpao
#     oracle type-checks it and sends MsgEnablePackage. The realm imports the
#     package, so the package must be enabled before the realm is submitted.
#   - Gas price is 1ugnot per 1000 gas; storage costs 100ugnot per byte.
#
# Needs about 15 GNOT on the deployer key (measured: 5.3 GNOT package storage,
# 3.9 GNOT realm storage, 1 GNOT locked in demo vaults, 3 GNOT gas for demo keys).
# Every step is skipped when already done, so rerunning after a failure is safe.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$ROOT/.tools/bin:$PATH"
KEYHOME="${KEYHOME:-$ROOT/.gnokey}"
KEY="${KEY:-milestonevault-deployer}"
REMOTE="${REMOTE:-https://rpc.onyx.testnets.gno.land:443}"
CHAINID="${CHAINID:-onyx-1}"
NAME="${NAME:-nym-khanglvm001}"
PPATH="gno.land/p/$NAME/escrow/v0"
RPATH="gno.land/r/$NAME/milestonevault"
SEED="${SEED:-1}"

addr() { gnokey list -home "$KEYHOME" | sed -nE "s/^[0-9]+\. $1 \(local\) - addr: (g1[a-z0-9]+).*/\1/p"; }
DEPLOYER="$(addr "$KEY")"

sign() { gnokey "$@" -broadcast -chainid "$CHAINID" -remote "$REMOTE" -home "$KEYHOME" -insecure-password-stdin "$KEY" < "$KEYHOME/password"; }

qeval() {
  curl -s -m 20 "$REMOTE/abci_query?path=%22vm/qeval%22&data=%22$(printf '%s' "$1" | base64)%22" |
    python3 -c 'import sys,json,base64; r=json.load(sys.stdin)["result"]["response"]["ResponseBase"]; print(base64.b64decode(r["Data"] or b"").decode())'
}

live() { # true once the package is enabled and readable
  curl -s -m 20 "$REMOTE/abci_query?path=%22vm/qfile%22&data=%22$(printf '%s' "$1" | base64)%22" |
    python3 -c 'import sys,json; r=json.load(sys.stdin)["result"]["response"]["ResponseBase"]; sys.exit(0 if not r.get("Error") and r.get("Data") else 1)'
}

wait_live() {
  echo "Waiting for gpao to enable $1 ..."
  for _ in $(seq 1 60); do
    if live "$1"; then echo "  live: $1"; return 0; fi
    sleep 5
  done
  echo "  $1 is still parked after 5 minutes. Check the tx result or the gpao status page." >&2
  return 1
}

balance() { gnokey query "bank/balances/$1" -remote "$REMOTE" 2>/dev/null | sed -nE 's/^data: "([0-9]*)ugnot".*/\1/p'; }

echo "Deployer: $DEPLOYER"
BAL="$(balance "$DEPLOYER")"; BAL="${BAL:-0}"
echo "Balance:  $BAL ugnot"
if [ "$BAL" -lt 15000000 ]; then
  echo "Fund $DEPLOYER with at least 20 GNOT at https://faucet.gno.land (Onyx), then rerun." >&2
  exit 1
fi

# 1. Namespace
OWNER="$(qeval "gno.land/r/sys/users.ResolveName(\"$NAME\")")"
if [[ "$OWNER" == *"\"$DEPLOYER\""* ]]; then
  echo "Name $NAME already belongs to the deployer"
else
  echo "Registering $NAME"
  sign maketx call -pkgpath gno.land/r/sys/namereg/v0 -func Register -args "$NAME" \
    -gas-fee 60000ugnot -gas-wanted 60000000
fi

# 2. Package, then realm (the realm imports the package)
deploy() { # dir pkgpath
  if live "$2"; then echo "Already live: $2"; return 0; fi
  echo "Submitting $2"
  sign maketx addpkg -pkgdir "$1" -pkgpath "$2" -max-deposit 15000000ugnot \
    -gas-fee 150000ugnot -gas-wanted 150000000 || true
  wait_live "$2"
}
deploy "$ROOT/gno/p/khanglvm/escrow" "$PPATH"
deploy "$ROOT/gno/r/khanglvm/milestonevault" "$RPATH"

# 3. Demo vaults
COUNT="$(qeval "$RPATH.VaultCount()")"
if [ "$SEED" = "1" ] && [[ "$COUNT" == "(0 int)"* ]]; then
  for k in demo-builder demo-rev1 demo-rev2; do
    a="$(addr "$k")"
    if [ "$(balance "$a")" = "" ]; then
      echo "Funding $k ($a) with 1 GNOT for gas"
      sign maketx send -to "$a" -send 1000000ugnot -gas-fee 10000ugnot -gas-wanted 10000000
    fi
  done
  REMOTE="$REMOTE" CHAINID="$CHAINID" PKG="$RPATH" FUNDER_KEY="$KEY" \
    GAS_FEE=60000ugnot GAS_WANTED=60000000 "$ROOT/scripts/seed.sh"
fi

echo
echo "Live:"
echo "  https://onyx.testnets.gno.land/r/$NAME/milestonevault"
echo "  https://onyx.testnets.gno.land/p/$NAME/escrow/v0"
