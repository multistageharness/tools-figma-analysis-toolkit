import { describe, expect, it } from 'vitest';
import type { FigmaNode } from '../../core/types.js';
import { classifySizing, findFragileMixes } from './constraints.js';

function node(id: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name: id, type, children, ...extra } as unknown as FigmaNode;
}

const row = (children: FigmaNode[], extra: Record<string, unknown> = {}) =>
  node('row', 'FRAME', { layoutMode: 'HORIZONTAL', ...extra }, children);

describe('classifySizing', () => {
  it('maps explicit layoutSizing values inside auto-layout', () => {
    const parent = row([]);
    expect(classifySizing(node('a', 'TEXT', { layoutSizingHorizontal: 'FILL', layoutSizingVertical: 'HUG' }), parent)).toEqual({
      h: 'fill',
      v: 'hug',
    });
    expect(classifySizing(node('b', 'TEXT', { layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' }), parent)).toEqual({
      h: 'fixed',
      v: 'fixed',
    });
  });

  it('treats layoutGrow=1 as fill on the primary axis', () => {
    expect(classifySizing(node('a', 'FRAME', { layoutGrow: 1 }), row([]))).toMatchObject({ h: 'fill' });
    const column = node('col', 'FRAME', { layoutMode: 'VERTICAL' });
    expect(classifySizing(node('b', 'FRAME', { layoutGrow: 1 }), column)).toMatchObject({ v: 'fill' });
  });

  it('classifies from constraints outside auto-layout', () => {
    expect(classifySizing(node('a', 'RECTANGLE', { constraints: { horizontal: 'LEFT_RIGHT', vertical: 'TOP' } }))).toEqual({
      h: 'fill',
      v: 'fixed',
    });
    expect(classifySizing(node('b', 'RECTANGLE', { constraints: { horizontal: 'SCALE', vertical: 'SCALE' } }))).toEqual({
      h: 'fill',
      v: 'fill',
    });
    expect(classifySizing(node('c', 'RECTANGLE', {}))).toEqual({ h: 'fixed', v: 'fixed' });
  });

  it('classifies own auto-layout frames with AUTO sizing as hug', () => {
    expect(classifySizing(node('a', 'FRAME', { layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO' }))).toEqual({
      h: 'hug',
      v: 'hug',
    });
  });
});

describe('findFragileMixes', () => {
  it('flags a fixed-width text next to a fill sibling in a horizontal row', () => {
    const container = row([
      node('text', 'TEXT', { layoutSizingHorizontal: 'FIXED' }),
      node('spacer', 'FRAME', { layoutSizingHorizontal: 'FILL' }),
    ]);
    const mixes = findFragileMixes(container);
    expect(mixes).toHaveLength(1);
    expect(mixes[0]).toMatchObject({ textId: 'text', fillSiblingId: 'spacer' });
  });

  it('does not flag vertical stacks or rows without fill siblings', () => {
    const vertical = node('col', 'FRAME', { layoutMode: 'VERTICAL' }, [
      node('text', 'TEXT', { layoutSizingHorizontal: 'FIXED' }),
      node('spacer', 'FRAME', { layoutSizingHorizontal: 'FILL' }),
    ]);
    expect(findFragileMixes(vertical)).toEqual([]);
    const allFixed = row([
      node('text', 'TEXT', { layoutSizingHorizontal: 'FIXED' }),
      node('icon', 'VECTOR', { layoutSizingHorizontal: 'FIXED' }),
    ]);
    expect(findFragileMixes(allFixed)).toEqual([]);
  });
});
