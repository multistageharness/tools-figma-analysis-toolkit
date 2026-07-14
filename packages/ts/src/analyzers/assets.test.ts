import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../core/analyzer.js';
import { buildNodeIndex } from '../core/node-index.js';
import { AnalyzerRegistry } from '../core/registry.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { assetsAnalyzer } from './assets.js';
import { propertiesAnalyzer } from './properties/index.js';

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
  const registry = new AnalyzerRegistry();
  registry.register(propertiesAnalyzer);
  registry.register(assetsAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'assets')!;
}

const imageFill = (ref: string) => ({ fills: [{ type: 'IMAGE', imageRef: ref }] });

describe('assetsAnalyzer', () => {
  it('reports one finding listing all locations of a duplicated imageRef', async () => {
    const file = fileOf([
      node('1:1', 'Screen A', 'FRAME', {}, [
        node('1:2', 'Hero', 'RECTANGLE', { ...imageFill('img-dup'), absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 50 } }),
        node('1:3', 'Thumb', 'RECTANGLE', imageFill('img-dup')),
        node('1:4', 'Solo', 'RECTANGLE', imageFill('img-solo')),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['assets.imageCount']).toBe(3);
    expect(result.metrics['assets.duplicateImageRefs']).toBe(1);
    const dup = result.findings.find((f) => f.message.includes('img-dup'))!;
    expect(dup.severity).toBe('info');
    expect(dup.message).toContain('2 places');
    expect((dup.data as { locations: string[] }).locations).toEqual(['1:2', '1:3']);
  });

  it('flags icon-named vectors without export settings', async () => {
    const file = fileOf([
      node('1:1', 'Screen', 'FRAME', {}, [
        node('1:2', 'icon/close', 'VECTOR', {}),
        node('1:3', 'icon/check', 'VECTOR', { exportSettings: [{ format: 'SVG' }] }),
      ]),
      node('2:0', 'Icons', 'FRAME', {}, [node('2:1', 'arrow-up', 'VECTOR', {})]),
    ]);
    const result = await run(file);
    expect(result.metrics['assets.missingExportConfig']).toBe(2);
    const flagged = result.findings.filter((f) => f.severity === 'warn').map((f) => f.nodeId);
    expect(flagged).toEqual(['1:2', '2:1']);
  });
});
