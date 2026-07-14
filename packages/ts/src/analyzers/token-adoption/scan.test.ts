import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { extractProperties } from '../properties/extract.js';
import { scanBindings } from './scan.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

const solid = (hex: [number, number, number]) => ({
  type: 'SOLID',
  color: { r: hex[0], g: hex[1], b: hex[2], a: 1 },
});

const file: FigmaFile = {
  name: 'T',
  document: node('0:0', 'Doc', 'DOCUMENT', {}, [
    node('1:0', 'Page', 'CANVAS', {}, [
      node('1:1', 'Screen', 'FRAME', {}, [
        node('1:2', 'BoundFillRawStroke', 'RECTANGLE', {
          fills: [solid([1, 0, 0])],
          strokes: [solid([0, 0, 0])],
          styles: { fill: 'S:red' },
        }),
        node('1:3', 'Inst', 'INSTANCE', { componentId: '9:9' }, [
          node('1:4', 'InnerText', 'TEXT', { characters: 'x', style: { fontSize: 12 }, fills: [solid([0, 0, 1])] }),
        ]),
      ]),
    ]),
  ]) as DocumentNode,
  components: {},
  componentSets: {},
  styles: {},
};

function scan(includeInstances?: boolean) {
  const index = buildNodeIndex(file);
  const records = extractProperties({ file, index, options: {}, priorResults: new Map() });
  return scanBindings(records, index, { includeInstances });
}

describe('scanBindings', () => {
  it('classifies bound fill and raw stroke per channel on one node', () => {
    const values = scan();
    const fill = values.find((v) => v.nodeId === '1:2' && v.channel === 'fill')!;
    expect(fill.bound).toBe(true);
    expect(fill.bindingRef).toBe('S:red');
    expect(fill.value).toBe('#FF0000');
    const stroke = values.find((v) => v.nodeId === '1:2' && v.channel === 'stroke')!;
    expect(stroke.bound).toBe(false);
    expect(stroke.bindingRef).toBeUndefined();
  });

  it('excludes nodes inside instances by default, includes them with the option', () => {
    const defaultValues = scan();
    expect(defaultValues.some((v) => v.nodeId === '1:4')).toBe(false);
    // The instance node itself has no INSTANCE ancestor, so it stays.
    expect(defaultValues.some((v) => v.nodeId === '1:3')).toBe(false); // no styleable values on it

    const withInstances = scan(true);
    expect(withInstances.some((v) => v.nodeId === '1:4' && v.channel === 'fill')).toBe(true);
    expect(withInstances.some((v) => v.nodeId === '1:4' && v.channel === 'text' && v.value === 12)).toBe(true);
  });

  it('skips channels with no value rather than counting them as raw', () => {
    const values = scan();
    const channels = values.filter((v) => v.nodeId === '1:2').map((v) => v.channel);
    expect(channels.sort()).toEqual(['fill', 'stroke']);
  });
});
