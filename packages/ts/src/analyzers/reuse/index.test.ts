import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { loadFigmaFile } from '../../core/loader.js';
import { buildNodeIndex } from '../../core/node-index.js';
import { AnalyzerRegistry } from '../../core/registry.js';
import type { FigmaFile } from '../../core/types.js';
import { componentsAnalyzer } from '../components/index.js';
import { propertiesAnalyzer } from '../properties/index.js';
import { reuseAnalyzer } from './index.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/sample-file.json', import.meta.url));

async function run(file: FigmaFile) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
  const registry = new AnalyzerRegistry();
  registry.register(propertiesAnalyzer);
  registry.register(componentsAnalyzer);
  registry.register(reuseAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'reuse')!;
}

describe('reuseAnalyzer', () => {
  it('computes ratio metrics off the component graph (fixture hand-count)', async () => {
    const result = await run(loadFigmaFile(FIXTURE));
    expect(result.metrics['reuse.instanceCount']).toBe(2);
    expect(result.metrics['reuse.componentCount']).toBe(2);
    expect(result.metrics['reuse.avgInstancesPerComponent']).toBe(1);
    // State=Hover has 0 instances → single-use.
    expect(result.metrics['reuse.singleUseComponents']).toBe(1);
  });

  it('flags single-use components with an info finding', async () => {
    const result = await run(loadFigmaFile(FIXTURE));
    const singleUse = result.findings.find((f) => f.severity === 'info' && f.message.includes('over-abstraction'))!;
    expect(singleUse.nodeId).toBe('2:4');
  });

  it('wires lookalikes into count and ratio', async () => {
    const result = await run(loadFigmaFile(FIXTURE));
    // The fixture's hand-rebuilt 'Button copy' matches the Button component.
    expect(result.metrics['reuse.lookalikeCount']).toBe(1);
    expect(result.metrics['reuse.ratio']).toBeCloseTo(2 / 3, 4);
  });
});
