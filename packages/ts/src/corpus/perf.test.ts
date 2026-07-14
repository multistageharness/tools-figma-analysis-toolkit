/**
 * Corpus tier — a wall-clock guardrail for the full registry on the largest real file.
 *
 * This exists to catch an accidental O(n²) traversal — a per-node scan of the whole node index is
 * the classic way to write one, and it is invisible on a 20-node synthetic fixture. It is not a
 * benchmark: the budget is deliberately loose, so a slow laptop or a noisy CI runner does not turn
 * it red.
 */
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../core/analyzer.js';
import { buildDefaultRegistry } from '../cli/run-analyze.js';
import { buildNodeIndex } from '../core/node-index.js';
import { walk } from '../core/walk.js';
import { hasCorpus, listCorpus, loadCorpusFile } from '../testing/corpus.js';

/**
 * Full-registry wall clock on the largest corpus file. **Measured at 36 ms over 1,115 nodes** on an
 * M-series Mac, Node 22.17.
 *
 * The budget is ~140× that measurement — loose enough that a slow laptop or a noisy CI runner never
 * turns it red, tight enough to still catch what it exists to catch: an accidental O(n²) traversal,
 * which at this corpus size means a ~100× regression (36 ms → 3.6 s). If it fails, the cause is
 * almost certainly a per-node scan of the full node index, not a slow machine.
 *
 * (The plan specified 30,000 ms, but that assumed a corpus of 40,000-node files. Against these
 * ~1,000-node files a 30-second budget would absorb a 100× regression without complaint, which
 * would make the guardrail decorative.)
 */
const FULL_REGISTRY_BUDGET_MS = 5_000;

/** Above the budget, so a breach fails on the assertion — which reports how far over it went. */
const TEST_TIMEOUT_MS = FULL_REGISTRY_BUDGET_MS + 30_000;

function nodeCount(key: string): number {
  let count = 0;
  walk(loadCorpusFile(key).document, {
    enter() {
      count += 1;
    },
  });
  return count;
}

describe.skipIf(!hasCorpus())('full-registry performance on the largest real file', () => {
  it(
    'runs every analyzer within the budget',
    async () => {
      // Computed, never hard-coded: the corpus can be partial.
      const largest = listCorpus()
        .map((key) => ({ key, nodes: nodeCount(key) }))
        .sort((a, b) => b.nodes - a.nodes)[0];

      const file = loadCorpusFile(largest.key);
      const registry = buildDefaultRegistry();
      const ctx: AnalyzerContext = {
        file,
        index: buildNodeIndex(file),
        options: {},
        priorResults: new Map(),
      };

      const started = performance.now();
      const results = await registry.runAll(ctx);
      const elapsed = performance.now() - started;

      // Reported on pass as well as fail, so shrinking headroom is visible in the output long
      // before it becomes a red build.
      const used = ((elapsed / FULL_REGISTRY_BUDGET_MS) * 100).toFixed(1);
      console.info(
        `  perf: ${results.length} analyzers over ${largest.nodes.toLocaleString()} nodes in ` +
          `${Math.round(elapsed).toLocaleString()} ms (budget ${FULL_REGISTRY_BUDGET_MS.toLocaleString()} ms, ${used}% used)`,
      );

      if (elapsed >= FULL_REGISTRY_BUDGET_MS) {
        // Name the culprit rather than just the total: re-run each analyzer alone and rank them.
        const breakdown: Array<{ id: string; ms: number }> = [];
        for (const analyzer of registry.list()) {
          const solo: AnalyzerContext = {
            file,
            index: buildNodeIndex(file),
            options: {},
            priorResults: new Map(),
          };
          const start = performance.now();
          await buildDefaultRegistry().runAll(solo, [analyzer.id]);
          breakdown.push({ id: analyzer.id, ms: performance.now() - start });
        }
        breakdown.sort((a, b) => b.ms - a.ms);
        console.error('  slowest analyzers:');
        for (const entry of breakdown.slice(0, 5)) {
          console.error(`    ${entry.id.padEnd(18)} ${Math.round(entry.ms).toLocaleString()} ms`);
        }
      }

      expect(
        elapsed,
        `the full registry took ${Math.round(elapsed)} ms over ${largest.nodes} nodes, ` +
          `past the ${FULL_REGISTRY_BUDGET_MS} ms budget — look for a per-node scan of the node index`,
      ).toBeLessThan(FULL_REGISTRY_BUDGET_MS);
    },
    TEST_TIMEOUT_MS,
  );
});
