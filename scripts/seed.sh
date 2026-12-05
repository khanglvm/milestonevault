#!/usr/bin/env bash
# Seed two demo vaults with real gnokey transactions.
#
#   Vault A: an open bounty nobody has claimed yet.
#   Vault B: an assigned security review. Milestone 1 is released by a 2-of-2
#            quorum, milestone 2 went through a revision request and is back
#            in review with one approval.
#
# Local (default):  scripts/seed.sh
# Onyx:             REMOTE=https://rpc.onyx.testnets.gno.land:443 CHAINID=onyx-1 \
#                   FUNDER_KEY=milestonevault-deployer scripts/seed.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$ROOT/.tools/bin:$PATH"
KEYHOME="${KEYHOME:-$ROOT/.gnokey}"
REMOTE="${REMOTE:-127.0.0.1:26657}"
CHAINID="${CHAINID:-dev}"
PKG="${PKG:-gno.land/r/nym-khanglvm001/milestonevault}"
GAS_FEE="${GAS_FEE:-100000ugnot}"
GAS_WANTED="${GAS_WANTED:-50000000}"
FUNDER_KEY="${FUNDER_KEY:-demo-funder}"

addr() { gnokey list -home "$KEYHOME" | sed -nE "s/^[0-9]+\. $1 \(local\) - addr: (g1[a-z0-9]+).*/\1/p"; }

call() {
  local key="$1"; shift
  echo "→ $key: $*" >&2
  gnokey maketx call -pkgpath "$PKG" "$@" \
    -gas-fee "$GAS_FEE" -gas-wanted "$GAS_WANTED" -broadcast \
    -chainid "$CHAINID" -remote "$REMOTE" \
    -home "$KEYHOME" -insecure-password-stdin "$key" < "$KEYHOME/password"
}

# Pull the returned vault id out of gnokey's "(3 int)" output.
vault_id() { sed -nE 's/^\(([0-9]+) int\).*/\1/p'; }

BUILDER="$(addr demo-builder)"
R1="$(addr demo-rev1)"; R2="$(addr demo-rev2)"; R3="$(addr demo-rev3)"

A=$(call "$FUNDER_KEY" -func CreateVault \
  -args "Onboarding guide for new realm builders" -args "" -args "$R1,$R2,$R3" -args 2 \
  -args "Outline and examples=100000|Full draft=250000|Final edit and publish=150000" -args 336 \
  -send 500000ugnot | tee /dev/stderr | vault_id)
echo "Vault A = $A" >&2

B=$(call "$FUNDER_KEY" -func CreateVault \
  -args "Security review of an escrow realm" -args "$BUILDER" -args "$R1,$R2" -args 2 \
  -args "Threat model=150000|Findings report=250000|Fix verification=100000" -args 720 \
  -send 500000ugnot | tee /dev/stderr | vault_id)
echo "Vault B = $B" >&2

call demo-builder -func ClaimVault -args "$B" >/dev/null
call demo-builder -func SubmitMilestone -args "$B" -args 1 -args "https://github.com/khanglvm/milestonevault/blob/main/docs/threat-model.md" >/dev/null
call demo-rev1 -func ApproveMilestone -args "$B" -args 1 >/dev/null
call demo-rev2 -func ApproveMilestone -args "$B" -args 1 >/dev/null
call demo-builder -func SubmitMilestone -args "$B" -args 2 -args "https://github.com/khanglvm/milestonevault/issues/1" >/dev/null
call demo-rev2 -func RequestRevision -args "$B" -args 2 -args "Add a severity rating and a reproduction step to each finding" >/dev/null
call demo-builder -func SubmitMilestone -args "$B" -args 2 -args "https://github.com/khanglvm/milestonevault/issues/2" >/dev/null
call demo-rev1 -func ApproveMilestone -args "$B" -args 2 >/dev/null

echo "Seeded vaults $A and $B on $CHAINID" >&2
