import type { Analyzer, AnalyzerResult } from '../core/analyzer.js';
import { nodeTypeOf } from '../core/types.js';
import { walk } from '../core/walk.js';

/**
 * Demo/proof analyzer: counts nodes per type across the whole file.
 * Metrics: `census.total` plus `census.<TYPE>` per encountered type.
 */
export const nodeCensus: Analyzer = {
  id: 'node-census',
  title: 'Node Census',
  category: 'inventory',
  run(ctx): AnalyzerResult {
    const counts = new Map<string, number>();
    let total = 0;
    walk(ctx.file.document, {
      enter(node) {
        total += 1;
        const type = nodeTypeOf(node);
        counts.set(type, (counts.get(type) ?? 0) + 1);
      },
    });

    const metrics: Record<string, number> = { 'census.total': total };
    for (const [type, count] of counts) metrics[`census.${type}`] = count;

    return {
      analyzerId: this.id,
      summary: `${total} nodes across ${counts.size} node types`,
      metrics,
      findings: [],
    };
  },
};
