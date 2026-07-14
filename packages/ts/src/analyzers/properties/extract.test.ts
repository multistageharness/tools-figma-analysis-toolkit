import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { loadFigmaFile } from '../../core/loader.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { FigmaFile, FigmaNode, Paint } from '../../core/types.js';
import { normalizePaint, rgbaToHex } from './color.js';
import { collectBindings, extractProperties, extractTypography, extractEffects, inferWeight } from './extract.js';
import { propertiesAnalyzer } from './index.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/sample-file.json', import.meta.url));

function ctxOf(file: FigmaFile): AnalyzerContext {
  return { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
}

describe('rgbaToHex / normalizePaint', () => {
  it('normalizes solid paints to uppercase hex with combined alpha', () => {
    const paint: Paint = { type: 'SOLID', color: { r: 1, g: 0.5, b: 0, a: 0.8 }, opacity: 0.5 };
    expect(normalizePaint(paint)).toEqual({ kind: 'solid', hex: '#FF8000', alpha: 0.4 });
    expect(rgbaToHex({ r: 0, g: 0, b: 0, a: 1 })).toBe('#000000');
  });

  it('normalizes gradients to stop lists', () => {
    const paint: Paint = {
      type: 'GRADIENT_LINEAR',
      gradientStops: [
        { position: 0, color: { r: 1, g: 1, b: 1, a: 1 } },
        { position: 1, color: { r: 0, g: 0, b: 0, a: 0.5 } },
      ],
    };
    expect(normalizePaint(paint)).toEqual({
      kind: 'gradient',
      stops: [
        { position: 0, hex: '#FFFFFF', alpha: 1 },
        { position: 1, hex: '#000000', alpha: 0.5 },
      ],
    });
  });

  it('normalizes image paints and skips invisible/unknown paints', () => {
    expect(normalizePaint({ type: 'IMAGE', imageRef: 'img-1' })).toEqual({ kind: 'image', imageRef: 'img-1' });
    expect(normalizePaint({ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, visible: false })).toBeUndefined();
    expect(normalizePaint({ type: 'VIDEO' })).toBeUndefined();
  });
});

describe('collectBindings', () => {
  it('produces BindingRefs for style-map and boundVariables entries with correct channels', () => {
    const node = {
      id: 'n1',
      name: 'n1',
      type: 'FRAME',
      styles: { fill: 'S:fill-1', text: 'S:text-1' },
      boundVariables: {
        fills: [{ type: 'VARIABLE_ALIAS', id: 'V:100' }],
        cornerRadius: { type: 'VARIABLE_ALIAS', id: 'V:200' },
        itemSpacing: { type: 'VARIABLE_ALIAS', id: 'V:300' },
      },
    } as unknown as FigmaNode;
    const bindings = collectBindings(node);
    expect(bindings).toContainEqual({ channel: 'fill', kind: 'style', ref: 'S:fill-1' });
    expect(bindings).toContainEqual({ channel: 'text', kind: 'style', ref: 'S:text-1' });
    expect(bindings).toContainEqual({ channel: 'fill', kind: 'variable', ref: 'V:100' });
    expect(bindings).toContainEqual({ channel: 'radius', kind: 'variable', ref: 'V:200' });
    expect(bindings).toContainEqual({ channel: 'spacing', kind: 'variable', ref: 'V:300' });
  });
});

describe('typography & effects', () => {
  it('infers weight from style strings', () => {
    expect(inferWeight('Inter-Bold')).toBe(700);
    expect(inferWeight('Inter-SemiBold')).toBe(600);
    expect(inferWeight('Inter-Medium')).toBe(500);
    expect(inferWeight('Inter-Regular')).toBe(400);
    expect(inferWeight(undefined)).toBe(400);
  });

  it('extracts full typography for TEXT styles', () => {
    const typography = extractTypography({
      fontFamily: 'Inter',
      fontPostScriptName: 'Inter-SemiBold',
      fontSize: 16,
      lineHeightPx: 24,
      letterSpacing: 0.2,
      textCase: 'UPPER',
      textDecoration: 'UNDERLINE',
    });
    expect(typography).toEqual({
      family: 'Inter',
      style: 'Inter-SemiBold',
      size: 16,
      weightInferred: 600,
      lineHeightPx: 24,
      letterSpacing: 0.2,
      textCase: 'UPPER',
      decoration: 'UNDERLINE',
    });
  });

  it('captures drop shadows and skips hidden effects', () => {
    const records = extractEffects([
      { type: 'DROP_SHADOW', radius: 4, color: { r: 0, g: 0, b: 0, a: 0.25 }, offset: { x: 0, y: 2 } },
      { type: 'LAYER_BLUR', radius: 10, visible: false },
    ]);
    expect(records).toHaveLength(1);
    expect(records[0]).toEqual({
      type: 'DROP_SHADOW',
      radius: 4,
      color: { hex: '#000000', alpha: 0.25 },
      offset: { x: 0, y: 2 },
    });
  });
});

describe('propertiesAnalyzer', () => {
  it('builds one record per visible design node on the fixture', async () => {
    const file = loadFigmaFile(FIXTURE);
    const ctx = ctxOf(file);
    const result = await propertiesAnalyzer.run(ctx);
    // 25 nodes − 1 document − 2 canvases − 1 hidden text = 21
    expect(result.metrics['properties.nodeCount']).toBe(21);
    const records = extractProperties(ctx);
    const button = records.find((r) => r.nodeId === '2:2')!;
    expect(button.fills[0]).toMatchObject({ kind: 'solid', hex: '#0D6EFC' });
    expect(button.bindings).toContainEqual({ channel: 'fill', kind: 'variable', ref: 'VariableID:1:100' });
    expect(button.screen).toBe('Button');
    const title = records.find((r) => r.nodeId === '1:2')!;
    expect(title.typography?.size).toBe(24);
    expect(title.typography?.weightInferred).toBe(700);
    expect(title.bindings).toContainEqual({ channel: 'text', kind: 'style', ref: 'S:heading' });
    const hero = records.find((r) => r.nodeId === '1:3')!;
    expect(hero.fills[0]).toEqual({ kind: 'image', imageRef: 'img-hero-1' });
  });
});
