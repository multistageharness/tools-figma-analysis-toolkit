#!/usr/bin/env node
/**
 * Regenerates the golden metric baselines in `fixtures/real/goldens/<key>.json` — one per committed
 * fixture, produced by running the full analyzer registry over it.
 *
 *   npm run corpus:goldens --workspace=packages/ts
 *
 * The goldens are what turn the fixture tier from "the analyzers still run" into "the analyzers
 * still say the same thing". They need no corpus: they are derived from the committed fixtures, so
 * anyone can regenerate them and CI can check them.
 *
 * What is baselined: **metrics** (the analyzers' quantitative claims) and **finding counts by
 * severity** (their verdict, in aggregate). Deliberately not messages (prose, changes for
 * non-behavioral reasons), node ids (would break on every fixture regeneration), or payloads (large,
 * and their diffs are unreadable).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { REAL_FIXTURES_DIR, readFixtureManifest } from '../dist-testing/testing/corpus.js';
import { stableStringify } from '../dist-testing/testing/distill.js';
import { loadRealFixture, runAnalyzers } from '../dist-testing/testing/fixtures.js';

/** Floats are rounded here so the golden does not encode noise the tolerance ignores anyway. */
const FLOAT_PRECISION = 4;

function roundMetric(value) {
  return Number.isInteger(value) ? value : Number(value.toFixed(FLOAT_PRECISION));
}

export function goldenFor(key, results) {
  const analyzers = {};
  for (const id of [...results.keys()].sort()) {
    const result = results.get(id);
    const metrics = {};
    for (const name of Object.keys(result.metrics).sort()) {
      metrics[name] = roundMetric(result.metrics[name]);
    }
    const findings = { info: 0, warn: 0, fail: 0 };
    for (const finding of result.findings) findings[finding.severity] += 1;
    analyzers[id] = { metrics, findings };
  }
  return { key, analyzers };
}

async function main() {
  const dir = join(REAL_FIXTURES_DIR, 'goldens');
  mkdirSync(dir, { recursive: true });

  const keys = readFixtureManifest().files.map((entry) => entry.key);
  for (const key of keys) {
    const results = await runAnalyzers(loadRealFixture(key));
    const golden = goldenFor(key, results);
    writeFileSync(join(dir, `${key}.json`), stableStringify(golden), 'utf8');

    const metricCount = Object.values(golden.analyzers).reduce(
      (sum, entry) => sum + Object.keys(entry.metrics).length,
      0,
    );
    console.log(`ok   ${key} — ${Object.keys(golden.analyzers).length} analyzers, ${metricCount} metrics`);
  }
  console.log(`\n→ wrote ${keys.length} golden(s) → ${dir}`);
}

main();
