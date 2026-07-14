import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import { AnalyzerRegistry } from '../../core/registry.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { propertiesAnalyzer } from '../properties/index.js';
import { spacingAnalyzer } from './spacing.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

// Auto-layout frames: itemSpacing 8 (×1), 12 (×1), 13 (padding on a third frame ×4 sides + itemSpacing 13).
const file: FigmaFile = {
  name: 'T',
  document: node('0:0', 'Doc', 'DOCUMENT', {}, [
    node('1:0', 'Page', 'CANVAS', {}, [
      node('1:1', 'A', 'FRAME', { layoutMode: 'HORIZONTAL', itemSpacing: 8 }, [node('1:1a', 'x', 'RECTANGLE')]),
      node('1:2', 'B', 'FRAME', { layoutMode: 'VERTICAL', itemSpacing: 12 }, [node('1:2a', 'x', 'RECTANGLE')]),
      node(
        '1:3',
        'C',
        'FRAME',
        { layoutMode: 'HORIZONTAL', itemSpacing: 13, paddingLeft: 13, paddingRight: 13, paddingTop: 13, paddingBottom: 13 },
        [node('1:3a', 'x', 'RECTANGLE')],
      ),
      // Non-auto-layout frame: its spacing values are ignored.
      node('1:4', 'D', 'FRAME', { itemSpacing: 99 }),
    ]),
  ]) as DocumentNode,
  components: {},
  componentSets: {},
  styles: {},
};

async function run(options: Record<string, unknown> = {}) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options, priorResults: new Map() };
  const registry = new AnalyzerRegistry();
  registry.register(propertiesAnalyzer);
  registry.register(spacingAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'spacing')!;
}

describe('spacingAnalyzer', () => {
  it('computes the on-grid ratio weighted by usage and flags off-grid values', async () => {
    const result = await run();
    // Values: 8×1, 12×1 on-grid; 13×5 off-grid → 2/7.
    expect(result.metrics['spacing.onGridRatio']).toBeCloseTo(2 / 7, 4);
    expect(result.metrics['spacing.distinctValues']).toBe(3);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].message).toBe('13px used 5× — off the 4px grid, nearest grid value 12');
  });

  it('honors a custom gridBase (8 flags 12)', async () => {
    const result = await run({ gridBase: 8 });
    const flaggedValues = result.findings.map((f) => (f.data as { value: number }).value).sort((a, b) => a - b);
    expect(flaggedValues).toEqual([12, 13]);
    const twelve = result.findings.find((f) => (f.data as { value: number }).value === 12)!;
    // 12 is equidistant between 8 and 16; Math.round breaks the tie upward.
    expect(twelve.message).toContain('nearest grid value 16');
  });
});
