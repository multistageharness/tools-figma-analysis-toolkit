import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadFigmaFile } from './loader.js';
import { instancesOf, select, selectByType } from './select.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));
const file = loadFigmaFile(FIXTURE);

describe('select', () => {
  it('collects nodes matching a predicate', () => {
    const frames = select(file.document, (n) => n.type === 'FRAME');
    expect(frames.map((n) => n.id)).toEqual(['1:1', '1:9', '3:1', '3:5']);
  });

  it('forwards includeHidden to walk', () => {
    const all = select(file.document, (n) => n.type === 'TEXT');
    const visibleOnly = select(file.document, (n) => n.type === 'TEXT', { includeHidden: false });
    expect(all).toHaveLength(9);
    expect(visibleOnly).toHaveLength(8);
    expect(visibleOnly.map((n) => n.id)).not.toContain('1:12');
  });
});

describe('selectByType', () => {
  it("finds exactly the fixture's text nodes with the correct static type", () => {
    const texts = selectByType(file.document, 'TEXT');
    expect(texts.map((n) => n.id)).toEqual(['1:2', '1:5', '1:7', '1:10', '1:12', '2:3', '2:5', '3:2', '3:4']);
    // Static type is TextNode: `.characters` is directly accessible.
    expect(texts[0].characters).toBe('Welcome home');
  });

  it('narrows INSTANCE nodes', () => {
    const instances = selectByType(file.document, 'INSTANCE');
    expect(instances.map((n) => n.componentId)).toEqual(['2:2', '2:2']);
  });
});

describe('instancesOf', () => {
  it('matches instances by componentId', () => {
    const instances = instancesOf(file.document, '2:2');
    expect(instances.map((n) => n.id)).toEqual(['1:4', '3:3']);
    expect(instancesOf(file.document, 'nope')).toEqual([]);
  });
});
