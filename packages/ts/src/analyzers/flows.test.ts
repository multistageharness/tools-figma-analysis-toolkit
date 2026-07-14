import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../core/analyzer.js';
import { loadFigmaFile } from '../core/loader.js';
import { buildNodeIndex } from '../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { flowsAnalyzer, type FlowGraph } from './flows.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function ctxOf(file: FigmaFile): AnalyzerContext {
  return { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
}

/** A → B → C plus orphan D; the link source is a button inside each frame. */
function chainFile(flowStartingPoints?: Array<{ nodeId: string }>): FigmaFile {
  return {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [
      node('1:0', 'Page', 'CANVAS', { flowStartingPoints }, [
        node('A', 'Screen A', 'FRAME', {}, [node('A.btn', 'Go B', 'RECTANGLE', { transitionNodeID: 'B' })]),
        node('B', 'Screen B', 'FRAME', {}, [
          node('B.btn', 'Go C', 'RECTANGLE', {
            interactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: 'C' }] }],
          }),
        ]),
        node('C', 'Screen C', 'FRAME', {}, [node('C.txt', 'End', 'TEXT', { characters: 'end' })]),
        node('D', 'Screen D', 'FRAME', {}),
      ]),
    ]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
}

describe('flowsAnalyzer', () => {
  it('reports orphan D unreachable and C as a dead end on an A→B→C chain', async () => {
    const result = await flowsAnalyzer.run(ctxOf(chainFile()));
    const graph = result.payload as FlowGraph;
    expect(result.metrics['flows.screenCount']).toBe(4);
    expect(result.metrics['flows.edgeCount']).toBe(2);
    // No flowStartingPoints: entries fall back to in-degree-0 screens with out-edges.
    expect(graph.entries).toEqual(['A']);
    expect(result.metrics['flows.unreachable']).toBe(1);
    expect(result.metrics['flows.deadEnds']).toBe(1);
    const unreachable = result.findings.find((f) => f.message.includes('not reachable'))!;
    expect(unreachable.nodeId).toBe('D');
    const deadEnd = result.findings.find((f) => f.message.includes('dead end'))!;
    expect(deadEnd.nodeId).toBe('C');
  });

  it('respects an explicit flowStartingPoints override', async () => {
    const result = await flowsAnalyzer.run(ctxOf(chainFile([{ nodeId: 'B' }])));
    const graph = result.payload as FlowGraph;
    expect(graph.entries).toEqual(['B']);
    // A is no longer an entry, so it becomes unreachable alongside D.
    const unreachableIds = result.findings.filter((f) => f.message.includes('not reachable')).map((f) => f.nodeId);
    expect(unreachableIds).toEqual(expect.arrayContaining(['A', 'D']));
    expect(result.metrics['flows.unreachable']).toBe(2);
  });

  it('lifts edges to the screen level on the fixture', async () => {
    const file = loadFigmaFile(FIXTURE);
    const result = await flowsAnalyzer.run(ctxOf(file));
    const graph = result.payload as FlowGraph;
    expect(result.metrics['flows.edgeCount']).toBe(1);
    expect(graph.edges[0]).toMatchObject({ fromScreenId: '1:1', toScreenId: '3:1', sourceNodeId: '1:4' });
    expect(graph.entries).toEqual(['1:1']);
    expect(result.metrics['flows.unreachable']).toBe(0);
    // Details has an in-edge and no out-edges → dead end.
    expect(result.metrics['flows.deadEnds']).toBe(1);
  });
});
