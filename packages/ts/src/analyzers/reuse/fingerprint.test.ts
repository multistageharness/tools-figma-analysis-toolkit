import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadFigmaFile } from '../../core/loader.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { extractProperties } from '../properties/extract.js';
import { findLookalikes, fingerprint } from './fingerprint.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/sample-file.json', import.meta.url));

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function lookalikesOf(file: FigmaFile) {
  const index = buildNodeIndex(file);
  const records = extractProperties({ file, index, options: {}, priorResults: new Map() });
  return findLookalikes(file, index, records);
}

describe('fingerprint', () => {
  it('hashes structure, not names, and normalizes container types', () => {
    const component = node('c', 'Button', 'COMPONENT', {}, [node('t', 'Label', 'TEXT')]);
    const copy = node('f', 'Totally different name', 'FRAME', {}, [node('t2', 'Other', 'TEXT')]);
    expect(fingerprint(component)).toBe(fingerprint(copy));
    const different = node('g', 'Card', 'FRAME', {}, [node('t3', 'A', 'TEXT'), node('v1', 'B', 'VECTOR')]);
    expect(fingerprint(component)).not.toBe(fingerprint(different));
  });

  it('sorts child types so order does not matter', () => {
    const a = node('a', 'A', 'FRAME', {}, [node('1', '1', 'TEXT'), node('2', '2', 'VECTOR')]);
    const b = node('b', 'B', 'FRAME', {}, [node('3', '3', 'VECTOR'), node('4', '4', 'TEXT')]);
    expect(fingerprint(a)).toBe(fingerprint(b));
  });
});

describe('findLookalikes', () => {
  it("matches the fixture's hand-rebuilt button and lists drifted channels", () => {
    const matches = lookalikesOf(loadFigmaFile(FIXTURE));
    expect(matches).toHaveLength(1);
    const match = matches[0];
    expect(match.candidateId).toBe('1:9');
    expect(match.componentName).toBe('State=Default');
    expect(match.driftedChannels).toContain('fill');
  });

  it('does not match structurally different frames and never flags instances', () => {
    const file: FigmaFile = {
      name: 'T',
      document: node('0:0', 'Doc', 'DOCUMENT', {}, [
        node('1:0', 'Page', 'CANVAS', {}, [
          node('2:2', 'Button', 'COMPONENT', {}, [node('2:3', 'Label', 'TEXT', { characters: 'x' })]),
          node('1:1', 'Card', 'FRAME', {}, [
            node('1:2', 'T', 'TEXT', { characters: 'a' }),
            node('1:3', 'V', 'VECTOR'),
            node('1:4', 'R', 'RECTANGLE'),
          ]),
          node('1:5', 'Real instance', 'INSTANCE', { componentId: '2:2' }, [
            node('1:6', 'Label', 'TEXT', { characters: 'x' }),
          ]),
        ]),
      ]) as DocumentNode,
      components: {},
      componentSets: {},
      styles: {},
    };
    const matches = lookalikesOf(file);
    expect(matches).toEqual([]);
  });
});
