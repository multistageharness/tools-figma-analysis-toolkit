/**
 * Corpus tier — F-0003 regression: prototype navigation on SECTION-organized files.
 *
 * `flows` used to define a screen as a *direct FRAME child of a CANVAS*, while `NodeIndex`
 * resolved a node's screen to its nearest ancestor under the canvas *of any type*. On a page whose
 * screens are wrapped in a Figma SECTION the two disagreed: every source and every destination
 * lifted to the same SECTION, so `from === to` and **every edge was dropped**. The analyzer
 * reported an empty graph — indistinguishable from a file with no prototype at all.
 *
 * This assertion has to live in the corpus tier. An edge needs two *distinct* screens, and the
 * distilled fixtures retain only one screen each — so no fixture can produce an edge no matter how
 * the analyzer behaves. Only the full files carry enough of the tree to prove navigation survives.
 */
import { describe, expect, it } from 'vitest';
import { runAnalyzers } from '../testing/fixtures.js';
import { hasCorpus, listCorpus, loadCorpusFile } from '../testing/corpus.js';
import { nodeTypeOf, type FigmaFile, type FigmaNode } from '../core/types.js';
import type { FlowGraph } from '../analyzers/flows.js';

const keys = hasCorpus() ? listCorpus() : [];
const describeCorpus = keys.length > 0 ? describe : describe.skip;

/** A page organizes with sections when a canvas has SECTION children and no FRAME children. */
function isSectionOrganized(file: FigmaFile): boolean {
  return file.document.children
    .filter((canvas) => canvas.type === 'CANVAS')
    .some((canvas) => {
      const children = canvas.children ?? [];
      return (
        children.some((child) => nodeTypeOf(child) === 'SECTION') &&
        !children.some((child) => child.type === 'FRAME')
      );
    });
}

/**
 * The screen-to-screen navigations the file really contains, derived here by hand — independently
 * of `core/screens.ts` and `NodeIndex`, which are the code under test.
 *
 * Two filters matter, and both are load-bearing:
 *   - A destination id that resolves to **no node in the tree** is a dangling prototype reference.
 *     Real files carry them (a designer deletes a frame; the interaction pointing at it survives),
 *     and one corpus file's destinations are *entirely* dangling. Such a link cannot become an edge.
 *   - A navigation whose source and destination sit on the **same** screen is not a screen-level
 *     edge, and `flows` drops it.
 *
 * What is left is the number a correct `flows` must turn into a non-empty graph.
 */
function crossScreenNavigations(file: FigmaFile): number {
  const parent = new Map<string, FigmaNode>();
  const byId = new Map<string, FigmaNode>();
  const canvasChildren = new Set<string>();

  const link = (node: FigmaNode, isCanvas: boolean): void => {
    byId.set(node.id, node);
    for (const child of node.children ?? []) {
      parent.set(child.id, node);
      if (isCanvas) canvasChildren.add(child.id);
      link(child, child.type === 'CANVAS');
    }
  };
  link(file.document, false);

  /** The node's screen: walk up to the page, then skip any SECTION wrappers. */
  const screenOf = (id: string): string | undefined => {
    const chain: FigmaNode[] = [];
    let current = byId.get(id);
    while (current && !canvasChildren.has(current.id)) {
      if (current.type === 'CANVAS' || current.type === 'DOCUMENT') return undefined;
      chain.push(current);
      current = parent.get(current.id);
    }
    if (!current) return undefined;
    chain.push(current);
    const screen = chain.reverse().find((node) => nodeTypeOf(node) !== 'SECTION');
    return screen?.type === 'FRAME' ? screen.id : undefined;
  };

  let count = 0;
  const visit = (node: FigmaNode): void => {
    const destinations: string[] = [];
    if (node.transitionNodeID) destinations.push(node.transitionNodeID);
    for (const interaction of node.interactions ?? []) {
      for (const action of interaction.actions ?? []) {
        if (action.destinationId) destinations.push(action.destinationId);
      }
    }
    for (const destination of destinations) {
      if (!byId.has(destination)) continue; // dangling — points at nothing in this file
      // `screenOf` returns a screen unchanged, so this covers both a link straight to a screen and
      // a link to something nested inside one.
      const from = screenOf(node.id);
      const to = screenOf(destination);
      if (from && to && from !== to) count += 1;
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(file.document);
  return count;
}

describeCorpus('flows over SECTION-organized corpus files (F-0003)', () => {
  it('the corpus still covers the path F-0003 broke', () => {
    const sectioned = keys.filter((key) => isSectionOrganized(loadCorpusFile(key)));
    expect(
      sectioned.length,
      'no corpus file organizes its pages with SECTIONs — the F-0003 regression is no longer covered',
    ).toBeGreaterThan(0);
  });

  it.each(keys)('%s — screen-to-screen navigation survives', async (key) => {
    const file = loadCorpusFile(key);
    const expected = crossScreenNavigations(file);
    const results = await runAnalyzers(file, ['flows', 'pages']);
    const flows = results.get('flows')!;
    const graph = flows.payload as FlowGraph;

    // The invariant that failed: two analyzers must not disagree about what a screen is.
    expect(flows.metrics['flows.screenCount']).toBe(results.get('pages')!.metrics['pages.screenCount']);

    // Every endpoint is a screen the graph declares — the multi-section case used to emit edges at
    // SECTION granularity, against a node list that only ever held frames.
    const declared = new Set(graph.nodes.map((node) => node.screenId));
    for (const edge of graph.edges) {
      expect(declared.has(edge.fromScreenId)).toBe(true);
      expect(declared.has(edge.toScreenId)).toBe(true);
    }

    // The load-bearing one, and a biconditional: the graph is non-empty exactly when the file
    // really does navigate between two screens. Under F-0003 the section-organized files had
    // screen-to-screen navigation and still reported an empty graph — this is the assertion that
    // catches it (and its converse catches a fix that invents edges).
    expect(
      flows.metrics['flows.edgeCount'] > 0,
      `${key}: the file has ${expected} screen-to-screen navigation(s) across ` +
        `${flows.metrics['flows.screenCount']} screen(s), but flows reported ` +
        `${flows.metrics['flows.edgeCount']} edge(s)`,
    ).toBe(expected > 0);
  });
});
