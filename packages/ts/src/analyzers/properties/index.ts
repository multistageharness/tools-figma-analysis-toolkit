import type { Analyzer, AnalyzerResult } from '../../core/analyzer.js';
import { extractProperties } from './extract.js';

export type * from './types.js';
export { extractProperties, extractRecord, collectBindings, inferWeight } from './extract.js';
export { rgbaToHex, normalizePaint } from './color.js';

/**
 * Inventory of normalized per-node properties (paints, geometry, layout,
 * typography, effects, style/variable bindings). Payload: `PropertyRecord[]`.
 */
export const propertiesAnalyzer: Analyzer = {
  id: 'properties',
  title: 'Property Inventory',
  category: 'inventory',
  run(ctx): AnalyzerResult {
    const records = extractProperties(ctx);
    return {
      analyzerId: this.id,
      summary: `extracted properties for ${records.length} visible nodes`,
      metrics: { 'properties.nodeCount': records.length },
      findings: [],
      payload: records,
    };
  },
};
