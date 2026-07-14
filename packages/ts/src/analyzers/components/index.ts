import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import { buildComponentCatalog } from './catalog.js';
import { buildInstanceGraph } from './instance-graph.js';

export type * from './types.js';
export { buildComponentCatalog, parseVariantName, type ComponentCatalog } from './catalog.js';
export { buildInstanceGraph } from './instance-graph.js';

/**
 * Component & variant catalog plus the instance usage graph. Payload:
 * `ComponentGraph` — powers reuse metrics (epic 03) and diff blast radius
 * (epic 05).
 */
export const componentsAnalyzer: Analyzer = {
  id: 'components',
  title: 'Component Inventory',
  category: 'inventory',
  run(ctx): AnalyzerResult {
    const catalog = buildComponentCatalog(ctx.file, ctx.index);
    const graph = buildInstanceGraph(ctx.file, ctx.index, catalog);

    const findings: Finding[] = [];
    let orphans = 0;
    for (const component of graph.components) {
      if (component.remote) continue;
      if ((graph.usageCounts[component.id] ?? 0) === 0) {
        orphans += 1;
        findings.push({
          severity: 'warn',
          nodeId: component.id,
          nodePath: ctx.index.pathOf(component.id),
          message: `local component '${component.name}' has zero instances (orphan)`,
        });
      }
    }

    for (const name of catalog.unparseableVariantNames) {
      findings.push({
        severity: 'warn',
        message: `variant name '${name}' does not parse as comma-separated Prop=Value pairs`,
      });
    }

    return {
      analyzerId: this.id,
      summary: `${graph.components.length} components, ${graph.instances.length} instances`,
      metrics: {
        'components.total': graph.components.length,
        'components.orphans': orphans,
        'components.instanceTotal': graph.instances.length,
      },
      findings,
      payload: graph,
    };
  },
};
