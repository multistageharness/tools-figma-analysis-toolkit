import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { isInteractive, targetsAnalyzer } from './targets.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function ctxOf(children: FigmaNode[], options: Record<string, unknown> = {}): AnalyzerContext {
  const file: FigmaFile = {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, children)]) as DocumentNode,
    components: { '9:1': { name: 'Button/Primary' } },
    componentSets: {},
    styles: {},
  };
  return { file, index: buildNodeIndex(file), options, priorResults: new Map() };
}

const box = (w: number, h: number) => ({ absoluteBoundingBox: { x: 0, y: 0, width: w, height: h } });

describe('isInteractive', () => {
  it('detects prototype links and interactive component names', () => {
    expect(isInteractive(node('a', 'x', 'FRAME', { transitionNodeID: '9:9' }))).toEqual({
      interactive: true,
      reason: 'prototype-link',
    });
    const ctx = ctxOf([]);
    expect(isInteractive(node('b', 'Anything', 'INSTANCE', { componentId: '9:1' }), ctx)).toEqual({
      interactive: true,
      reason: 'component-name',
    });
    expect(isInteractive(node('c', 'Decoration', 'VECTOR'))).toEqual({ interactive: false });
  });
});

describe('targetsAnalyzer', () => {
  it('flags 10px text but not 12px at the default threshold', async () => {
    const ctx = ctxOf([
      node('1:1', 'Tiny', 'TEXT', { characters: 'x', style: { fontSize: 10 } }),
      node('1:2', 'Fine', 'TEXT', { characters: 'x', style: { fontSize: 12 } }),
    ]);
    const result = await targetsAnalyzer.run(ctx);
    expect(result.metrics['a11y.smallTextCount']).toBe(1);
    expect(result.findings[0].nodeId).toBe('1:1');
  });

  it('flags a 32×32 Button instance naming the heuristic', async () => {
    const ctx = ctxOf([
      node('1:1', 'CTA', 'INSTANCE', { componentId: '9:1', ...box(32, 32) }),
      node('1:2', 'icon', 'VECTOR', { ...box(20, 20) }),
    ]);
    const result = await targetsAnalyzer.run(ctx);
    expect(result.metrics['a11y.smallTargetCount']).toBe(1);
    expect(result.metrics['a11y.interactiveCount']).toBe(1);
    const finding = result.findings[0];
    expect(finding.nodeId).toBe('1:1');
    expect(finding.message).toContain('interactive-named component');
    expect(finding.message).toContain('32×32');
  });

  it('honors configurable thresholds', async () => {
    const ctx = ctxOf(
      [
        node('1:1', 'Text', 'TEXT', { characters: 'x', style: { fontSize: 13 } }),
        node('1:2', 'Nav', 'FRAME', { transitionNodeID: '9:9', ...box(46, 46) }),
      ],
      { minFontSize: 14, minTarget: 48 },
    );
    const result = await targetsAnalyzer.run(ctx);
    expect(result.metrics['a11y.smallTextCount']).toBe(1);
    expect(result.metrics['a11y.smallTargetCount']).toBe(1);
    const target = result.findings.find((f) => f.nodeId === '1:2')!;
    expect(target.message).toContain('carries a prototype link');
    expect(target.message).toContain('48px');
  });
});
