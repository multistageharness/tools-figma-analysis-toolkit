import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { autolayoutAnalyzer, type FrameSizingCounts } from './autolayout.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function fileOf(children: FigmaNode[]): FigmaFile {
  return {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, children)]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
}

async function run(file: FigmaFile) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
  return autolayoutAnalyzer.run(ctx);
}

describe('autolayoutAnalyzer', () => {
  it('computes coverage over multi-child frames only', async () => {
    const file = fileOf([
      // Eligible + covered.
      node('1:1', 'Row', 'FRAME', { layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO' }, [
        node('1:2', 'A', 'RECTANGLE'),
        node('1:3', 'B', 'RECTANGLE'),
      ]),
      // Eligible, not covered.
      node('2:1', 'Loose', 'FRAME', {}, [node('2:2', 'A', 'RECTANGLE'), node('2:3', 'B', 'RECTANGLE')]),
      // Single-child: excluded from the denominator.
      node('3:1', 'Wrapper', 'FRAME', {}, [node('3:2', 'Only', 'RECTANGLE')]),
      // Leaf frame: excluded.
      node('4:1', 'Leaf', 'FRAME', {}),
    ]);
    const result = await run(file);
    expect(result.metrics['autolayout.coverage']).toBe(0.5);
  });

  it('flags fixed containers holding text, but not hug-sized ones', async () => {
    const file = fileOf([
      node('1:1', 'FixedCard', 'FRAME', { layoutMode: 'VERTICAL', primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED' }, [
        node('1:2', 'Label', 'TEXT', { characters: 'x' }),
        node('1:3', 'Fill', 'RECTANGLE'),
      ]),
      node('2:1', 'HugCard', 'FRAME', { layoutMode: 'VERTICAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO' }, [
        node('2:2', 'Label', 'TEXT', { characters: 'x' }),
        node('2:3', 'Fill', 'RECTANGLE'),
      ]),
    ]);
    const result = await run(file);
    const flagged = result.findings.filter((f) => f.message.includes('holds text')).map((f) => f.nodeId);
    expect(flagged).toEqual(['1:1']);
    expect(result.metrics['autolayout.fixedTextContainers']).toBe(1);
  });

  it('counts fragile mixes and emits per-frame sizing counts', async () => {
    const file = fileOf([
      node('1:1', 'Row', 'FRAME', { layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO' }, [
        node('1:2', 'Title', 'TEXT', { characters: 'x', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'HUG' }),
        node('1:3', 'Spacer', 'FRAME', { layoutSizingHorizontal: 'FILL', layoutSizingVertical: 'HUG' }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['autolayout.fragileMixes']).toBe(1);
    const frames = result.payload as FrameSizingCounts[];
    expect(frames).toHaveLength(1);
    expect(frames[0].counts.fill).toBeGreaterThan(0);
    expect(frames[0].counts.hug).toBeGreaterThan(0);
  });
});
