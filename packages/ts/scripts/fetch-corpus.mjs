#!/usr/bin/env node
/**
 * Downloads the real Figma files listed in the project-root `figma-files.json` into the
 * gitignored `packages/ts/corpus/`, one flat `<key>.json` per key.
 *
 * The fetch is delegated to the sibling `tools-figma-downloader` (v200) — this package
 * does not contain, and must not grow, a second Figma HTTP client. That downloader does
 * the skeleton → chunk → reconstruct pipeline that large files require, and writes
 * `<work-dir>/full.json`; we normalize that into the flat layout the test helpers expect.
 *
 *   FIGMA_TOKEN=figd_xxx node scripts/fetch-corpus.mjs [--force] [--only <key>]
 *
 * Exit codes: 0 = all good, 1 = at least one key failed to download,
 * 2 = misconfiguration (no token, downloader missing) — nothing was attempted.
 *
 * Requires `npm run build:testing` first (the npm script chains it); the corpus path
 * and key-manifest logic lives in `src/testing/corpus.ts` and is not duplicated here.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CORPUS_DIR, corpusPath, readFileKeys } from '../dist-testing/testing/corpus.js';

const EXIT_MISCONFIGURED = 2;

// Relative, never an absolute host path: the sibling is expected next to this project's root.
const DEFAULT_DOWNLOADER = fileURLToPath(
  new URL(
    '../../../../../tools-figma-downloader/v200/packages/figma-downloader-ts/bin/figma-download.mjs',
    import.meta.url,
  ),
);

function resolveDownloader() {
  const bin = process.env.FIGMA_DOWNLOADER_BIN || DEFAULT_DOWNLOADER;
  if (!existsSync(bin)) {
    console.error(
      `figma-analysis-toolkit: cannot find the figma-downloader CLI at ${bin}.\n` +
        'The corpus is fetched via the sibling tools-figma-downloader repo. Clone it next to this\n' +
        'repo, or set FIGMA_DOWNLOADER_BIN to the figma-download.mjs binary.',
    );
    process.exit(EXIT_MISCONFIGURED);
  }
  return bin;
}

function requireToken() {
  // Same precedence as the downloader's own integration scripts.
  const token = process.env.FIGMA_TOKEN || process.env.FIGMA_API_TOKEN || process.env.FIGMA_ACCESS_TOKEN;
  if (!token) {
    console.error(
      'figma-analysis-toolkit: no Figma token found.\n' +
        'Set one of FIGMA_TOKEN, FIGMA_API_TOKEN, or FIGMA_ACCESS_TOKEN, then re-run:\n' +
        '  FIGMA_TOKEN=figd_xxx npm run corpus:fetch --workspace=packages/ts\n' +
        'The corpus tier is optional — `npm test` passes without it.',
    );
    process.exit(EXIT_MISCONFIGURED);
  }
  // The downloader reads the token from the environment itself. Never echo the value.
}

/** A corpus file counts as present only if it parses and carries a document. */
function isUsableCorpusFile(path) {
  if (!existsSync(path)) return false;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed?.name === 'string' && typeof parsed?.document === 'object' && parsed.document !== null;
  } catch {
    return false;
  }
}

function moveInto(from, to) {
  try {
    renameSync(from, to);
  } catch {
    // Different filesystem (e.g. a tmpfs work dir) — fall back to copy + unlink.
    copyFileSync(from, to);
    unlinkSync(from);
  }
}

function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? args[onlyIdx + 1] : undefined;

  // Pre-flight both misconfiguration cases before writing anything at all.
  const bin = resolveDownloader();
  requireToken();

  const keys = readFileKeys().filter((key) => !only || key === only);
  if (keys.length === 0) {
    console.error(`figma-analysis-toolkit: no keys to fetch${only ? ` (--only ${only} matched nothing)` : ''}.`);
    process.exit(EXIT_MISCONFIGURED);
  }

  const workRoot = join(CORPUS_DIR, '.work');
  mkdirSync(CORPUS_DIR, { recursive: true });
  mkdirSync(workRoot, { recursive: true });

  let ok = 0;
  let skipped = 0;
  const failed = [];

  for (const key of keys) {
    const dest = corpusPath(key);
    if (!force && isUsableCorpusFile(dest)) {
      console.log(`skip ${key} (already present)`);
      skipped += 1;
      continue;
    }

    const workDir = join(workRoot, key);
    try {
      console.log(`fetch ${key} …`);
      // execFileSync, never execSync with an interpolated key: the key is external input.
      // --resume makes an interrupted batch cheap to finish. --mock is deliberately never
      // passed: a synthetic corpus would make every corpus-tier test pass while proving
      // nothing about real Figma data.
      execFileSync('node', [bin, '--file-key', key, '--work-dir', workDir, '--resume'], {
        stdio: ['ignore', 'inherit', 'inherit'],
      });

      const produced = join(workDir, 'full.json');
      if (!existsSync(produced)) {
        throw new Error(`downloader exited 0 but produced no ${produced}`);
      }
      moveInto(produced, dest);

      // A truncated download that silently landed would poison every corpus test downstream.
      if (!isUsableCorpusFile(dest)) {
        throw new Error('downloaded file is not a parseable Figma file (no document)');
      }
      rmSync(workDir, { recursive: true, force: true });
      ok += 1;
      console.log(`ok   ${key} → ${dest}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failed.push({ key, message });
      console.error(`fail ${key}: ${message}`);
    }
  }

  console.log(
    `\n→ done: ${ok} ok, ${skipped} skipped, ${failed.length} failed of ${keys.length} → ${join(CORPUS_DIR, '<key>.json')}`,
  );
  for (const f of failed) console.error(`  failed: ${f.key} — ${f.message}`);
  process.exit(failed.length > 0 ? 1 : 0);
}

main();
