import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { loadFigmaFile } from '../../core/loader.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { FigmaFile } from '../../core/types.js';
import { componentsAnalyzer } from './index.js';
import type { ComponentGraph } from './types.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/sample-file.json', import.meta.url));

function ctxOf(file: FigmaFile): AnalyzerContext {
  return { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
}

describe('componentsAnalyzer', () => {
  it('builds the instance graph with usage counts and screen attribution', async () => {
    const file = loadFigmaFile(FIXTURE);
    const result = await componentsAnalyzer.run(ctxOf(file));
    const graph = result.payload as ComponentGraph;

    expect(result.metrics['components.total']).toBe(2);
    expect(result.metrics['components.instanceTotal']).toBe(2);
    expect(graph.usageCounts['2:2']).toBe(2);
    expect(graph.usageCounts['2:4']).toBeUndefined();

    const homeEdge = graph.instances.find((e) => e.instanceId === '1:4')!;
    expect(homeEdge.componentId).toBe('2:2');
    expect(homeEdge.screen).toBe('Home');
    const detailsEdge = graph.instances.find((e) => e.instanceId === '3:3')!;
    expect(detailsEdge.screen).toBe('Details');
  });

  it('flags local zero-instance components as orphans', async () => {
    const file = loadFigmaFile(FIXTURE);
    const result = await componentsAnalyzer.run(ctxOf(file));
    expect(result.metrics['components.orphans']).toBe(1);
    const orphan = result.findings.find((f) => f.severity === 'warn')!;
    expect(orphan.nodeId).toBe('2:4');
    expect(orphan.message).toContain('orphan');
  });

  it('parses fixture variant names into props', async () => {
    const file = loadFigmaFile(FIXTURE);
    const result = await componentsAnalyzer.run(ctxOf(file));
    const graph = result.payload as ComponentGraph;
    const variant = graph.components.find((c) => c.id === '2:2')!;
    expect(variant.variantProps).toEqual({ State: 'Default' });
    expect(graph.sets[0].variantAxes).toEqual(['State']);
  });
});
