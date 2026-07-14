import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import { AnalyzerRegistry } from '../../core/registry.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { propertiesAnalyzer } from '../properties/index.js';
import { compositeOver, contrastAnalyzer, contrastRatio, isLargeText } from './contrast.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function fileOf(children: FigmaNode[]): FigmaFile {
  return {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, children)]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
}

async function run(file: FigmaFile) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
  const registry = new AnalyzerRegistry();
  registry.register(propertiesAnalyzer);
  registry.register(contrastAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'contrast')!;
}

const solidHex = (r: number, g: number, b: number, a = 1) => [{ type: 'SOLID', color: { r, g, b, a } }];
const gray767676 = solidHex(0x76 / 255, 0x76 / 255, 0x76 / 255);
const gray777777 = solidHex(0x77 / 255, 0x77 / 255, 0x77 / 255);
const white = solidHex(1, 1, 1);

describe('contrastRatio', () => {
  it('computes the canonical #767676-on-white ratio (4.54)', () => {
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#FFFFFF', '#767676')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
  });
});

describe('isLargeText', () => {
  it('applies the 24px / 18.66px+bold thresholds', () => {
    expect(isLargeText(24, 400)).toBe(true);
    expect(isLargeText(25, 400)).toBe(true);
    expect(isLargeText(19, 700)).toBe(true);
    expect(isLargeText(19, 400)).toBe(false);
    expect(isLargeText(12, 900)).toBe(false);
  });
});

describe('contrastAnalyzer', () => {
  it('passes #767676 on white at AA and fails #777777', async () => {
    const file = fileOf([
      node('1:1', 'Card', 'FRAME', { fills: white }, [
        node('1:2', 'Pass', 'TEXT', { characters: 'x', fills: gray767676, style: { fontSize: 14 } }),
        node('1:3', 'Fail', 'TEXT', { characters: 'x', fills: gray777777, style: { fontSize: 14 } }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['contrast.checkedCount']).toBe(2);
    expect(result.metrics['contrast.aaPassRatio']).toBe(0.5);
    const fail = result.findings.find((f) => f.severity === 'fail')!;
    expect(fail.nodeId).toBe('1:3');
    expect(fail.message).toMatch(/4\.4\d:1/);
  });

  it('passes 25px text at 3.2:1 as large text', async () => {
    // #949494 on white ≈ 3.4:1 — fails normal AA (4.5) but passes large AA (3.0).
    const file = fileOf([
      node('1:1', 'Card', 'FRAME', { fills: white }, [
        node('1:2', 'Big', 'TEXT', { characters: 'x', fills: solidHex(0x94 / 255, 0x94 / 255, 0x94 / 255), style: { fontSize: 25 } }),
      ]),
    ]);
    const result = await run(file);
    expect(result.findings.filter((f) => f.severity === 'fail')).toEqual([]);
    expect(result.metrics['contrast.aaPassRatio']).toBe(1);
  });

  it('composites 60%-alpha text onto the background before measuring', async () => {
    // Black at 60% on white → #666666; 5.74:1 hand-computed.
    const file = fileOf([
      node('1:1', 'Card', 'FRAME', { fills: white }, [
        node('1:2', 'Faint', 'TEXT', { characters: 'x', fills: solidHex(0, 0, 0, 0.6), style: { fontSize: 14 } }),
      ]),
    ]);
    const result = await run(file);
    expect(compositeOver('#000000', 0.6, '#FFFFFF')).toBe('#666666');
    const finding = result.findings.find((f) => f.nodeId === '1:2')!;
    // Passes AA (5.74 ≥ 4.5) but not AAA (7.0) → warn with the composited ratio.
    expect(finding.severity).toBe('warn');
    expect(finding.message).toContain('#666666');
    expect(finding.message).toMatch(/5\.7\d:1/);
  });

  it('reports unverifiable backgrounds as info', async () => {
    const file = fileOf([
      node('1:1', 'Gradient', 'FRAME', { fills: [{ type: 'GRADIENT_LINEAR', gradientStops: [] }] }, [
        node('1:2', 'Text', 'TEXT', { characters: 'x', fills: white, style: { fontSize: 14 } }),
      ]),
    ]);
    const result = await run(file);
    expect(result.metrics['contrast.unverifiable']).toBe(1);
    expect(result.findings[0].severity).toBe('info');
  });
});
