import { describe, expect, it } from 'vitest';
import type { AnalyzerContext, AnalyzerResult, VariablesSidecar } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import type { ChannelValue } from '../token-adoption/scan.js';
import { electCanonical, styleDriftAnalyzer } from './index.js';
import type { Cluster } from './cluster.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

const emptyFile: FigmaFile = {
  name: 'T',
  document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, [])]) as DocumentNode,
  components: {},
  componentSets: {},
  styles: {},
};

function cv(channel: ChannelValue['channel'], value: string | number, nodeId = 'n'): ChannelValue {
  return { nodeId, nodePath: 'p', channel, value, bound: false };
}

async function run(values: ChannelValue[], variables?: VariablesSidecar): Promise<AnalyzerResult> {
  const priorResults = new Map<string, AnalyzerResult>();
  priorResults.set('token-adoption', {
    analyzerId: 'token-adoption',
    summary: '',
    metrics: {},
    findings: [],
    payload: values,
  });
  const ctx: AnalyzerContext = { file: emptyFile, index: buildNodeIndex(emptyFile), variables, options: {}, priorResults };
  return styleDriftAnalyzer.run(ctx);
}

describe('electCanonical', () => {
  it('elects the majority member', () => {
    const cluster: Cluster = {
      kind: 'color',
      members: [
        { value: '#888888', count: 7 },
        { value: '#8A8A8A', count: 2 },
      ],
      totalCount: 9,
    };
    expect(electCanonical(cluster, []).value).toBe('#888888');
  });

  it('breaks ties toward the nearest existing token, else the smallest value', () => {
    const tied: Cluster = {
      kind: 'fontSize',
      members: [
        { value: 17, count: 3 },
        { value: 16, count: 3 },
      ],
      totalCount: 6,
    };
    expect(electCanonical(tied, [{ name: 'font/md', value: 16 }]).value).toBe(16);
    expect(electCanonical(tied, []).value).toBe(16);
  });
});

describe('styleDriftAnalyzer', () => {
  it('elects the majority member canonical and counts consolidatable values', async () => {
    const result = await run([
      cv('fill', '#888888', 'a'),
      cv('fill', '#888888', 'b'),
      cv('fill', '#888888', 'c'),
      cv('stroke', '#8A8A8A', 'd'),
      cv('text', 15, 'e'),
      cv('text', 16, 'f'),
      cv('text', 16, 'g'),
    ]);
    expect(result.metrics['styleDrift.clusterCount']).toBe(2);
    // Non-canonical usages: #8A8A8A ×1 + 15 ×1
    expect(result.metrics['styleDrift.consolidatableValues']).toBe(2);
    const colorFinding = result.findings.find((f) => f.message.includes('#888888'))!;
    expect(colorFinding.severity).toBe('warn');
    expect(colorFinding.message).toContain("consolidate into '#888888'");
  });

  it('recommends a near token by name when one lies within threshold', async () => {
    const variables: VariablesSidecar = {
      collections: [
        {
          id: 'c1',
          name: 'Colors',
          variables: [
            { id: 'v1', name: 'gray/500', resolvedType: 'COLOR', valuesByMode: { m: '#898989' } },
          ],
        },
      ],
    };
    const result = await run([cv('fill', '#888888', 'a'), cv('fill', '#8A8A8A', 'b'), cv('fill', '#888888', 'c')], variables);
    const finding = result.findings[0];
    expect(finding.message).toContain("token 'gray/500'");
  });
});
