#!/usr/bin/env node
// mvault: inspect MilestoneVault on Onyx (or a local gnodev) and print ready-to-run
// gnokey commands. Node 24+, no dependencies.

const NETWORKS = {
  onyx: { rpc: "https://rpc.onyx.testnets.gno.land:443", chainId: "onyx-1", web: "https://onyx.testnets.gno.land" },
  local: { rpc: "http://127.0.0.1:26657", chainId: "dev", web: "http://127.0.0.1:8888" },
};
const DEFAULT_PKG = "gno.land/r/nym-khanglvm001/milestonevault";

const HELP = `mvault - MilestoneVault inspector

Usage: mvault <command> [args] [options]

Read
  status                     chain height, version and realm totals
  list [open|active|closed]  vaults, newest first
  show <id>                  one vault with milestones, votes and next steps
  inbox <g1addr>             what an address needs to do (review, submit, reclaim)
  balance <g1addr>           ugnot balance
  render [path]              raw gnoweb markdown for a realm path

Write (prints a gnokey command; nothing is signed here)
  tx create --title T --milestones "A=100|B=200" --reviewers g1a,g1b
            [--quorum 1] [--builder g1...] [--hours 168]
  tx claim <id>
  tx submit <id> <milestone> <proof-url>
  tx approve <id> <milestone>
  tx revise <id> <milestone> <note>
  tx cancel <id>
  tx clawback <id>

Options
  --network onyx|local   default onyx (env MVAULT_NETWORK)
  --rpc URL              override the RPC endpoint (env MVAULT_RPC)
  --pkg PATH             realm path (env MVAULT_PKG), default ${DEFAULT_PKG}
  --key NAME             gnokey key name used in printed commands, default "mykey"
  --json                 print raw JSON instead of tables
`;

// ---------- args ----------
function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, inline] = a.slice(2).split("=", 2);
      if (inline !== undefined) opt[k] = inline;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const { pos, opt } = parseArgs(process.argv.slice(2));
const netName = opt.network || process.env.MVAULT_NETWORK || "onyx";
const net = NETWORKS[netName];
if (!net) fail(`unknown network "${netName}", use onyx or local`);
const RPC = (opt.rpc || process.env.MVAULT_RPC || net.rpc).replace(/\/$/, "");
const PKG = opt.pkg || process.env.MVAULT_PKG || DEFAULT_PKG;
const KEY = opt.key || "mykey";

// ---------- output ----------
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = paint("1");
const dim = paint("2");
const green = paint("32");
const yellow = paint("33");
const red = paint("31");
const blue = paint("34");

function fail(msg) {
  console.error(red("error: ") + msg);
  process.exit(1);
}

const STATUS_COLOR = {
  open: blue, active: yellow, completed: green, cancelled: dim, "clawed back": dim,
  pending: dim, "in review": yellow, "revision requested": red, released: green, refunded: dim,
};
const tint = (status) => (STATUS_COLOR[status] || ((s) => s))(status);

function gnot(ugnot) {
  const n = BigInt(ugnot);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const whole = (abs / 1_000_000n).toLocaleString("en-US");
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""} GNOT`;
}

function bar(part, total, width = 12) {
  const pct = total > 0 ? Math.floor((part * 100) / total) : 0;
  const filled = Math.floor((pct * width) / 100);
  return "█".repeat(filled) + "░".repeat(width - filled) + ` ${pct}%`;
}

const short = (a) => (a && a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-4)}` : a || "—");
const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, "");

function table(rows, headers) {
  const all = [headers, ...rows];
  const widths = headers.map((_, i) => Math.max(...all.map((r) => [...stripAnsi(r[i])].length)));
  const line = (r) => r.map((c, i) => String(c) + " ".repeat(widths[i] - [...stripAnsi(c)].length)).join("  ");
  console.log(bold(line(headers)));
  for (const r of rows) console.log(line(r));
}

function remaining(deadline, now) {
  let s = deadline - now;
  if (s <= 0) return "deadline passed";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

// ---------- rpc ----------
async function abci(path, data) {
  const url = `${RPC}/abci_query?path=${encodeURIComponent(JSON.stringify(path))}` +
    (data !== undefined ? `&data=${encodeURIComponent(JSON.stringify(Buffer.from(data).toString("base64")))}` : "");
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  } catch (e) {
    fail(`cannot reach ${RPC} (${e.cause?.code || e.message})`);
  }
  const body = await res.json();
  const r = body?.result?.response?.ResponseBase;
  if (!r) fail(`unexpected RPC response from ${RPC}`);
  if (r.Error) {
    const log = r.Log || "";
    const msg = /Data: (.+)/.exec(log)?.[1] || log.split("\n").find((l) => l.trim() && !l.startsWith("--=")) || "query failed";
    throw new Error(msg.trim());
  }
  return r.Data ? Buffer.from(r.Data, "base64").toString("utf8") : "";
}

async function render(path = "") {
  try {
    return await abci("vm/qrender", `${PKG}:${path}`);
  } catch (e) {
    fail(`${PKG} is not reachable on ${netName}: ${e.message}\n` +
      dim("Is the realm deployed? Try --network local with scripts/dev.sh running."));
  }
}

async function state() {
  return JSON.parse(await render("json"));
}

async function vault(id) {
  const raw = await render(`json/v/${id}`);
  const v = JSON.parse(raw);
  if (v.error) fail(`vault ${id} not found`);
  return v;
}

// ---------- commands ----------
async function cmdStatus() {
  const res = await fetch(`${RPC}/status`, { signal: AbortSignal.timeout(20000) }).then((r) => r.json()).catch(() => null);
  const s = await state();
  if (opt.json) return console.log(JSON.stringify({ node: res?.result?.node_info, ...s.stats }, null, 2));
  const info = res?.result;
  console.log(`${bold("Network")}   ${info?.node_info?.network ?? netName}  ${dim(RPC)}`);
  if (info) console.log(`${bold("Node")}      ${info.build_version ?? info.node_info.version}  height ${info.sync_info.latest_block_height}`);
  console.log(`${bold("Realm")}     ${s.realm}`);
  console.log(`${bold("Web")}       ${net.web}${s.realm.replace(/^gno\.land/, "")}`);
  console.log(`${bold("Vaults")}    ${s.stats.vaults}`);
  console.log(`${bold("Locked")}    ${gnot(s.stats.escrowed)}`);
  console.log(`${bold("Released")}  ${gnot(s.stats.released)}`);
  console.log(`${bold("Refunded")}  ${gnot(s.stats.refunded)}`);
}

function matches(v, filter) {
  if (!filter) return true;
  if (filter === "closed") return ["completed", "cancelled", "clawed back"].includes(v.status);
  return v.status === filter;
}

async function cmdList(filter) {
  if (filter && !["open", "active", "closed"].includes(filter)) fail("filter must be open, active or closed");
  const s = await state();
  const list = s.vaults.filter((v) => matches(v, filter));
  if (opt.json) return console.log(JSON.stringify(list, null, 2));
  if (!list.length) return console.log(dim("No vaults match."));
  table(
    list.map((v) => [
      `#${v.id}`,
      v.title.length > 40 ? v.title.slice(0, 39) + "…" : v.title,
      gnot(v.escrowed),
      `${bar(v.released, v.total, 10)} ${v.milestones.filter((m) => m.status === "released").length}/${v.milestones.length}`,
      tint(v.status),
      ["completed", "cancelled", "clawed back"].includes(v.status) ? "closed" : remaining(v.deadline, s.now),
    ]),
    ["ID", "Title", "Escrowed", "Paid out", "State", "Deadline"],
  );
}

function nextSteps(v, now) {
  const steps = [];
  const cur = v.milestones[v.current - 1];
  const expired = now > v.deadline;
  if (v.status === "open") {
    if (expired) steps.push(["funder", "reclaim the full amount", gnokeyCmd("ClawbackExpired", [v.id])]);
    else {
      steps.push([v.builder || "any builder", "claim the vault", gnokeyCmd("ClaimVault", [v.id])]);
      steps.push(["funder", "cancel for a full refund", gnokeyCmd("CancelUnclaimed", [v.id])]);
    }
  } else if (v.status === "active" && cur) {
    if (cur.status === "pending" || cur.status === "revision requested") {
      if (!expired) steps.push(["builder", `submit proof for milestone ${cur.n}`, gnokeyCmd("SubmitMilestone", [v.id, cur.n, "<proof-url>"])]);
    } else if (cur.status === "in review") {
      steps.push([`reviewers (${cur.approvals.length}/${v.quorum})`, `approve milestone ${cur.n}`, gnokeyCmd("ApproveMilestone", [v.id, cur.n])]);
      steps.push(["reviewers", "or request a revision", gnokeyCmd("RequestRevision", [v.id, cur.n, "<what to change>"])]);
    }
    if (expired) steps.push(["funder", "reclaim what is left (after any review grace window)", gnokeyCmd("ClawbackExpired", [v.id])]);
  }
  return steps;
}

async function cmdShow(id) {
  if (!/^\d+$/.test(id || "")) fail("usage: mvault show <id>");
  const [v, s] = await Promise.all([vault(id), state()]);
  if (opt.json) return console.log(JSON.stringify(v, null, 2));
  const closed = ["completed", "cancelled", "clawed back"].includes(v.status);
  console.log(`${bold(`#${v.id} ${v.title}`)}`);
  console.log(`${tint(v.status)} · ${gnot(v.total)} · ${closed ? "closed" : remaining(v.deadline, s.now)} · deadline ${new Date(v.deadline * 1000).toISOString().replace(".000Z", "Z")}`);
  console.log(`Paid out ${bar(v.released, v.total, 20)}   escrowed ${gnot(v.escrowed)}   refunded ${gnot(v.refunded)}`);
  console.log();
  console.log(`${bold("Funder")}     ${v.funder}`);
  console.log(`${bold("Builder")}    ${v.builder || dim("unclaimed")}`);
  console.log(`${bold("Reviewers")}  ${v.quorum} of ${v.reviewers.length}: ${v.reviewers.map(short).join(", ")}`);
  console.log();
  table(
    v.milestones.map((m) => [
      m.n,
      m.title,
      gnot(m.amount),
      tint(m.status) + (m.round > 1 ? dim(` r${m.round}`) : ""),
      m.status === "in review" || m.status === "released" ? `${m.approvals.length}/${v.quorum}` : "",
      m.proof ? (m.proof.length > 48 ? m.proof.slice(0, 47) + "…" : m.proof) : "",
    ]),
    ["#", "Milestone", "Payout", "State", "Votes", "Proof"],
  );
  for (const m of v.milestones) if (m.status === "revision requested" && m.note) console.log(red(`\nRevision note on #${m.n}: `) + m.note);
  const steps = nextSteps(v, s.now);
  if (steps.length) {
    console.log(`\n${bold("Next steps")}`);
    for (const [who, what, cmd] of steps) console.log(`${yellow(who)}: ${what}\n${dim(cmd)}\n`);
  }
  console.log(dim(`${net.web}${PKG.replace(/^gno\.land/, "")}:v/${v.id}`));
}

async function cmdInbox(addr) {
  if (!/^g1[0-9a-z]{38}$/.test(addr || "")) fail("usage: mvault inbox <g1 address>");
  const s = await state();
  const todo = [];
  for (const v of s.vaults) {
    const cur = v.milestones[v.current - 1];
    const expired = s.now > v.deadline;
    if (v.reviewers.includes(addr) && v.status === "active" && cur?.status === "in review" && !cur.approvals.includes(addr))
      todo.push([`#${v.id}`, "review", `milestone ${cur.n}: ${cur.title}`, gnokeyCmd("ApproveMilestone", [v.id, cur.n])]);
    if (v.builder === addr && v.status === "active" && cur && ["pending", "revision requested"].includes(cur.status) && !expired)
      todo.push([`#${v.id}`, "submit", `milestone ${cur.n}: ${cur.title}`, gnokeyCmd("SubmitMilestone", [v.id, cur.n, "<proof-url>"])]);
    if (v.funder === addr && ["open", "active"].includes(v.status) && expired)
      todo.push([`#${v.id}`, "reclaim", gnot(v.escrowed), gnokeyCmd("ClawbackExpired", [v.id])]);
  }
  if (opt.json) return console.log(JSON.stringify(todo.map(([id, kind, what, cmd]) => ({ id, kind, what, cmd })), null, 2));
  if (!todo.length) return console.log(dim(`Nothing waiting for ${short(addr)}.`));
  for (const [id, kind, what, cmd] of todo) console.log(`${bold(id)} ${yellow(kind)} ${what}\n${dim(cmd)}\n`);
}

async function cmdBalance(addr) {
  if (!/^g1[0-9a-z]{38}$/.test(addr || "")) fail("usage: mvault balance <g1 address>");
  const raw = await abci(`bank/balances/${addr}`);
  const coins = JSON.parse(raw || '""');
  const m = /(\d+)ugnot/.exec(coins || "");
  const amount = m ? m[1] : "0";
  if (opt.json) return console.log(JSON.stringify({ address: addr, ugnot: amount }));
  console.log(`${addr}  ${bold(gnot(amount))}  ${dim(`(${amount}ugnot)`)}`);
}

// ---------- gnokey command builder ----------
const shq = (s) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);

function gnokeyCmd(fn, args, send) {
  const parts = ["gnokey maketx call", `-pkgpath ${PKG}`, `-func ${fn}`, ...args.map((a) => `-args ${shq(a)}`)];
  if (send) parts.push(`-send ${send}`);
  parts.push("-gas-fee 100000ugnot -gas-wanted 60000000", `-broadcast -chainid ${net.chainId}`, `-remote ${RPC}`, KEY);
  return parts.join(" ");
}

function cmdTx(action, rest) {
  const need = (n, usage) => { if (rest.length < n) fail(`usage: mvault tx ${usage}`); };
  const int = (s, name) => { if (!/^\d+$/.test(s)) fail(`${name} must be a whole number`); return s; };
  let cmd;
  switch (action) {
    case "create": {
      const { title, milestones, reviewers } = opt;
      if (!title || !milestones || !reviewers) fail('usage: mvault tx create --title T --milestones "A=100|B=200" --reviewers g1a,g1b [--quorum 1] [--builder g1...] [--hours 168]');
      let total = 0n;
      for (const part of String(milestones).split("|")) {
        const amt = part.slice(part.lastIndexOf("=") + 1).trim();
        if (!/^\d+$/.test(amt) || BigInt(amt) <= 0n) fail(`bad milestone "${part}", expected <title>=<ugnot>`);
        total += BigInt(amt);
      }
      const quorum = int(String(opt.quorum ?? 1), "quorum");
      const hours = int(String(opt.hours ?? 168), "hours");
      cmd = gnokeyCmd("CreateVault", [title, opt.builder || "", reviewers, quorum, milestones, hours], `${total}ugnot`);
      console.error(dim(`Locks ${gnot(total)} across ${String(milestones).split("|").length} milestones.`));
      break;
    }
    case "claim": need(1, "claim <id>"); cmd = gnokeyCmd("ClaimVault", [int(rest[0], "id")]); break;
    case "submit": need(3, "submit <id> <milestone> <proof-url>"); cmd = gnokeyCmd("SubmitMilestone", [int(rest[0], "id"), int(rest[1], "milestone"), rest[2]]); break;
    case "approve": need(2, "approve <id> <milestone>"); cmd = gnokeyCmd("ApproveMilestone", [int(rest[0], "id"), int(rest[1], "milestone")]); break;
    case "revise": need(3, "revise <id> <milestone> <note>"); cmd = gnokeyCmd("RequestRevision", [int(rest[0], "id"), int(rest[1], "milestone"), rest.slice(2).join(" ")]); break;
    case "cancel": need(1, "cancel <id>"); cmd = gnokeyCmd("CancelUnclaimed", [int(rest[0], "id")]); break;
    case "clawback": need(1, "clawback <id>"); cmd = gnokeyCmd("ClawbackExpired", [int(rest[0], "id")]); break;
    default: fail("tx action must be create, claim, submit, approve, revise, cancel or clawback");
  }
  console.log(cmd);
}

// ---------- main ----------
const [command, ...rest] = pos;
switch (command) {
  case "status": await cmdStatus(); break;
  case "list": await cmdList(rest[0]); break;
  case "show": await cmdShow(rest[0]); break;
  case "inbox": await cmdInbox(rest[0]); break;
  case "balance": await cmdBalance(rest[0]); break;
  case "render": process.stdout.write((await render(rest[0] || "")) + "\n"); break;
  case "tx": cmdTx(rest[0], rest.slice(1)); break;
  case undefined: case "help": case "-h": console.log(HELP); break;
  default: fail(`unknown command "${command}". Run mvault help.`);
}
