// Token radar entry, version 4 (Node 22, standard library only, deterministic, no network).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// rankable pre-token protocol with the anchored-hybrid model in lib/model.ts, writes the
// ranked board to /output/board.json and the dashboard's data to /output/data.js, copies
// this repository's dashboard/ and screenshots/ to /output, and writes /output/dossier.json
// with the vendored make.fun library, exactly as the gate rebuilds it.
//
// Version 4's model (see lib/model.ts): the V2 base — guarded shrinkage k=3 + confidence +
// the six-step farm plan — plus an anchored hybrid valuation (0.8 x guarded multiple +
// 0.2 x fitted size curve, top-1 kept inside +-20% of the $552M flat anchor) and the
// rank-1 fitted terms (odds as a descriptive base rate, EV, costed farm verdicts from the
// break-even share, an integrity strip, and a gas-audited farm cost ledger). One codebase
// runs three configurations for the harness ablation: --config A (V2 + sort fix), B (V2 +
// hybrid), C (V4 full, the shipped entry).
//
// The dashboard is a static page, no framework and no network: dashboard/index.html,
// dashboard/app.css and dashboard/app.js read the data.js this program writes beside the
// page. Every row carries the model's own inputs and a farm plan derived from the
// protocol's own record, so the judge can recompute any rank from the snapshot alone.
// Rows are objects with named fields — never positional arrays — so the renderer can
// only read a field the producer wrote, and no index mapping can drift (the V3 sort bug).
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//   MAKEFUN_OUTPUT_DIR=out-a node main.ts --config A --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import type { ModelConfig } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the dossier, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value of --name <value>, or the fallback. */
function flag(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const configArg = flag('config', 'C');
if (configArg !== 'A' && configArg !== 'B' && configArg !== 'C') {
  process.stderr.write(`token radar: --config must be A, B or C, not ${configArg}\n`);
  process.exit(2);
}
const config: ModelConfig = configArg;
const inputArg = flag('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot, config);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// ---- guards (added after the first draft; each refuses a bad output outright)
// G1: no http(s) address anywhere in the dashboard source — the gate bans them in
// attributes, CSS and JS imports, and this entry carries none at all.
for (const f of ['index.html', 'app.css', 'app.js']) {
  const p = join(here, 'dashboard', f);
  if (!existsSync(p)) {
    process.stderr.write(`token radar: dashboard/${f} is missing from the repo\n`);
    process.exit(1);
  }
  const text = readFileSync(p, 'utf8');
  if (text.includes('http://') || text.includes('https://')) {
    process.stderr.write(`token radar: dashboard/${f} names an http(s) address, which the gate refuses\n`);
    process.exit(1);
  }
}
// G2: each screenshot a whole JPEG/PNG under 512 KiB (magic bytes, not the extension).
for (const name of shots) {
  const buf = readFileSync(join(here, 'screenshots', name));
  if (buf.length > 512 * 1024) {
    process.stderr.write(`token radar: screenshots/${name} is ${buf.length} bytes, over the 512 KiB cap\n`);
    process.exit(1);
  }
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (!isJpeg && !isPng) {
    process.stderr.write(`token radar: screenshots/${name} is neither a whole JPEG nor a whole PNG\n`);
    process.exit(1);
  }
}
// G3: the dashboard source the dossier's text carries stays inside the internal budget.
const dashBytes = dashFiles.reduce((n, f) => n + statSync(join(here, 'dashboard', f)).size, 0);
if (dashBytes > 60_000) {
  process.stderr.write(`token radar: dashboard source is ${dashBytes} bytes, over the 60,000 budget (the dossier text cap is 65,536)\n`);
  process.exit(1);
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
const dossierBytes = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
writeFileSync(join(out, 'dossier.json'), dossierBytes);
// G4: the dossier text stays inside the internal budget, and the dossier itself inside
// the 650,000-byte tie-break target (the scorer's hard cap is far higher, but bytes are
// the tie-break: a dossier over target ships only if the builder says so in the report).
const dossierJson = JSON.parse(Buffer.from(dossierBytes).toString('utf8')) as { text: string };
const textBytes = Buffer.byteLength(dossierJson.text, 'utf8');
if (textBytes > 60_000) {
  process.stderr.write(`token radar: dossier text is ${textBytes} bytes, over the 60,000 budget (hard cap ${TEXT_MAX_BYTES})\n`);
  process.exit(1);
}
if (dossierBytes.length > 650_000) {
  process.stderr.write(`token radar: dossier.json is ${dossierBytes.length} bytes, over the 650,000 tie-break target\n`);
  process.exit(1);
}

process.stdout.write(
  `token radar v4 (config ${config}): ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar v4: top-1 $${board[0]!.implied_value_usd.toLocaleString('en-US')} (${board[0]!.slug}), hybrid weight ${radar.model_lab.hybridWeight}, curve ${radar.model_lab.powerKept ? `kept a=${radar.model_lab.exponentA}` : 'not kept'}\n` +
    `token radar v4: median confidence ${radar.median_confidence}, ${board.filter((r) => r.peer_source === 'category').length} rows priced from their category, ${board.filter((r) => r.peer_source === 'global').length} from the global multiple\n` +
    `token radar v4: dossier ${dossierBytes.length} bytes (text ${textBytes}), dashboard source ${dashBytes} bytes\n` +
    `token radar v4: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashFiles.length} files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
