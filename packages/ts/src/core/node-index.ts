import { screenFromChain } from './screens.js';
import type { FigmaFile, FigmaNode } from './types.js';

/**
 * Precomputed lookups over the file tree: id → node, id → parent, id → human
 * readable path. Built once at load time; analyzers query it instead of
 * re-walking the tree for ancestry questions.
 */
export interface NodeIndex {
  /** Non-fatal problems found while indexing (e.g. duplicate node ids). */
  readonly warnings: string[];
  byId(id: string): FigmaNode | undefined;
  parentOf(id: string): FigmaNode | undefined;
  parentIdOf(id: string): string | undefined;
  /** ` > `-joined ancestor names from the page down to the node. `''` for unknown ids and the document. */
  pathOf(id: string): string;
  /** Lazy DFS over the node's descendants (the node itself is not yielded). */
  descendantsOf(id: string): IterableIterator<FigmaNode>;
  /**
   * The node's screen: its nearest top-level ancestor (or the node itself) under
   * a CANVAS, descending through SECTION containers. `undefined` for a SECTION
   * itself and for anything outside a page. See `./screens.ts`.
   */
  topLevelFrameOf(id: string): FigmaNode | undefined;
  /** All indexed nodes in DFS order (document first). */
  all(): IterableIterator<FigmaNode>;
  size(): number;
}

export function buildNodeIndex(file: FigmaFile): NodeIndex {
  const byId = new Map<string, FigmaNode>();
  const parent = new Map<string, string>();
  const path = new Map<string, string>();
  const order: FigmaNode[] = [];
  const warnings: string[] = [];

  // Single iterative DFS building all three maps.
  const stack: Array<{ node: FigmaNode; parentId?: string; parentPath: string; isDocument: boolean }> = [
    { node: file.document, parentPath: '', isDocument: true },
  ];
  while (stack.length > 0) {
    const { node, parentId, parentPath, isDocument } = stack.pop()!;
    if (byId.has(node.id)) {
      warnings.push(`duplicate node id '${node.id}' (name: '${node.name}') — kept first occurrence`);
      continue;
    }
    byId.set(node.id, node);
    order.push(node);
    if (parentId !== undefined) parent.set(node.id, parentId);

    // The document is excluded from paths; pages (its children) start fresh.
    const nodePath = isDocument ? '' : parentPath === '' ? node.name : `${parentPath} > ${node.name}`;
    path.set(node.id, nodePath);

    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i], parentId: node.id, parentPath: nodePath, isDocument: false });
    }
  }

  function* descendants(id: string): IterableIterator<FigmaNode> {
    const root = byId.get(id);
    if (!root) return;
    const s: FigmaNode[] = [...(root.children ?? [])].reverse();
    while (s.length > 0) {
      const node = s.pop()!;
      yield node;
      const children = node.children ?? [];
      for (let i = children.length - 1; i >= 0; i--) s.push(children[i]);
    }
  }

  return {
    warnings,
    byId: (id) => byId.get(id),
    parentIdOf: (id) => parent.get(id),
    parentOf: (id) => {
      const pid = parent.get(id);
      return pid === undefined ? undefined : byId.get(pid);
    },
    pathOf: (id) => path.get(id) ?? '',
    descendantsOf: descendants,
    topLevelFrameOf: (id) => {
      // Collect the ancestor chain up to the direct child of the CANVAS, then
      // let the shared screen definition skip any transparent containers
      // (SECTION) wrapping the screen.
      const chain: FigmaNode[] = [];
      let current = byId.get(id);
      while (current) {
        if (current.type === 'DOCUMENT' || current.type === 'CANVAS') return undefined;
        const pid = parent.get(current.id);
        const parentNode = pid === undefined ? undefined : byId.get(pid);
        if (!parentNode) return undefined;
        chain.push(current);
        if (parentNode.type === 'CANVAS') return screenFromChain(chain.reverse());
        current = parentNode;
      }
      return undefined;
    },
    all: () => order[Symbol.iterator](),
    size: () => byId.size,
  };
}
