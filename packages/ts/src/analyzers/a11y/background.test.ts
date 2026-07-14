import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { resolveBackground } from './background.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function ctxOf(children: FigmaNode[]): AnalyzerContext {
  const file: FigmaFile = {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, children)]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
  return { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
}

const solid = (r: number, g: number, b: number, a = 1, opacity?: number) => ({
  type: 'SOLID',
  color: { r, g, b, a },
  ...(opacity !== undefined ? { opacity } : {}),
});

describe('resolveBackground', () => {
  it('short-circuits at the first opaque ancestor', () => {
    const ctx = ctxOf([
      node('1:1', 'Outer', 'FRAME', { fills: [solid(1, 0, 0)] }, [
        node('1:2', 'Inner', 'FRAME', { fills: [solid(0, 0, 1)] }, [node('1:3', 'Text', 'TEXT', { characters: 'x' })]),
      ]),
    ]);
    expect(resolveBackground('1:3', ctx)).toEqual({ kind: 'resolved', hex: '#0000FF', assumedCanvas: false });
  });

  it('composites 50% black over white to #808080', () => {
    const ctx = ctxOf([
      node('1:1', 'Translucent', 'FRAME', { fills: [solid(0, 0, 0, 0.5)] }, [
        node('1:2', 'Text', 'TEXT', { characters: 'x' }),
      ]),
    ]);
    const result = resolveBackground('1:2', ctx);
    expect(result).toEqual({ kind: 'resolved', hex: '#808080', assumedCanvas: true });
  });

  it('returns unverifiable when a gradient ancestor blocks resolution', () => {
    const ctx = ctxOf([
      node('1:1', 'Gradient', 'FRAME', { fills: [{ type: 'GRADIENT_LINEAR', gradientStops: [] }] }, [
        node('1:2', 'Text', 'TEXT', { characters: 'x' }),
      ]),
    ]);
    const result = resolveBackground('1:2', ctx);
    expect(result.kind).toBe('unverifiable');
    if (result.kind === 'unverifiable') expect(result.reason).toContain('GRADIENT_LINEAR');
  });

  it('sets assumedCanvas when translucent all the way to the root', () => {
    const ctx = ctxOf([
      node('1:1', 'Faint', 'FRAME', { fills: [solid(1, 0, 0, 0.2)] }, [node('1:2', 'Text', 'TEXT', { characters: 'x' })]),
    ]);
    const result = resolveBackground('1:2', ctx);
    expect(result.kind).toBe('resolved');
    if (result.kind === 'resolved') expect(result.assumedCanvas).toBe(true);
  });

  it('ignores ancestors whose box does not contain the text box', () => {
    const ctx = ctxOf([
      node(
        '1:1',
        'Offscreen parent',
        'FRAME',
        { fills: [solid(1, 0, 0)], absoluteBoundingBox: { x: 0, y: 0, width: 10, height: 10 } },
        [
          node('1:2', 'Text', 'TEXT', {
            characters: 'x',
            absoluteBoundingBox: { x: 100, y: 100, width: 50, height: 20 },
          }),
        ],
      ),
    ]);
    // Parent box does not contain the text box → falls through to assumed white canvas.
    expect(resolveBackground('1:2', ctx)).toEqual({ kind: 'resolved', hex: '#FFFFFF', assumedCanvas: true });
  });
});
