# Demo script

A walkthrough of about four minutes. It works on Onyx after `scripts/deploy-onyx.sh` has run, or locally after `scripts/dev.sh` and `scripts/seed.sh`. The commands below use the local chain. For Onyx, replace `-chainid dev -remote 127.0.0.1:26657` with `-chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443`, and the `http://127.0.0.1:8888` links with `https://onyx.testnets.gno.land`.

Before recording:

```sh
export PATH="$PWD/.tools/bin:$PATH" GNOROOT="$PWD/.tools/gno"
scripts/dev.sh            # terminal 1, leave running
scripts/seed.sh           # terminal 2, once
```

Keep three windows ready: a terminal in the repository root, a browser tab on the realm, and `web/index.html` in a second tab.

## 1. The problem (0:00 to 0:20)

Show the realm home page, http://127.0.0.1:8888/r/nym-khanglvm001/milestonevault.

Say: "Grants and bounties either pay at the end, so the builder carries the risk, or pay up front, so the funder does. MilestoneVault locks the budget in a Gno.land realm and releases it milestone by milestone, only when a quorum of reviewers approves the work."

Point at the totals row: locked now, paid to builders, refunded.

## 2. A vault in progress (0:20 to 1:10)

Click vault #2, "Security review of an escrow realm".

- The icon track shows milestone 1 released, milestone 2 in review, milestone 3 pending.
- Milestone 1: the proof link and two of two approvals.
- Milestone 2: "round 2". A reviewer asked for severity ratings, the builder resubmitted, and the votes started again from zero. One of two approvals so far.
- Scroll to the payout schedule: each row shows the share of the vault paid once that milestone is released.
- Escrow audit: locked equals paid plus refunded plus escrowed, and the realm's balance covers every open vault.

Say: "Every coin movement re-checks these books. If they don't balance, the transaction aborts."

## 3. Release a payout live (1:10 to 1:50)

In the terminal, show the builder's balance, then cast the deciding vote as the second reviewer:

```sh
node cli/mvault.mjs --network local balance $(gnokey list -home .gnokey | sed -nE 's/.*demo-builder \(local\) - addr: (g1[a-z0-9]+).*/\1/p')

gnokey maketx call -pkgpath gno.land/r/nym-khanglvm001/milestonevault -func ApproveMilestone \
  -args 2 -args 2 -gas-fee 100000ugnot -gas-wanted 60000000 -broadcast \
  -chainid dev -remote 127.0.0.1:26657 -home .gnokey demo-rev2
```

Run the balance command again: the builder received exactly 0.25 GNOT. Refresh vault #2: milestone 2 is released and the bar reads 80%.

Say: "The approval that reaches the quorum pays the builder in the same transaction. Nobody has to press a release button afterwards."

## 4. Reviewer inbox and actions in the page (1:50 to 2:20)

Open the builder's view from the People table, or go to `:u/<address>` for a reviewer. Show "Waiting for your review".

Back on vault #2, show the action area: the builder now sees a form to submit proof for milestone 3. On vault #1 (open bounty), show the "Claim vault" and "Cancel and refund" buttons. Click "Claim vault" to show the prefilled transaction page.

## 5. Create a vault (2:20 to 2:50)

On the home page click "Create a vault". The transaction page opens with sample arguments and `3000000ugnot` attached.

Say: "The deposit has to equal the milestone total exactly. A short, long or wrong-denomination deposit is refused, and CreateVault only accepts a direct call, so another realm can't fake the deposit."

The same command from the CLI:

```sh
node cli/mvault.mjs --network local tx create --title "Docs sprint" \
  --milestones "Outline=1000000|Final draft=2000000" --reviewers g1... --key demo-funder
```

## 6. Fair expiry (2:50 to 3:10)

Open `:guide` and point at step 6.

Say: "After the deadline the funder can take back what wasn't released. But if the builder submitted before the deadline, reviewers get 72 more hours to settle it, so on-time work still gets paid." Mention that `TestReviewGraceProtectsOnTimeWork` covers exactly this case.

## 7. Inspector page and CLI (3:10 to 3:40)

Switch to `web/index.html`, choose "Local gnodev" (or Onyx), click vault #2. Show the milestone list, the audit and the next-step commands, and copy one.

In the terminal:

```sh
node cli/mvault.mjs --network local show 2
```

## 8. Build on it (3:40 to 4:00)

Show `gno/p/khanglvm/escrow/escrow.gno` and the "Build on the escrow package" section.

Say: "The rules live in a pure package. It holds no coins, so any realm can import it and put milestone escrow behind a bounty board or a grants DAO. Reviewers can be realm addresses too, which means a DAO can sit on a review panel."

End on the test run:

```sh
cd gno && gno test ./...
```

Both packages print `ok`.
