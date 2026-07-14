import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import { AnalyzerRegistry } from '../../core/registry.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { componentsAnalyzer } from '../components/index.js';
import { propertiesAnalyzer } from '../properties/index.js';
import { colorOnlyAnalyzer } from './color-only.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

const solid = (r: number, g: number, b: number) => [{ type: 'SOLID', color: { r, g, b, a: 1 } }];
const box = (w: number, h: number) => ({ absoluteBoundingBox: { x: 0, y: 0, width: w, height: h } });

function fileWithSet(members: FigmaNode[]): FigmaFile {
  return {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [
      node('1:0', 'Page', 'CANVAS', {}, [node('2:0', 'Badge', 'COMPONENT_SET', {}, members)]),
    ]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
}

async function run(file: FigmaFile) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
  const registry = new AnalyzerRegistry();
  registry.register(propertiesAnalyzer);
  registry.register(componentsAnalyzer);
  registry.register(colorOnlyAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'color-only')!;
}

describe('colorOnlyAnalyzer', () => {
  it('flags a semantic state variant that differs only by fill color', async () => {
    const file = fileWithSet([
      node('2:1', 'State=Default', 'COMPONENT', { fills: solid(0.9, 0.9, 0.9), ...box(80, 24) }, [
        node('2:1t', 'Label', 'TEXT', { characters: 'Status', fills: solid(0.1, 0.1, 0.1), ...box(60, 16) }),
      ]),
      node('2:2', 'State=Error', 'COMPONENT', { fills: solid(1, 0, 0), ...box(80, 24) }, [
        node('2:2t', 'Label', 'TEXT', { characters: 'Status', fills: solid(0.1, 0.1, 0.1), ...box(60, 16) }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['a11y.colorOnlyStates']).toBe(1);
    const finding = result.findings[0];
    expect(finding.severity).toBe('warn');
    expect(finding.nodeId).toBe('2:2');
    expect(finding.message).toContain('by color alone');
  });

  it('does not flag a variant that also adds an icon (structural delta)', async () => {
    const file = fileWithSet([
      node('2:1', 'State=Default', 'COMPONENT', { fills: solid(0.9, 0.9, 0.9), ...box(80, 24) }, [
        node('2:1t', 'Label', 'TEXT', { characters: 'Status', ...box(60, 16) }),
      ]),
      node('2:2', 'State=Error', 'COMPONENT', { fills: solid(1, 0, 0), ...box(80, 24) }, [
        node('2:2t', 'Label', 'TEXT', { characters: 'Status', ...box(60, 16) }),
        node('2:2i', 'icon/error', 'VECTOR', { ...box(16, 16) }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['a11y.colorOnlyStates']).toBe(0);
    expect(result.findings).toEqual([]);
  });

  it('skips mismatched-structure pairs without crashing', async () => {
    const file = fileWithSet([
      node('2:1', 'State=Default', 'COMPONENT', { ...box(80, 24) }, [
        node('2:1t', 'Label', 'TEXT', { characters: 'Status', ...box(60, 16) }),
      ]),
      node('2:2', 'State=Error', 'COMPONENT', { fills: solid(1, 0, 0), ...box(80, 24) }, [
        node('2:2r', 'Swap', 'RECTANGLE', { ...box(60, 16) }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['a11y.colorOnlySkipped']).toBe(1);
    expect(result.metrics['a11y.colorOnlyStates']).toBe(0);
  });

  it('does not flag non-semantic state values even when color-only', async () => {
    const file = fileWithSet([
      node('2:1', 'State=Default', 'COMPONENT', { fills: solid(0.9, 0.9, 0.9), ...box(80, 24) }, [
        node('2:1t', 'Label', 'TEXT', { characters: 'Status', ...box(60, 16) }),
      ]),
      node('2:2', 'State=Alt', 'COMPONENT', { fills: solid(0.2, 0.2, 0.9), ...box(80, 24) }, [
        node('2:2t', 'Label', 'TEXT', { characters: 'Status', ...box(60, 16) }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['a11y.colorOnlyStates']).toBe(0);
  });
});
