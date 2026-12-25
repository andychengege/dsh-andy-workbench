#!/usr/bin/env node
/**
 * npm run check — pre-commit checks for dsh-andy-workbench (see AGENTS.md).
 * Read-only: never modifies files, never touches the network.
 */
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(root);

let failed = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const bad = (m) => { failed++; console.error(`  ✗ ${m}`); };
const firstLine = (e) => String(e?.stderr ?? e?.message ?? e).trim().split('\n')[0];

// 1. JSON files
for (const f of ['package.json', 'locale/en.json', 'locale/zh.json']) {
  try { JSON.parse(readFileSync(f, 'utf8')); ok(`${f} JSON valid`); }
  catch (e) { bad(`${f}: ${e.message}`); }
}

// 2. JS syntax
for (const f of ['index.js', 'client.js']) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); ok(`${f} syntax OK`); }
  catch (e) { bad(`${f} syntax: ${firstLine(e)}`); }
}

// 3. Bundle manifest
let pkg;
try { pkg = JSON.parse(readFileSync('package.json', 'utf8')); } catch { pkg = undefined; }
if (pkg) {
  const patch = pkg.dsh?.bundle?.patch;
  if (patch && statSync(patch).isFile()) ok(`dsh.bundle.patch -> ${patch}`);
  else bad('dsh.bundle.patch is missing or does not exist');
  if (pkg.dsh?.client?.platform === 'web') ok('dsh.client.platform is web');
  else bad('dsh.client.platform is not web');
  if (pkg.private === true) bad('package.json is private — cannot be published');
  if (!pkg.name) bad('package.json has no name');
}

// 4. Tracked files: sensitive names and obvious secret content
const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const nameRules = [
  /(^|\/)\.env($|\.)/,
  /\.(pem|key|p12|pfx|p8|ppk|kdbx)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.|$)/,
  /(^|\/)(credentials|secrets?|token|auth)\.(json|ya?ml|txt)$/i,
];
let nameHits = 0;
for (const f of tracked) {
  if (nameRules.some((rx) => rx.test(f)) && !/\.(example|sample)$/i.test(f)) {
    bad(`sensitive-looking file is tracked: ${f}`);
    nameHits++;
  }
}
if (!nameHits) ok(`no sensitive-looking tracked file names (${tracked.length} tracked files)`);

const secretRules = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bAIza[0-9A-Za-z_-]{20,}/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
];
let contentHits = 0;
for (const f of tracked) {
  let text;
  try { text = readFileSync(f, 'utf8'); } catch { continue; }
  for (const rx of secretRules) {
    const m = text.match(rx);
    if (m) {
      bad(`possible secret in ${f}: ${m[0].slice(0, 32)}…`);
      contentHits++;
    }
  }
}
if (!contentHits) ok('no obvious key/token patterns in tracked files');

// 5. Packaging manifest (dry run)
try {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const [info] = JSON.parse(out);
  const names = info.files.map((f) => f.path);
  const required = ['package.json', 'index.js', 'client.js', 'cordis.patch.yml', 'README.md', 'LICENSE'];
  const missing = required.filter((f) => !names.includes(f));
  if (missing.length) bad(`npm pack is missing: ${missing.join(', ')}`);
  else ok(`npm pack --dry-run OK (${names.length} files, ${Math.round(info.size / 1024)} kB)`);
} catch (e) {
  bad(`npm pack --dry-run failed: ${firstLine(e)}`);
}

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
