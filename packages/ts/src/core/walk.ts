import type { FigmaNode } from './types.js';

export type VisitResult = 'skip' | void;

export interface Visitor {
  /** Return `'skip'` to prune the node's subtree (the node itself still gets `leave`). */
  enter(node: FigmaNode, parent: FigmaNode | undefined, depth: number): VisitResult;
  leave?(node: FigmaNode): void;
}

export interface WalkOptions {
  /** When false, nodes with `visible === false` (and their subtrees) are pruned entirely. */
  includeHidden?: boolean;
}

interface StackFrame {
  node: FigmaNode;
  parent: FigmaNode | undefined;
  depth: number;
  phase: 'enter' | 'leave';
}

/**
 * The canonical tree traversal: iterative DFS (explicit stack — Figma trees
 * can be deep enough to risk recursion limits) with properly nested
 * enter/leave events. Each node is visited exactly once.
 */
export function walk(root: FigmaNode, visitor: Visitor, opts: WalkOptions = {}): void {
  const includeHidden = opts.includeHidden ?? true;
  const stack: StackFrame[] = [{ node: root, parent: undefined, depth: 0, phase: 'enter' }];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    if (frame.phase === 'leave') {
      visitor.leave?.(frame.node);
      continue;
    }

    if (!includeHidden && frame.node.visible === false) continue;

    const result = visitor.enter(frame.node, frame.parent, frame.depth);
    stack.push({ ...frame, phase: 'leave' });

    if (result !== 'skip') {
      const children = frame.node.children ?? [];
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ node: children[i], parent: frame.node, depth: frame.depth + 1, phase: 'enter' });
      }
    }
  }
}
