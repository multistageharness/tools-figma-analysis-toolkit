/**
 * Fixture tier — golden metric baselines.
 *
 * The other `src/real/` suites assert that the analyzers still *run* and still obey their
 * invariants. These assert they still *say the same thing*: every metric and every finding count,
 * per analyzer, per fixture, against a committed baseline.
 *
 * Regenerate with `npm run corpus:goldens --workspace=packages/ts` — but read the diff first. A
 * golden that changed because behavior changed is a decision; a golden regenerated on reflex is a
 * regression waved through.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AnalyzerResult, Severity } from '../core/analyzer.js';
import { REAL_FIXTURES_DIR } from '../testing/corpus.js';
import { loadRealFixture, realFixtureKeys, runAnalyzers } from '../testing/fixtures.js';

const keys = realFixtureKeys();
const REGENERATE = "run 'npm run corpus:goldens --workspace=packages/ts' and commit the result";

interface Golden {
  key: string;
  analyzers: Record<string, { metrics: Record<string, number>; findings: Record<Severity, number> }>;
}

function readGolden(key: string): Golden {
  const path = join(REAL_FIXTURES_DIR, 'goldens', `${key}.json`);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Golden;
  } catch {
    throw new Error(`no golden baseline for fixture '${key}' at ${path} — ${REGENERATE}`);
  }
}

function severityCounts(result: AnalyzerResult): Record<Severity, number> {
  const counts: Record<Severity, number> = { info: 0, warn: 0, fail: 0 };
  for (const finding of result.findings) counts[finding.severity] += 1;
  return counts;
}

describe('analyzer metrics match their golden baselines', () => {
  it.each(keys)('%s', async (key) => {
    const golden = readGolden(key);
    const live = await runAnalyzers(loadRealFixture(key));

    // An analyzer that vanished from the registry, or appeared in it.
    expect([...live.keys()].sort(), `${key}: the analyzer set changed — ${REGENERATE}`).toEqual(
      Object.keys(golden.analyzers).sort(),
    );

    for (const [analyzerId, baseline] of Object.entries(golden.analyzers)) {
      const result = live.get(analyzerId)!;
      const where = `${key} / ${analyzerId}`;

      for (const [metric, expected] of Object.entries(baseline.metrics)) {
        const actual = result.metrics[metric];
        // A silently dropped metric is the more alarming direction, and gets its own message: a
        // "just regenerate" reflex would paper straight over it.
        expect(
          actual,
          `${where}: metric '${metric}' disappeared — an analyzer stopped emitting it`,
        ).toBeDefined();

        if (Number.isInteger(expected)) {
          // Counts move for behavioral reasons, never float noise.
          expect(actual, `${where}: metric '${metric}' drifted ${expected} → ${actual} — ${REGENERATE}`).toBe(
            expected,
          );
        } else {
          // Tighter than the 4dp the goldens are written at, so genuine drift is caught while
          // float-representation noise is not.
          expect(actual, `${where}: metric '${metric}' drifted ${expected} → ${actual} — ${REGENERATE}`).toBeCloseTo(
            expected,
            3,
          );
        }
      }

      for (const metric of Object.keys(result.metrics)) {
        expect(
          baseline.metrics[metric],
          `${where}: new metric '${metric}' is not in the golden — ${REGENERATE}`,
        ).toBeDefined();
      }

      expect(
        severityCounts(result),
        `${where}: the finding counts by severity changed — ${REGENERATE}`,
      ).toEqual(baseline.findings);
    }
  });
});

describe('the goldens are a meaningful baseline', () => {
  it('every fixture has a golden covering every registered analyzer', async () => {
    for (const key of keys) {
      const golden = readGolden(key);
      const live = await runAnalyzers(loadRealFixture(key));
      expect(Object.keys(golden.analyzers).length).toBe(live.size);
    }
  });

  it('the goldens record real numbers, not a wall of zeros', () => {
    // A baseline of all-zero metrics would "pass" forever while proving nothing. This is the guard
    // against a golden generated from an empty or broken fixture set.
    let nonZero = 0;
    let total = 0;
    for (const key of keys) {
      for (const entry of Object.values(readGolden(key).analyzers)) {
        for (const value of Object.values(entry.metrics)) {
          total += 1;
          if (value !== 0) nonZero += 1;
        }
      }
    }
    expect(total).toBeGreaterThan(500);
    expect(nonZero / total, 'the golden baselines are mostly zeros — are the fixtures real?').toBeGreaterThan(0.3);
  });
});
