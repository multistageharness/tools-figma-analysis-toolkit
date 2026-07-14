import { describe, expect, it } from 'vitest';
import type { FigmaNode } from './types.js';
import { walk } from './walk.js';

function node(id: string, children?: FigmaNode[], extra: Record<string, unknown> = {}): FigmaNode {
  return { id, name: id, type: 'FRAME', children, ...extra } as unknown as FigmaNode;
}

// root -> (a -> (a1, a2), b -> (b1), c)
const tree = node('root', [
  node('a', [node('a1'), node('a2')]),
  node('b', [node('b1')], { visible: false }),
  node('c'),
]);

describe('walk', () => {
  it('visits every node exactly once in DFS preorder', () => {
    const visited: string[] = [];
    walk(tree, {
      enter(n, parent, depth) {
        visited.push(`${n.id}@${depth}:${parent?.id ?? '-'}`);
      },
    });
    expect(visited).toEqual(['root@0:-', 'a@1:root', 'a1@2:a', 'a2@2:a', 'b@1:root', 'b1@2:b', 'c@1:root']);
  });

  it("prunes the subtree when enter returns 'skip'", () => {
    const visited: string[] = [];
    walk(tree, {
      enter(n) {
        visited.push(n.id);
        if (n.id === 'a') return 'skip';
      },
    });
    expect(visited).toEqual(['root', 'a', 'b', 'b1', 'c']);
  });

  it('prunes hidden subtrees when includeHidden is false', () => {
    const visited: string[] = [];
    walk(
      tree,
      {
        enter(n) {
          visited.push(n.id);
        },
      },
      { includeHidden: false },
    );
    expect(visited).toEqual(['root', 'a', 'a1', 'a2', 'c']);
  });

  it('nests enter/leave properly', () => {
    const stack: string[] = [];
    const events: string[] = [];
    walk(tree, {
      enter(n) {
        stack.push(n.id);
        events.push(`enter:${n.id}`);
      },
      leave(n) {
        const top = stack.pop();
        expect(top).toBe(n.id);
        events.push(`leave:${n.id}`);
      },
    });
    expect(stack).toEqual([]);
    expect(events[0]).toBe('enter:root');
    expect(events[events.length - 1]).toBe('leave:root');
    expect(events.filter((e) => e.startsWith('enter:'))).toHaveLength(7);
    expect(events.filter((e) => e.startsWith('leave:'))).toHaveLength(7);
  });

  it('fires leave for a skipped node itself', () => {
    const events: string[] = [];
    walk(tree, {
      enter(n) {
        events.push(`enter:${n.id}`);
        if (n.id === 'a') return 'skip';
      },
      leave(n) {
        events.push(`leave:${n.id}`);
      },
    });
    expect(events).toContain('leave:a');
    expect(events).not.toContain('enter:a1');
  });
});
