/**
 * Harness for the **fixture tier** — the always-on suites in `src/real/` that run against the
 * committed, distilled fixtures in `fixtures/real/`.
 *
 * Unlike `corpus.ts`, this module has **no skip guard**. The fixtures are committed, so they are
 * always there; a missing one is a hard failure, not a skip. These suites are what give CI
 * real-shape coverage with no token and no network.
 *
 * Intentionally outside the published build (see `corpus.ts`).
 */
import type { AnalyzerContext, AnalyzerResult } from '../core/analyzer.js';
import { buildDefaultRegistry } from '../cli/run-analyze.js';
import { buildNodeIndex } from '../core/node-index.js';
import { nodeTypeOf, type FigmaFile, type FigmaNode } from '../core/types.js';
import { walk } from '../core/walk.js';
import {
  loadRealFixture,
  readFixtureManifest,
  type FixtureManifestEntry,
} from './corpus.js';

export { loadRealFixture } from './corpus.js';

const manifest = readFixtureManifest();

/** The committed fixture keys, in manifest order. */
export function realFixtureKeys(): string[] {
  return manifest.files.map((entry) => entry.key);
}

/**
 * The fixture's provenance. Tests key off it to decide which assertions legitimately apply —
 * "variants finds a variant table" only holds for a fixture whose source actually had a
 * COMPONENT_SET.
 */
export function fixtureManifest(key: string): FixtureManifestEntry {
  const entry = manifest.files.find((f) => f.key === key);
  if (!entry) throw new Error(`no manifest entry for fixture '${key}' — run 'npm run corpus:distill'`);
  return entry;
}

/** Did the *source* file contain this node type? */
export function sourceHasType(key: string, type: string): boolean {
  return (fixtureManifest(key).sourceTypeHistogram[type] ?? 0) > 0;
}

/** Runs the full default registry (or a subset) and returns results keyed by analyzer id. */
export async function runAnalyzers(file: FigmaFile, ids?: string[]): Promise<Map<string, AnalyzerResult>> {
  const registry = buildDefaultRegistry();
  const ctx: AnalyzerContext = {
    file,
    index: buildNodeIndex(file),
    options: {},
    priorResults: new Map(),
  };
  const results = await registry.runAll(ctx, ids);
  return new Map(results.map((result) => [result.analyzerId, result]));
}

/** An independent traversal — never the analyzer's own count, or the assertion proves nothing. */
export function countNodes(file: FigmaFile, predicate: (node: FigmaNode) => boolean): number {
  let count = 0;
  walk(file.document, {
    enter(node) {
      if (predicate(node)) count += 1;
    },
  });
  return count;
}

/** Node-type histogram of the fixture as loaded, computed independently of `node-census`. */
export function typeCounts(file: FigmaFile): Map<string, number> {
  const counts = new Map<string, number>();
  walk(file.document, {
    enter(node) {
      const type = nodeTypeOf(node);
      counts.set(type, (counts.get(type) ?? 0) + 1);
    },
  });
  return counts;
}

export function collectNodes(file: FigmaFile, predicate: (node: FigmaNode) => boolean): FigmaNode[] {
  const nodes: FigmaNode[] = [];
  walk(file.document, {
    enter(node) {
      if (predicate(node)) nodes.push(node);
    },
  });
  return nodes;
}
