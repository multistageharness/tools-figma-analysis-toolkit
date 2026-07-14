import { describe, expect, it } from 'vitest';
import type { AnalyzerContext, VariablesSidecar } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import { AnalyzerRegistry } from '../../core/registry.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { propertiesAnalyzer } from '../properties/index.js';
import { tokenAdoptionAnalyzer } from './index.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

const solid = (r: number, g: number, b: number) => ({ type: 'SOLID', color: { r, g, b, a: 1 } });

/** 3 bound values (fill+radius+spacing on 1:2) and 3 raw values (on 1:3). */
const file: FigmaFile = {
  name: 'T',
  document: node('0:0', 'Doc', 'DOCUMENT', {}, [
    node('1:0', 'Page', 'CANVAS', {}, [
      node('1:1', 'Screen', 'FRAME', {}, [
        node('1:2', 'Bound', 'RECTANGLE', {
          fills: [solid(1, 0, 0)],
          cornerRadius: 8,
          itemSpacing: 16,
          styles: { fill: 'S:red' },
          boundVariables: {
            cornerRadius: { type: 'VARIABLE_ALIAS', id: 'V:radius' },
            itemSpacing: { type: 'VARIABLE_ALIAS', id: 'V:space' },
          },
        }),
        node('1:3', 'Raw', 'RECTANGLE', {
          fills: [solid(0, 1, 0)],
          cornerRadius: 4,
          itemSpacing: 12,
        }),
      ]),
    ]),
  ]) as DocumentNode,
  components: {},
  componentSets: {},
  styles: {},
};

async function run(variables?: VariablesSidecar) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), variables, options: {}, priorResults: new Map() };
  const registry = new AnalyzerRegistry();
  registry.register(propertiesAnalyzer);
  registry.register(tokenAdoptionAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'token-adoption')!;
}

describe('tokenAdoptionAnalyzer', () => {
  it('scores 0.5 overall on a 3-bound/3-raw fixture', async () => {
    const result = await run();
    expect(result.metrics['tokenAdoption.overall']).toBe(0.5);
    expect(result.metrics['tokenAdoption.fill']).toBe(0.5);
    expect(result.metrics['tokenAdoption.radius']).toBe(0.5);
    expect(result.metrics['tokenAdoption.spacing']).toBe(0.5);
    // Channels with zero values are omitted.
    expect(result.metrics['tokenAdoption.text']).toBeUndefined();
    expect(result.findings.filter((f) => f.severity === 'warn')).toHaveLength(3);
  });

  it('downgrades to info with a bind-to suggestion when a sidecar variable matches', async () => {
    const variables: VariablesSidecar = {
      collections: [
        {
          id: 'c1',
          name: 'Primitives',
          variables: [
            { id: 'v1', name: 'color/green', resolvedType: 'COLOR', valuesByMode: { m1: { r: 0, g: 1, b: 0, a: 1 } } },
            { id: 'v2', name: 'radius/sm', resolvedType: 'FLOAT', valuesByMode: { m1: 4 } },
          ],
        },
      ],
    };
    const result = await run(variables);
    const suggestion = result.findings.find((f) => f.nodeId === '1:3' && f.severity === 'info' && f.message.includes('fill'))!;
    expect(suggestion.message).toContain("bind to 'color/green'");
    const radiusSuggestion = result.findings.find(
      (f) => f.nodeId === '1:3' && f.severity === 'info' && f.message.includes('radius'),
    )!;
    expect(radiusSuggestion.message).toContain("bind to 'radius/sm'");
    // Spacing 12 has no matching variable → stays warn.
    expect(result.findings.some((f) => f.nodeId === '1:3' && f.severity === 'warn' && f.message.includes('spacing'))).toBe(true);
  });
});
