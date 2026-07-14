import { describe, expect, it } from 'vitest';
import type { AnalyzerResult } from '../../core/analyzer.js';
import { computeScore, DEFAULT_WEIGHTS, decayScore } from './model.js';

function result(analyzerId: string, metrics: Record<string, number>): AnalyzerResult {
  return { analyzerId, summary: '', metrics, findings: [] };
}

/** All-perfect upstream results. */
function perfectResults(): Map<string, AnalyzerResult> {
  return new Map(
    [
      result('node-census', { 'census.total': 100 }),
      result('token-adoption', { 'tokenAdoption.overall': 1 }),
      result('style-drift', { 'styleDrift.clusterCount': 0 }),
      result('reuse', { 'reuse.ratio': 1 }),
      result('naming', { 'naming.compliance': 1 }),
      result('variants', { 'variants.setCount': 2, 'variants.inconsistentSets': 0 }),
      result('autolayout', { 'autolayout.coverage': 1 }),
      result('contrast', { 'contrast.aaPassRatio': 1 }),
      result('touch-targets', { 'a11y.smallTargetCount': 0, 'a11y.smallTextCount': 0 }),
      result('placeholders', { 'content.placeholderCount': 0 }),
      result('copy-consistency', { 'content.inconsistentLabelGroups': 0 }),
    ].map((r) => [r.analyzerId, r]),
  );
}

describe('DEFAULT_WEIGHTS', () => {
  it('sums to 1.0', () => {
    const sum = Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });
});

describe('decayScore', () => {
  it('scores 100 at rate 0 and ~36.8 at rate 10 (k=0.1)', () => {
    expect(decayScore(0)).toBe(100);
    expect(decayScore(10)).toBeCloseTo(100 * Math.exp(-1), 4);
  });
});

describe('computeScore', () => {
  it('returns 100 for all-perfect inputs', () => {
    const score = computeScore(perfectResults());
    expect(score.overall).toBe(100);
    expect(score.categories.every((c) => c.included)).toBe(true);
    expect(score.categories.every((c) => c.subscore === 100)).toBe(true);
  });

  it('renormalizes weights when a category is missing', () => {
    const results = perfectResults();
    results.delete('contrast');
    // Make one imperfect category so renormalization is observable:
    results.set('naming', result('naming', { 'naming.compliance': 0.5 }));
    const score = computeScore(results);
    // Included weight = 1 − 0.15 = 0.85; weighted sum = 100·0.75 + 50·0.10 = 80.
    // overall = 80 / 0.85 = 94.12
    expect(score.overall).toBeCloseTo(94.12, 1);
    const contrast = score.categories.find((c) => c.id === 'contrast')!;
    expect(contrast.included).toBe(false);
  });

  it('excludes crashed upstream analyzers', () => {
    const results = perfectResults();
    results.set('contrast', { analyzerId: 'contrast', summary: 'crashed: x', error: 'x', metrics: {}, findings: [] });
    const score = computeScore(results);
    expect(score.categories.find((c) => c.id === 'contrast')!.included).toBe(false);
    expect(score.overall).toBe(100);
  });

  it('applies the decay curve to count categories via census total', () => {
    const results = perfectResults();
    // 20 placeholders over 200 nodes = rate 10 per 100 → decay ≈ 36.79.
    results.set('node-census', result('node-census', { 'census.total': 200 }));
    results.set('placeholders', result('placeholders', { 'content.placeholderCount': 20 }));
    const score = computeScore(results);
    const content = score.categories.find((c) => c.id === 'content')!;
    expect(content.subscore).toBeCloseTo(36.79, 1);
  });
});
