/**
 * Corpus tier — every registered analyzer against every real file.
 *
 * `AnalyzerRegistry.runAll()` catches analyzer exceptions and turns them into a result carrying
 * `error` and a `crashed: …` summary. That is correct production behavior (one bad analyzer must
 * not kill the run) and terrible test behavior: a crashing analyzer produces a *successful* run
 * with a quietly poisoned result, and nothing in the existing suite asserts `error` is unset.
 *
 * So this suite fails loudly on any `error`, naming both the analyzer and the file.
 */
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext, AnalyzerResult } from '../core/analyzer.js';
import { buildNodeIndex } from '../core/node-index.js';
import type { FigmaFile } from '../core/types.js';
import { buildDefaultRegistry } from '../cli/run-analyze.js';
import { hasCorpus, listCorpus, loadCorpusFile } from '../testing/corpus.js';

const keys = hasCorpus() ? listCorpus() : [];
const SEVERITIES = new Set(['info', 'warn', 'fail']);

async function runAll(file: FigmaFile): Promise<AnalyzerResult[]> {
  const registry = buildDefaultRegistry();
  const ctx: AnalyzerContext = {
    file,
    index: buildNodeIndex(file),
    options: {},
    priorResults: new Map(),
  };
  return registry.runAll(ctx);
}

describe.skipIf(!hasCorpus())('every analyzer survives every real file', () => {
  it.each(keys)('%s', async (key) => {
    const file = loadCorpusFile(key);
    const results = await runAll(file);

    expect(results.length).toBe(buildDefaultRegistry().list().length);

    const crashed = results.filter((r) => r.error !== undefined);
    expect(
      crashed.map((r) => `${r.analyzerId}: ${r.error}`),
      `${key}: ${crashed.length} analyzer(s) crashed on this real file`,
    ).toEqual([]);
  });
});

describe.skipIf(!hasCorpus())('result shape invariants hold on real data', () => {
  it.each(keys)('%s', async (key) => {
    const file = loadCorpusFile(key);
    const index = buildNodeIndex(file);
    const results = await runAll(file);

    /**
     * `Finding.nodeId` must resolve via `buildNodeIndex()` — that is what the field means, and
     * what a consumer (report link, UI deep-link) does with it.
     *
     * This assertion used to be weaker: it also accepted an id from the *metadata* space
     * (`components` / `componentSets` / `styles`), because `naming` reported convention
     * violations against **remote** library components, which are declared in the metadata maps
     * with no node in this file's tree. That tolerance was F-0002. `naming` now skips remote
     * entities (matching its four siblings), so the escape hatch is gone and an id that does not
     * resolve in the node index is a dangling reference.
     */

    for (const result of results) {
      const where = `${key} / ${result.analyzerId}`;
      expect(result.analyzerId, `${where}: missing analyzerId`).toBeTruthy();
      expect(result.summary.length, `${where}: empty summary`).toBeGreaterThan(0);

      // NaN and Infinity are live risks in the contrast and style-drift math on degenerate
      // real-world paints (zero-alpha fills, zero-area boxes) — exactly what synthetic fixtures
      // never contain.
      for (const [metric, value] of Object.entries(result.metrics)) {
        expect(Number.isFinite(value), `${where}: metric '${metric}' is not finite (${value})`).toBe(true);
      }

      for (const finding of result.findings) {
        expect(SEVERITIES.has(finding.severity), `${where}: invalid severity '${finding.severity}'`).toBe(true);
        expect(finding.message.length, `${where}: empty finding message`).toBeGreaterThan(0);
        if (finding.nodeId === undefined) continue;

        expect(
          index.byId(finding.nodeId),
          `${where}: finding points at '${finding.nodeId}' (${finding.message}), which does not ` +
            'resolve in the node index — a consumer cannot navigate to it',
        ).toBeDefined();
      }
    }
  });
});

describe.skipIf(!hasCorpus())('analyzers are deterministic on real data', () => {
  it.each(keys)('%s — two runs produce deep-equal metrics', async (key) => {
    // Two separately loaded copies, so a transform that memoizes across calls is caught too.
    const first = await runAll(loadCorpusFile(key));
    const second = await runAll(loadCorpusFile(key));

    const metricsOf = (results: AnalyzerResult[]): Record<string, Record<string, number>> =>
      Object.fromEntries(results.map((r) => [r.analyzerId, r.metrics]));

    // The classic failure this catches is Set/Map iteration order leaking into a metric —
    // invisible on a 20-node synthetic fixture, routine on a 1,000-node real one.
    expect(metricsOf(second)).toEqual(metricsOf(first));
    expect(second.map((r) => r.summary)).toEqual(first.map((r) => r.summary));
  });
});
