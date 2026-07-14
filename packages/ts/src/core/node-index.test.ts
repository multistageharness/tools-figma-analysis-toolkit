import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from './node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from './types.js';

function node(id: string, name: string, type: string, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children } as unknown as FigmaNode;
}

function fileOf(document: FigmaNode): FigmaFile {
  return {
    name: 'Test',
    document: document as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
}

const threeDeep = fileOf(
  node('0:0', 'Document', 'DOCUMENT', [
    node('1:0', 'Page 1', 'CANVAS', [
      node('1:1', 'Card', 'FRAME', [node('1:2', 'Title', 'TEXT'), node('1:3', 'Body', 'TEXT')]),
      node('1:4', 'Loose vector', 'VECTOR'),
    ]),
  ]),
);

describe('buildNodeIndex', () => {
  it('resolves nodes and parents by id', () => {
    const index = buildNodeIndex(threeDeep);
    expect(index.size()).toBe(6);
    expect(index.byId('1:2')?.name).toBe('Title');
    expect(index.parentOf('1:2')?.id).toBe('1:1');
    expect(index.parentIdOf('1:1')).toBe('1:0');
    expect(index.parentOf('0:0')).toBeUndefined();
  });

  it('pathOf returns " > "-joined ancestor names from the page down', () => {
    const index = buildNodeIndex(threeDeep);
    expect(index.pathOf('1:2')).toBe('Page 1 > Card > Title');
    expect(index.pathOf('1:1')).toBe('Page 1 > Card');
    expect(index.pathOf('1:0')).toBe('Page 1');
    expect(index.pathOf('0:0')).toBe('');
    expect(index.pathOf('no-such-id')).toBe('');
  });

  it('topLevelFrameOf resolves the screen (nearest ancestor under a CANVAS)', () => {
    const index = buildNodeIndex(threeDeep);
    expect(index.topLevelFrameOf('1:2')?.id).toBe('1:1');
    expect(index.topLevelFrameOf('1:1')?.id).toBe('1:1');
    expect(index.topLevelFrameOf('1:4')?.id).toBe('1:4');
    expect(index.topLevelFrameOf('1:0')).toBeUndefined();
    expect(index.topLevelFrameOf('0:0')).toBeUndefined();
  });

  it('descendantsOf lazily yields the subtree without the node itself', () => {
    const index = buildNodeIndex(threeDeep);
    const ids = [...index.descendantsOf('1:0')].map((n) => n.id);
    expect(ids).toEqual(['1:1', '1:2', '1:3', '1:4']);
    expect([...index.descendantsOf('1:2')]).toEqual([]);
  });

  it('records a warning on duplicate ids without throwing, keeping the first', () => {
    const dupFile = fileOf(
      node('0:0', 'Document', 'DOCUMENT', [
        node('1:0', 'Page 1', 'CANVAS', [node('dup', 'First', 'FRAME'), node('dup', 'Second', 'FRAME')]),
      ]),
    );
    const index = buildNodeIndex(dupFile);
    expect(index.warnings).toHaveLength(1);
    expect(index.warnings[0]).toContain("duplicate node id 'dup'");
    expect(index.byId('dup')?.name).toBe('First');
  });
});
