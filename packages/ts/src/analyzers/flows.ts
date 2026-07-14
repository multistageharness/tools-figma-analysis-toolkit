import type { Analyzer, AnalyzerResult, Finding } from '../core/analyzer.js';
import { screensOf } from '../core/screens.js';
import type { CanvasNode } from '../core/types.js';
import { walk } from '../core/walk.js';

export interface FlowEdge {
  fromScreenId: string;
  toScreenId: string;
  sourceNodeId: string;
}

export interface FlowScreen {
  screenId: string;
  name: string;
  pageId: string;
}

export interface FlowGraph {
  nodes: FlowScreen[];
  edges: FlowEdge[];
  /** Screen ids that act as flow entry points. */
  entries: string[];
}

/**
 * Navigation structure from static prototype data: screen-level edges from
 * `transitionNodeID` / interaction destinations, reachability from entry
 * points, dead-end detection. Payload: `FlowGraph`.
 */
export const flowsAnalyzer: Analyzer = {
  id: 'flows',
  title: 'Prototype Flow Graph',
  category: 'inventory',
  run(ctx): AnalyzerResult {
    const { index, file } = ctx;

    const screens: FlowScreen[] = [];
    const screenIds = new Set<string>();
    for (const canvas of file.document.children) {
      if (canvas.type !== 'CANVAS') continue;
      for (const screen of screensOf(canvas)) {
        screens.push({ screenId: screen.id, name: screen.name, pageId: canvas.id });
        screenIds.add(screen.id);
      }
    }

    // An endpoint is only usable if it lifts to a screen this graph actually
    // knows about — otherwise the edge would reference an id absent from
    // `graph.nodes`.
    const liftToScreen = (nodeId: string): string | undefined => {
      const screenId = index.topLevelFrameOf(nodeId)?.id;
      return screenId !== undefined && screenIds.has(screenId) ? screenId : undefined;
    };

    const edges: FlowEdge[] = [];
    const edgeKeys = new Set<string>();
    const addEdge = (sourceNodeId: string, destinationId: string | null | undefined): void => {
      if (!destinationId) return;
      const from = liftToScreen(sourceNodeId);
      const to = screenIds.has(destinationId) ? destinationId : liftToScreen(destinationId);
      if (!from || !to || from === to) return;
      const key = `${from}->${to}:${sourceNodeId}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push({ fromScreenId: from, toScreenId: to, sourceNodeId });
    };

    walk(file.document, {
      enter(node) {
        if (node.transitionNodeID) addEdge(node.id, node.transitionNodeID);
        for (const interaction of node.interactions ?? []) {
          for (const action of interaction.actions ?? []) {
            if (action.destinationId) addEdge(node.id, action.destinationId);
          }
        }
      },
    });

    const outDegree = new Map<string, number>();
    const inDegree = new Map<string, number>();
    for (const edge of edges) {
      outDegree.set(edge.fromScreenId, (outDegree.get(edge.fromScreenId) ?? 0) + 1);
      inDegree.set(edge.toScreenId, (inDegree.get(edge.toScreenId) ?? 0) + 1);
    }

    // Entries: explicit flowStartingPoints; when absent, in-degree-0 screens with out-edges.
    const entries: string[] = [];
    for (const canvas of file.document.children) {
      if (canvas.type !== 'CANVAS') continue;
      for (const start of (canvas as CanvasNode).flowStartingPoints ?? []) {
        const screen = screenIds.has(start.nodeId) ? start.nodeId : liftToScreen(start.nodeId);
        if (screen && !entries.includes(screen)) entries.push(screen);
      }
    }
    if (entries.length === 0) {
      for (const screen of screens) {
        if ((inDegree.get(screen.screenId) ?? 0) === 0 && (outDegree.get(screen.screenId) ?? 0) > 0) {
          entries.push(screen.screenId);
        }
      }
    }

    // BFS reachability from entries.
    const adjacency = new Map<string, string[]>();
    for (const edge of edges) {
      const list = adjacency.get(edge.fromScreenId) ?? [];
      list.push(edge.toScreenId);
      adjacency.set(edge.fromScreenId, list);
    }
    const reachable = new Set<string>(entries);
    const queue = [...entries];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const next of adjacency.get(current) ?? []) {
        if (!reachable.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
    }

    const findings: Finding[] = [];
    let unreachable = 0;
    let deadEnds = 0;
    for (const screen of screens) {
      if (!reachable.has(screen.screenId)) {
        unreachable += 1;
        findings.push({
          severity: 'warn',
          nodeId: screen.screenId,
          nodePath: index.pathOf(screen.screenId),
          message: `screen '${screen.name}' is not reachable from any flow entry point`,
        });
      }
      if ((inDegree.get(screen.screenId) ?? 0) > 0 && (outDegree.get(screen.screenId) ?? 0) === 0) {
        deadEnds += 1;
        findings.push({
          severity: 'warn',
          nodeId: screen.screenId,
          nodePath: index.pathOf(screen.screenId),
          message: `screen '${screen.name}' has incoming navigation but no outgoing links (dead end)`,
        });
      }
    }

    return {
      analyzerId: this.id,
      summary: `${screens.length} screen(s), ${edges.length} navigation edge(s), ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`,
      metrics: {
        'flows.screenCount': screens.length,
        'flows.edgeCount': edges.length,
        'flows.unreachable': unreachable,
        'flows.deadEnds': deadEnds,
      },
      findings,
      payload: { nodes: screens, edges, entries } satisfies FlowGraph,
    };
  },
};
