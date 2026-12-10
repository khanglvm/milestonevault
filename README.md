# MilestoneVault

MilestoneVault is milestone escrow for grants, bounties and freelance work on Gno.land. A funder locks the whole budget in a realm, a builder delivers the milestones in order, and each payout is released only after a quorum of reviewers approves the delivered work. Whatever is still unreleased after the deadline goes back to the funder.

It has two parts. A pure package, `gno.land/p/nym-khanglvm001/escrow/v0`, holds the rules and never touches coins, so any realm can import it. A realm, `gno.land/r/nym-khanglvm001/milestonevault`, holds the coins and serves an interactive gnoweb page. A zero-dependency CLI and a static inspector page read the same on-chain state.

| | |
|---|---|
| Demo walkthrough | [Watch the 60-second walkthrough (MP4)](https://khanglvm.github.io/milestonevault/docs/demo-walkthrough.mp4) ([repo copy](docs/demo-walkthrough.mp4)) |
| Demo film | 60-second demo film (YouTube): https://youtu.be/b11A89lyekg |
| Live web inspector | https://khanglvm.github.io/milestonevault/ |
| Realm on Onyx | https://onyx.testnets.gno.land/r/nym-khanglvm001/milestonevault |
| Package on Onyx | https://onyx.testnets.gno.land/p/nym-khanglvm001/escrow/v0 |
| Chain | Onyx testnet, `onyx-1`, running Gno `v1.8.1-rc.1` (commit `296f29ac3`) |
| Tests | 29/29 passing (`gno test -v ./...` in `gno/`: 16 package, 13 realm) |
| Security audit | CrossCheck Grade A (0 findings; bounded `renderUser` traversal and checked `int64` escrow sums) |

## Live deployment on Onyx

Deployed on `onyx-1` under namespace `nym-khanglvm001` (deployer `g1d74q3dqmwysvyev0qdu9flf8gtwl06ylyvyg9w`):

| Step | Height | Transaction hash |
|---|---:|---|
| Register `nym-khanglvm001` | 1751425 | `cD53VPd/CI/PNPVgPlTCM3yC1vU+TNPzZfEuhfjkrzU=` |
| Deploy `gno.land/p/nym-khanglvm001/escrow/v0` | 1751427 | `yh17Kf+Ybdn5ApR3N706YyR1ZAX5zzNsow+0X/BpZk4=` |
| Deploy `gno.land/r/nym-khanglvm001/milestonevault` | 1751435 | `X1U8BzFnoj6bFEyA1tY5/2nYuNk1Bkn5MqWVPtmoznc=` |
| Seed Vault #1 (open bounty, 0.5 GNOT) | 1751450 | `ZMCQkyUBVq9K5cL8JVRcN/DTKWD9p6jbBlGO+RMrSLk=` |
| Seed Vault #2 (active review, 0.5 GNOT; milestone 1 paid) | 1751451 | `tHYbd+4xQzrjAWi2g84cfwQeVjvRWpw08MI5r0DC2NU=` |

Live state on https://onyx.testnets.gno.land/r/nym-khanglvm001/milestonevault: 0.85 GNOT locked across 2 vaults, 0.15 GNOT paid to builders, and 0 GNOT refunded. CrossCheck Grade A attestation #2 (`50f7f12982f1b53b9006996daf2214ba1e77c9d9f20b24c58a3568045eef8df4`) is recorded on chain at https://onyx.testnets.gno.land/r/nym-khanglvm001/crosscheck:report/2 (height 1751492, tx `8G0b6iOZQagai7Ky4Yj1yW1eawEyMH2QyqxO6RLmAz0=`).

## Why

Grant programs and bounty boards usually pay in one of two ways. Either the funder pays at the end and the builder carries all the risk, or the funder pays up front and carries it instead. Milestone payments split that risk, but someone still has to hold the money and decide when a milestone counts as done.

MilestoneVault puts both jobs on chain. The realm holds the funds, so the builder can see the money exists before starting. Releases follow the votes of the review panel and quorum written into the vault, which the builder reads before claiming. The deadline rule lets the funder recover unspent money, and the grace window keeps that rule from taking pay for work that arrived on time.

## How a vault works

1. The funder calls `CreateVault` with the milestones (a title and a ugnot amount each), 1 to 7 reviewer addresses, a quorum M, a deadline, and exactly the total amount attached with `-send`.
2. A builder calls `ClaimVault`. The funder can name the builder up front; otherwise anyone except the funder and the reviewers can claim.
3. The builder delivers milestones in order and calls `SubmitMilestone` with a proof link, such as a pull request or a release.
4. Each reviewer calls `ApproveMilestone` or `RequestRevision`. A revision request clears the approvals collected so far, and the builder resubmits.
5. The approval that reaches M pays that milestone to the builder in the same transaction. When the last milestone pays out, the vault is completed.
6. Before anyone claims, the funder can call `CancelUnclaimed` for a full refund. After the deadline, the funder can call `ClawbackExpired` to recover what was not released. If the current milestone was submitted before the deadline, reviewers get 72 more hours to settle it first.

```mermaid
stateDiagram-v2
    [*] --> Open: CreateVault (exact deposit)
    Open --> Active: ClaimVault
    Open --> Cancelled: CancelUnclaimed
    Open --> ClawedBack: ClawbackExpired after deadline
    state Active {
        [*] --> Pending
        Pending --> InReview: SubmitMilestone
        InReview --> Revision: RequestRevision
        Revision --> InReview: SubmitMilestone
        InReview --> Released: M of N ApproveMilestone
        Released --> Pending: next milestone
    }
    Active --> Completed: last milestone released
    Active --> ClawedBack: ClawbackExpired after deadline and grace
```

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        W[gnoweb page<br/>Render + txlink + forms]
        C[mvault CLI<br/>Node, no deps]
        I[web/index.html<br/>static inspector]
        K[gnokey]
    end
    subgraph Onyx["Onyx chain (onyx-1)"]
        R["r/nym-khanglvm001/milestonevault<br/>custody, events, solvency check"]
        P["p/nym-khanglvm001/escrow/v0<br/>state machine, integer math, render helpers"]
        B[(realm banker<br/>ugnot balance)]
    end
    K -- "maketx call" --> R
    W -- "vm/qrender" --> R
    C -- "vm/qrender :json" --> R
    I -- "vm/qrender :json" --> R
    R -- imports --> P
    R -- "SendCoins" --> B
```

The package returns the exact amount to move for every transition (a payout, a refund, or zero) and the realm moves it. After every state change the realm runs `settle`, which checks the vault's own invariants and confirms that the realm's ugnot balance still covers the escrowed total across all vaults. If either check fails, the transaction aborts and no coins move.

## Repository layout

```
gno/
  gnowork.toml                         workspace file so local imports resolve
  p/khanglvm/escrow/                   gno.land/p/nym-khanglvm001/escrow/v0
    escrow.gno                         state machine, parsing, invariants
    render.gno                         GNOT formatting, progress bars, payout table, icons
    escrow_test.gno                    16 tests
  r/khanglvm/milestonevault/           gno.land/r/nym-khanglvm001/milestonevault
    milestonevault.gno                 public functions, banker custody, events
    render.gno                         gnoweb pages and JSON routes
    milestonevault_test.gno            13 tests
cli/mvault.mjs                         inspector CLI and gnokey command builder
web/index.html                         static inspector page that reads the chain from the browser
scripts/
  install-tools.sh                     builds gno, gnokey and gnodev at v1.8.1-rc.1
  dev.sh                               local gnodev with the demo keys funded
  seed.sh                              two demo vaults through real transactions
  deploy-onyx.sh                       name registration, deploy, wait for activation, seed
docs/
  DEMO.md                              demo video script
  demo-walkthrough.mp4                 60-second 720p30 walkthrough video
```

The folders are named after the GitHub handle. The on-chain namespace is `nym-khanglvm001` because Onyx only lets users self-register names shaped like `nym-<letters><3 digits>`; a plain `khanglvm` would need a GovDAO vote.

## Run it locally

You need Go and Node 24. Everything installs into `.tools/` inside the repository.

1. Build the toolchain from the release Onyx runs:

   ```sh
   scripts/install-tools.sh
   export PATH="$PWD/.tools/bin:$PATH" GNOROOT="$PWD/.tools/gno"
   ```

2. Run the tests:

   ```sh
   cd gno && gno test -v ./... && cd ..
   ```

   Both packages report `ok`.

3. Create local keys. The deploy and seed scripts read the password from `.gnokey/password`, and `.gnokey/` is gitignored.

   ```sh
   mkdir -p .gnokey && openssl rand -hex 24 > .gnokey/password
   for k in milestonevault-deployer demo-funder demo-builder demo-rev1 demo-rev2 demo-rev3; do
     (cat .gnokey/password; cat .gnokey/password) | gnokey add -home .gnokey -insecure-password-stdin $k
   done
   ```

4. Start gnodev. It funds every key in `.gnokey` and loads both packages.

   ```sh
   scripts/dev.sh
   ```

5. In a second terminal, create the demo vaults:

   ```sh
   scripts/seed.sh
   ```

6. Open http://127.0.0.1:8888/r/nym-khanglvm001/milestonevault. Vault 1 is an open bounty. Vault 2 has milestone 1 paid by a 2 of 2 quorum and milestone 2 back in review after a revision request.

## Deploy to Onyx

Onyx enforces namespaces and runs the `inert` code submission policy: a new package is parked until the gpao approvals oracle type-checks it and enables it. The realm imports the package, so the package has to be live first. The script handles both.

1. Request Onyx funds at https://faucet.gno.land for the deployer address (`gnokey list -home .gnokey`). About 15 GNOT covers everything: 5.3 GNOT of storage for the package, 3.9 GNOT for the realm, 1 GNOT locked in the demo vaults and gas for the demo keys.
2. Run:

   ```sh
   scripts/deploy-onyx.sh
   ```

   It registers `nym-khanglvm001` through `r/sys/namereg/v0`, submits the package and waits until it is live, does the same for the realm, sends the demo keys 1 GNOT each for gas, and seeds the two demo vaults. Each step is skipped if it is already done, so you can rerun it after a failure.

The three transactions it sends, if you prefer to run them by hand:

```sh
gnokey maketx call -pkgpath gno.land/r/sys/namereg/v0 -func Register -args nym-khanglvm001 \
  -gas-fee 60000ugnot -gas-wanted 60000000 -broadcast -chainid onyx-1 \
  -remote https://rpc.onyx.testnets.gno.land:443 -home .gnokey milestonevault-deployer

gnokey maketx addpkg -pkgdir gno/p/khanglvm/escrow -pkgpath gno.land/p/nym-khanglvm001/escrow/v0 \
  -max-deposit 15000000ugnot -gas-fee 150000ugnot -gas-wanted 150000000 -broadcast -chainid onyx-1 \
  -remote https://rpc.onyx.testnets.gno.land:443 -home .gnokey milestonevault-deployer

gnokey maketx addpkg -pkgdir gno/r/khanglvm/milestonevault -pkgpath gno.land/r/nym-khanglvm001/milestonevault \
  -max-deposit 15000000ugnot -gas-fee 150000ugnot -gas-wanted 150000000 -broadcast -chainid onyx-1 \
  -remote https://rpc.onyx.testnets.gno.land:443 -home .gnokey milestonevault-deployer
```

Wait for the package to show up at https://onyx.testnets.gno.land/p/nym-khanglvm001/escrow/v0 before sending the third one.

## Realm API

Milestone numbers start at 1, matching the gnoweb page. Amounts are ugnot.

| Function | Caller | Effect |
|---|---|---|
| `CreateVault(title, builder, reviewers, quorum, milestones, deadlineHours) int` | funder, direct `maketx call` only | Locks the attached ugnot. `builder` is an address or `""`; `reviewers` is comma separated; `milestones` looks like `Design=1000000\|Build=3000000`. |
| `ClaimVault(id)` | builder | Starts the work. |
| `SubmitMilestone(id, milestone, proof)` | builder | Opens review of the current milestone. |
| `ApproveMilestone(id, milestone)` | reviewer | Adds a vote; the vote that reaches the quorum pays the builder. |
| `RequestRevision(id, milestone, note)` | reviewer | Sends the submission back and clears the votes. |
| `CancelUnclaimed(id)` | funder | Full refund before anyone claims. |
| `ClawbackExpired(id)` | funder | Refunds what is left after the deadline and any review grace window. |
| `Escrowed()`, `Stats()`, `VaultCount()` | anyone | Read-only totals. |

Each call emits an event (`VaultCreated`, `VaultClaimed`, `MilestoneSubmitted`, `MilestoneApproved`, `MilestoneReleased`, `RevisionRequested`, `VaultCancelled`, `VaultClawedBack`) for indexers.

### gnoweb pages

| Path | Content |
|---|---|
| realm root | Totals, the latest vaults, filters and a create button |
| `:open`, `:active`, `:closed` | The dashboard filtered by state |
| `:v/<id>` | Milestone track, proof links, vote tally, payout table, people, escrow audit, and the actions that are valid right now (buttons and forms) |
| `:u/<address>` | Reviews waiting for that address and every vault it takes part in |
| `:guide` | How it works and copy-ready gnokey commands |
| `:json`, `:json/v/<id>` | Machine-readable state used by the CLI and the inspector page |

## Build on the package

```go
import "gno.land/p/nym-khanglvm001/escrow/v0"

v, err := escrow.NewVault(escrow.Params{
    ID: 1, Title: "Port the docs site",
    Funder: funder, Reviewers: panel, Quorum: 2,
    Milestones: []escrow.Spec{{"Draft", 1_000_000}, {"Ship", 2_000_000}},
    Now: time.Now(), Duration: 14 * 24 * time.Hour,
})
payout, err := v.Approve(reviewer, 0, time.Now()) // payout > 0 once the quorum is reached
```

The package has no banker and no realm state. Every transition returns an error when the caller or the state is wrong; `Approve`, `Clawback` and `Cancel` also return the amount the realm should move. `CheckInvariants` verifies the books. `ParseMilestones`, `ParseReviewers` and `SumSpecs` validate user input with overflow checks. The render helpers (`FormatGNOT`, `ProgressBar`, `Waterfall`, `Track`, `QuorumMeter`, `ProofLink`) escape user text with `p/nt/markdown/sanitize/v0`.

## CLI

```sh
node cli/mvault.mjs status                     # chain, version, realm totals
node cli/mvault.mjs list active                # vault table
node cli/mvault.mjs show 2                     # milestones, votes, next steps with commands
node cli/mvault.mjs inbox g1...                # what an address needs to do
node cli/mvault.mjs balance g1...
node cli/mvault.mjs tx create --title "Docs sprint" --milestones "Outline=1000000|Final=2000000" \
  --reviewers g1a...,g1b... --quorum 1 --key mykey
```

Add `--network local` for gnodev, `--rpc URL` for another node, or `--json` for raw output. The CLI only reads and prints commands; it never signs.

## Inspector page

Open `web/index.html` directly in a browser. It queries the RPC node from the page (Onyx and gnodev both allow cross-origin requests), lists vaults with filters, and shows a vault's milestones, votes, audit, and the next gnokey commands with copy buttons. Switch between Onyx, local gnodev or a custom RPC from the selector. Chain data is only written to the page through `textContent`, and proof links become links only when they start with `http://` or `https://`.

## Tests

`gno test -v ./...` runs 29 tests: 16 for the package and 13 for the realm. All 29 pass, and the repository scores Grade A under CrossCheck with 0 findings after bounding `renderUser` vault traversal (`pageSize = 20`, `userScanLimit = 200`) and guarding escrow coin accumulations against `int64` overflow.

The package tests cover input parsing (zero, negative, signed, decimal and overflowing amounts, duplicate and invalid reviewers), every validation rule in `NewVault`, the full quorum path with double-vote and double-release checks, delivery order, revision rounds, authorization for every role, unanimous and single-reviewer quorums, deadline edges (the deadline instant still counts as on time), clawback after partial delivery, the review grace window, cancellation, render helpers near the int64 limit, and a randomized run of 25 vaults with 40 random calls each from random actors that checks conservation after every step.

The realm tests move real coins through the test banker. They check the realm balance after each deposit, exact payouts to the builder and refunds to the funder, rejection of short, long, wrong-denomination and multi-denomination deposits, rejection of `CreateVault` from another realm, coins sent with non-payable calls, unauthorized callers on every function, isolation between vaults, the grace window with late reviews still paying on-time work, bounded `renderUser` traversal (`TestRenderUserBounded`), and the rendered pages, including escaping of hostile titles and unsafe proof links.

## Design decisions

- `CreateVault` accepts only a direct `maketx call` from a user. `OriginSend` describes a real deposit to this realm only in that case; an intermediate realm could spend the coins and leave the vault unfunded. Every other function can be called by realms, so a DAO realm can be a reviewer.
- Milestones are delivered in order. That keeps one milestone in review at a time, which makes the deadline and grace rules simple to reason about.
- One revision request clears all votes. Reviewers then vote on the same version of the work.
- The deadline instant still counts as on time. Clawback opens strictly after it.
- Functions other than `CreateVault` reject coins attached to a direct user call, so nobody loses funds by adding `-send` by mistake.
- Amounts are int64 ugnot everywhere, with overflow checks on every sum and no floating point.

## Verified against Onyx

These facts come from the Onyx RPC and from the gno repository at the tag Onyx runs, checked on 2026-12-05:

- `/status` reports network `onyx-1` and `build_version v1.8.1-rc.1`. `misc/deployments/onyx.gno.land/UPGRADES.md` maps that release to commit `296f29ac3`.
- VM params: `code_submission_policy = inert`, `storage_price = 100ugnot` per byte, `chain_domain = gno.land`, gas price 1 ugnot per 1000 gas.
- `r/sys/names.IsEnabled()` is true, so deploy paths need the deployer's address or a name it owns. `r/sys/namereg/v0` accepts `nym-[a-z]{5,13}\d{3}` for free.
- Every import exists on Onyx: `p/nt/avl/v0`, `p/nt/ufmt/v0`, `p/moul/txlink/v0`, `p/nt/markdown/sanitize/v0`, plus the test helpers `p/nt/uassert/v0`, `p/nt/urequire/v0` and `p/nt/testutils/v0`.

## License

MIT, see [LICENSE](LICENSE).
