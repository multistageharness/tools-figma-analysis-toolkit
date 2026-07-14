import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { overflowAnalyzer } from './overflow.js';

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
  return overflowAnalyzer.run(ctx);
}

const box = (x: number, y: number, width: number, height: number) => ({ absoluteBoundingBox: { x, y, width, height } });

describe('overflowAnalyzer', () => {
  it('flags text ending within 2px of its clipping ancestor edge', async () => {
    const file = fileOf([
      node('1:1', 'Clipper', 'FRAME', { clipsContent: true, ...box(0, 0, 200, 100) }, [
        node('1:2', 'Tight', 'TEXT', { characters: 'x', ...box(10, 10, 189, 20) }),
        node('1:3', 'Comfortable', 'TEXT', { characters: 'x', ...box(10, 40, 100, 20) }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['overflow.textAtBounds']).toBe(1);
    const finding = result.findings.find((f) => f.message.includes('truncation risk'))!;
    expect(finding.nodeId).toBe('1:2');
  });

  it('skips hug-sized text inside a fill-sized parent (it reflows)', async () => {
    const file = fileOf([
      node('1:1', 'Clipper', 'FRAME', { clipsContent: true, layoutMode: 'HORIZONTAL', ...box(0, 0, 200, 100) }, [
        node('1:2', 'Row', 'FRAME', { layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'FILL', ...box(0, 0, 200, 40) }, [
          node('1:3', 'Hugged', 'TEXT', { characters: 'x', layoutSizingHorizontal: 'HUG', ...box(0, 10, 199, 20) }),
        ]),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['overflow.textAtBounds']).toBe(0);
  });

  it('reports children overhanging their parent with per-side pixel counts', async () => {
    const file = fileOf([
      node('1:1', 'Parent', 'FRAME', { ...box(0, 0, 100, 100) }, [
        node('1:2', 'Escapee', 'RECTANGLE', { layoutPositioning: 'ABSOLUTE', ...box(50, 10, 60, 20) }),
        node('1:3', 'Contained', 'RECTANGLE', { ...box(10, 40, 50, 20) }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['overflow.childExceedsParent']).toBe(1);
    const finding = result.findings.find((f) => f.nodeId === '1:2')!;
    expect(finding.message).toContain('right 10px');
  });

  it('skips children of non-clipping groups', async () => {
    const file = fileOf([
      node('1:1', 'Group', 'GROUP', { ...box(0, 0, 100, 100) }, [
        node('1:2', 'Sticker', 'VECTOR', { ...box(90, 90, 30, 30) }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['overflow.childExceedsParent']).toBe(0);
  });
});
