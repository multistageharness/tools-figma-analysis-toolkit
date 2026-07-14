import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import type { ComponentGraph } from '../components/types.js';
import type { PropertyRecord } from '../properties/types.js';
import { findLookalikes } from './fingerprint.js';

export { fingerprint, findLookalikes, type LookalikeMatch } from './fingerprint.js';

/**
 * Component reuse health: instance/component ratios, over-abstraction
 * signals, and hand-rebuilt lookalike detection via structural fingerprints.
 */
export const reuseAnalyzer: Analyzer = {
  id: 'reuse',
  title: 'Reuse & Detached Detection',
  category: 'system-health',
  dependsOn: ['components', 'properties'],
  run(ctx): AnalyzerResult {
    const graph = ctx.priorResults.get('components')?.payload as ComponentGraph;
    const propertyRecords = (ctx.priorResults.get('properties')?.payload ?? []) as PropertyRecord[];

    const localComponents = graph.components.filter((c) => !c.remote);
    const instanceCount = graph.instances.length;
    const componentCount = localComponents.length;

    const findings: Finding[] = [];
    let singleUseComponents = 0;
    for (const component of localComponents) {
      const usage = graph.usageCounts[component.id] ?? 0;
      if (usage <= 1) {
        singleUseComponents += 1;
        findings.push({
          severity: 'info',
          nodeId: component.id,
          nodePath: ctx.index.pathOf(component.id),
          message: `component '${component.name}' has ${usage} instance(s) — possible over-abstraction`,
        });
      }
    }

    const lookalikes = findLookalikes(ctx.file, ctx.index, propertyRecords);
    for (const match of lookalikes) {
      const drift =
        match.driftedChannels.length > 0
          ? ` — drifted channels: ${match.driftedChannels.join(', ')}`
          : ' — structurally identical';
      findings.push({
        severity: 'warn',
        nodeId: match.candidateId,
        nodePath: match.candidatePath,
        message: `looks like a hand-rebuilt copy of component '${match.componentName}'${drift}`,
        data: match,
      });
    }

    const ratio = instanceCount + lookalikes.length === 0 ? 1 : instanceCount / (instanceCount + lookalikes.length);

    return {
      analyzerId: this.id,
      summary: `${instanceCount} instance(s) over ${componentCount} local component(s), ${lookalikes.length} lookalike(s)`,
      metrics: {
        'reuse.instanceCount': instanceCount,
        'reuse.componentCount': componentCount,
        'reuse.avgInstancesPerComponent': componentCount === 0 ? 0 : round4(instanceCount / componentCount),
        'reuse.singleUseComponents': singleUseComponents,
        'reuse.lookalikeCount': lookalikes.length,
        'reuse.ratio': round4(ratio),
      },
      findings,
      payload: { lookalikes },
    };
  },
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
