#!/usr/bin/env node
/**
 * Turns every real file in the gitignored `corpus/` into a small, redacted, **committed**
 * fixture under `fixtures/real/`, plus a `manifest.json` recording where each came from.
 *
 *   npm run corpus:distill --workspace=packages/ts
 *
 * Build-surface note (this resolves the open question in the plan's distill-driver task):
 * the script is `.mjs` and `distill()` is TypeScript, so it consumes the `dist-testing/`
 * build produced by `tsconfig.testing.json`. That keeps `src/testing/**` out of the
 * published `dist/` while still giving the scripts runnable JS — no new dependency, and
 * the npm script chains the build the way `demo` already does.
 *
 * Exit codes: 0 = ok, 2 = no corpus on disk (nothing written).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  REAL_FIXTURES_DIR,
  listCorpus,
  loadCorpusFile,
  realFixturePath,
} from '../dist-testing/testing/corpus.js';
import {
  DEFAULT_NODE_BUDGET,
  countNodes,
  distill,
  redactText,
  stableStringify,
  stringifyFixture,
} from '../dist-testing/testing/distill.js';
import { nodeTypeOf } from '../dist-testing/core/types.js';
import { walk } from '../dist-testing/core/walk.js';

const EXIT_NO_CORPUS = 2;

/** Committed fixtures stay reviewable in a PR — hard cap, enforced not just documented. */
const MAX_FIXTURE_BYTES = 200 * 1024;

/**
 * The real files are ~400–1,100 nodes, so the 2,000-node budget never binds; the 200 KB
 * cap does. Rather than let one huge file silently blow the cap (or hand-tune a budget per
 * key), step the budget down deterministically until the serialized fixture fits. The
 * effective budget lands in the manifest so a reader can see what each fixture cost.
 */
const BUDGET_LADDER = [DEFAULT_NODE_BUDGET, 1500, 1000, 800, 650, 500, 400, 300, 200, 120, 80, 50];

function sourceStats(file) {
  const histogram = {};
  let nodeCount = 0;
  walk(file.document, {
    enter(node) {
      nodeCount += 1;
      const type = nodeTypeOf(node);
      histogram[type] = (histogram[type] ?? 0) + 1;
    },
  });
  const sorted = {};
  for (const type of Object.keys(histogram).sort()) sorted[type] = histogram[type];
  return { nodeCount, histogram: sorted };
}

function main() {
  const keys = listCorpus();
  if (keys.length === 0) {
    console.error(
      'figma-analysis-toolkit: no corpus on disk — nothing to distill.\n' +
        "Run 'npm run corpus:fetch --workspace=packages/ts' first (needs FIGMA_TOKEN).",
    );
    process.exit(EXIT_NO_CORPUS);
  }

  mkdirSync(REAL_FIXTURES_DIR, { recursive: true });
  const entries = [];

  for (const key of keys) {
    const file = loadCorpusFile(key);
    const stats = sourceStats(file);

    let chosen;
    for (const nodeBudget of BUDGET_LADDER) {
      const distilled = distill(file, { nodeBudget });
      const json = stringifyFixture(distilled);
      const bytes = Buffer.byteLength(json, 'utf8');
      chosen = { nodeBudget, distilled, json, bytes };
      if (bytes <= MAX_FIXTURE_BYTES) break;
    }
    if (chosen.bytes > MAX_FIXTURE_BYTES) {
      console.error(
        `fail ${key}: cannot fit under ${MAX_FIXTURE_BYTES} bytes even at the smallest budget ` +
          `(${chosen.bytes} bytes at nodeBudget=${chosen.nodeBudget}).`,
      );
      process.exit(1);
    }

    writeFileSync(realFixturePath(key), chosen.json, 'utf8');
    const distilledNodeCount = countNodes(chosen.distilled.document);
    entries.push({
      key,
      sourceName: redactText(file.name),
      sourceLastModified: file.lastModified,
      sourceVersion: file.version,
      sourceNodeCount: stats.nodeCount,
      distilledNodeCount,
      nodeBudget: chosen.nodeBudget,
      sourceTypeHistogram: stats.histogram,
      pageCount: file.document.children.length,
      componentCount: Object.keys(file.components).length,
      componentSetCount: Object.keys(file.componentSets).length,
      styleCount: Object.keys(file.styles).length,
    });
    console.log(
      `ok   ${key} — ${stats.nodeCount} → ${distilledNodeCount} nodes, ` +
        `${(chosen.bytes / 1024).toFixed(1)} KB (budget ${chosen.nodeBudget})`,
    );
  }

  // No `generatedAt`: it would make every regeneration a diff and tells the reader nothing
  // that `sourceLastModified` does not.
  const manifest = {
    generatedBy: 'scripts/distill-corpus.mjs',
    defaultNodeBudget: DEFAULT_NODE_BUDGET,
    maxFixtureBytes: MAX_FIXTURE_BYTES,
    files: entries,
  };
  writeFileSync(join(REAL_FIXTURES_DIR, 'manifest.json'), stableStringify(manifest), 'utf8');
  console.log(`\n→ distilled ${entries.length} file(s) → ${REAL_FIXTURES_DIR}`);
}

main();
