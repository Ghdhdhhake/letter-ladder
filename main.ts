// Letter Ladder — the hand-in step for this repo. The game lives in game/
// as plain static files (index.html plus its own scripts and styles, nothing
// fetched from the network) and the cover screenshots in screenshots/. This
// script stages both into the hand-in directory and asks the vendored
// make.fun library to summarise the entry as dossier.json, the file the
// judge reads. Outside the grader: MAKEFUN_OUTPUT_DIR=out node main.ts
// (inside it the directory defaults to /output). Plain Node 22, no new deps.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath as urlToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = urlToPath(new URL('.', import.meta.url));
const handInDir = process.env['MAKEFUN_OUTPUT_DIR'] || '/output';

// The scorer's limits (its gate.json): the text cap shapes the dossier's
// byte budget, the rest mirror refusals the scorer would make anyway — too
// many screenshots, one too large, or a game/ tree with too many entries,
// too many bytes in total, or a path longer than the cap. The dossier's own
// hard caps still bind, so the tighter of the two wins.
const limits: DossierCaps = {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 1000 - 7, game_max_bytes: 48 * 1024 * 1024, game_path_max_bytes: 1000,
};

stageEntry();
try {
  fs.writeFileSync(path.join(handInDir, 'dossier.json'), buildDossier(handInDir, limits));
} catch (thrown) {
  if (!(thrown instanceof DossierError)) throw thrown;
  // buildDossier bails on the first problem it meets, so re-walk the staged
  // entry here and print every problem at once; the grader keeps a run's
  // output, so a local run is where this gets read before submitting.
  console.error(refusalText(handInDir, limits, thrown));
  process.exit(1);
}

// Copy game/ and screenshots/ from beside this file into the hand-in
// directory, creating it (and the screenshots folder) as needed.
function stageEntry(): void {
  fs.mkdirSync(handInDir, { recursive: true });
  fs.cpSync(path.join(repoRoot, 'game'), path.join(handInDir, 'game'), { recursive: true });
  fs.mkdirSync(path.join(handInDir, 'screenshots'), { recursive: true });
  const shots = path.join(repoRoot, 'screenshots');
  if (fs.existsSync(shots)) fs.cpSync(shots, path.join(handInDir, 'screenshots'), { recursive: true });
}

// ---- refusal reporting ----
// The helpers below re-derive, independently of buildDossier, every reason
// the staged entry could be refused, so a failed run lists them all instead
// of stopping at the first. They only read directory listings, file sizes
// and each screenshot's first 8 bytes.
function pretty(n: number): string { return n.toLocaleString('en-US'); }
function isDir(p: string): boolean {
  try { return fs.lstatSync(p).isDirectory(); } catch { return false; }
}
function listDir(p: string, label: string, problems: string[]): fs.Dirent[] {
  try { return fs.readdirSync(p, { withFileTypes: true }); }
  catch { problems.push(`refusal: ${label} cannot be read`); return []; }
}
interface SeenFile { rel: string; bytes: number; }
interface TreeSeen { files: SeenFile[]; dirs: string[]; entries: number; perTop: Map<string, number>; }

// Walk a directory depth-first, collecting every file (with size) and
// directory, and flagging over-long paths, links and special files.
function walkTree(root: string, label: string, maxPathBytes: number, problems: string[]): TreeSeen {
  const files: SeenFile[] = [];
  const dirs: string[] = [];
  const overlong: string[] = [];
  const perTop = new Map<string, number>();
  let entries = 0;
  const pending = [''];
  while (pending.length > 0) {
    const rel = pending.pop() as string;
    const shown = rel === '' ? `${label}/` : `${label}/${rel}/`;
    for (const entry of listDir(rel === '' ? root : path.join(root, rel), shown, problems)) {
      const relPath = rel === '' ? entry.name : `${rel}/${entry.name}`;
      const pathBytes = Buffer.byteLength(relPath);
      if (pathBytes > maxPathBytes) overlong.push(`refusal cap: ${label}/${relPath} is a path of ${pretty(pathBytes)} bytes (max ${pretty(maxPathBytes)})`);
      entries += 1;
      if (rel !== '') {
        const top = relPath.split('/')[0] as string;
        perTop.set(top, (perTop.get(top) ?? 0) + 1);
      }
      const st = fs.lstatSync(path.join(root, relPath));
      if (st.isDirectory()) { dirs.push(relPath); pending.push(relPath); }
      else if (st.isFile()) files.push({ rel: relPath, bytes: st.size });
      else problems.push(`refusal: ${label}/${relPath} is a symbolic link or special file (${label}/ holds plain files and directories only)`);
    }
  }
  for (const line of overlong.slice(0, 5)) problems.push(line);
  if (overlong.length > 5) problems.push(`refusal cap: ... and ${pretty(overlong.length - 5)} more paths under ${label}/ over ${pretty(maxPathBytes)} bytes`);
  return { files, dirs, entries, perTop };
}
function gameProblems(dir: string, limits: DossierCaps, problems: string[]): void {
  const gameDir = path.join(dir, 'game');
  const maxEntries = limits.game_max_files ?? Infinity;
  const maxBytes = limits.game_max_bytes ?? Infinity;
  const maxPath = limits.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;
  if (!isDir(gameDir)) {
    problems.push('refusal: game/ is missing or not a directory (a directory of static files, its index.html at the root)');
    return;
  }
  const seen = walkTree(gameDir, 'game', maxPath, problems);
  if (seen.entries > maxEntries) {
    const busiest = [...seen.perTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `game/${top}/ (${pretty(count)})`);
    problems.push(`refusal cap: game/ has ${pretty(seen.entries)} files and directories (max ${pretty(maxEntries)})${busiest.length > 0 ? `; the most in ${busiest.join(', ')}` : ''}`);
  }
  const total = seen.files.reduce((sum, f) => sum + f.bytes, 0);
  if (total > maxBytes) {
    const biggest = [...seen.files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `game/${f.rel} (${pretty(f.bytes)} bytes)`);
    problems.push(`refusal cap: game/'s files come to ${pretty(total)} bytes (max ${pretty(maxBytes)}); the largest: ${biggest.join(', ')}`);
  }
  const index = seen.files.find((f) => f.rel === 'index.html');
  if (seen.dirs.includes('index.html')) problems.push('refusal: game/index.html is a directory, not the page');
  else if (index === undefined) problems.push('refusal: game/index.html is missing (the page a browser opens, at game/\'s root)');
  else if (index.bytes > INDEX_HTML_MAX_BYTES) problems.push(`refusal cap: game/index.html is ${pretty(index.bytes)} bytes (max ${pretty(INDEX_HTML_MAX_BYTES)})`);
}
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function screenshotProblems(dir: string, limits: DossierCaps, problems: string[]): void {
  const shotsDir = path.join(dir, 'screenshots');
  const maxShots = Math.min(limits.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(limits.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDir(shotsDir)) {
    problems.push('refusal: screenshots/ is missing or not a directory (it holds the PNG or JPEG screenshots, the first by name the cover)');
    return;
  }
  const names = listDir(shotsDir, 'screenshots/', problems).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name).sort();
  if (names.length === 0) problems.push('refusal: screenshots/ holds no image (the first by name is the cover)');
  if (names.length > maxShots) problems.push(`refusal cap: screenshots/ has ${pretty(names.length)} files (max ${pretty(maxShots)}): ${names.join(', ')}`);
  for (const name of names) {
    const shotPath = path.join(shotsDir, name);
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) problems.push(`refusal: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    const shotBytes = fs.lstatSync(shotPath).size;
    if (shotBytes > maxShotBytes) problems.push(`refusal cap: screenshots/${name} is ${pretty(shotBytes)} bytes (max ${pretty(maxShotBytes)})`);
    const head = Buffer.alloc(8);
    const fd = fs.openSync(shotPath, 'r');
    try { fs.readSync(fd, head, 0, 8, 0); } finally { fs.closeSync(fd); }
    if (!head.equals(PNG_MAGIC) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
      problems.push(`refusal: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
    }
  }
}
// Everything buildDossier would refuse about the staged entry, one line per
// reason, followed by buildDossier's own words for the first one it met.
function refusalText(dir: string, limits: DossierCaps, thrown: Error): string {
  const problems: string[] = [];
  try {
    gameProblems(dir, limits, problems);
    screenshotProblems(dir, limits, problems);
  } catch {
    // A file that vanished mid-walk: buildDossier's own words below still
    // name what it refused, so fall through with what was found so far.
  }
  if (problems.length === 0) return `main.ts: no dossier.json written: ${thrown.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${problems.length === 1 ? '1 reason' : `${problems.length} reasons`}):`,
    ...problems.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${thrown.message})`,
  ].join('\n');
}
