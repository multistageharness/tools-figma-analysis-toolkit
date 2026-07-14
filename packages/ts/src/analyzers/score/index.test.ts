import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext, AnalyzerResult } from '../../core/analyzer.js';
import { loadFigmaFile } from '../../core/loader.js';
import { buildNodeIndex } from '../../core/node-index.js';
import { buildDefaultRegistry } from '../../cli/run-analyze.js';
import { scoreAnalyzer, validateWeights } from './index.js';
import type { ScoreResult } from './model.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/sample-file.json', import.meta.url));

function result(analyzerId: string, metrics: Record<string, number>, warnCount = 0): AnalyzerResult {
  return {
    analyzerId,
    summary: '',
    metrics,
    findings: Array.from({ length: warnCount }, (_, i) => ({ severity: 'warn' as const, message: `w${i}` })),
  };
}

describe('validateWeights', () => {
  it('rejects unknown keys and bad sums', () => {
    expect(validateWeights({ bogus: 1 })).toContain("unknown weight key 'bogus'");
    expect(validateWeights({ tokens: 0.5, layout: 0.2 })).toContain('sum to 1.0');
    expect(
      validateWeights({ tokens: 0.5, reuse: 0.1, naming: 0.1, variants: 0.05, layout: 0.1, contrast: 0.05, 'a11y-size': 0.05, content: 0.05 }),
    ).toBeUndefined();
  });
});

describe('scoreAnalyzer', () => {
  it('ranks the top-5 impact list by weight × (100 − subscore)', async () => {
    const priorResults = new Map<string, AnalyzerResult>(
      [
        result('node-census', { 'census.total': 100 }),
        result('token-adoption', { 'tokenAdoption.overall': 0.5 }, 3), // tokens: 50 → impact 0.20·50 = 10
        result('reuse', { 'reuse.ratio': 0.8 }), // 80 → 0.15·20 = 3
        result('naming', { 'naming.compliance': 1 }), // 100 → 0
        result('variants', { 'variants.setCount': 0, 'variants.inconsistentSets': 0 }), // 100 → 0
        result('autolayout', { 'autolayout.coverage': 0.6 }, 2), // 60 → 0.20·40 = 8
        result('contrast', { 'contrast.aaPassRatio': 0.9 }), // 90 → 0.15·10 = 1.5
        result('touch-targets', { 'a11y.smallTargetCount': 0, 'a11y.smallTextCount': 0 }), // 100 → 0
        result('placeholders', { 'content.placeholderCount': 0 }), // (with copy-consistency 0) 100 → 0
        result('copy-consistency', { 'content.inconsistentLabelGroups': 0 }),
        // style-drift intentionally absent: tokens subscore = adoption ratio alone (50).
      ].map((r) => [r.analyzerId, r]),
    );
    const file = loadFigmaFile(FIXTURE);
    const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options: {}, priorResults };
    const scoreResult = await scoreAnalyzer.run(ctx);

    // Expected impact order: tokens (10) > autolayout/layout (8) > reuse (3) > contrast (1.5).
    const rankedCategories = scoreResult.findings.map((f) => (f.data as { category: string }).category);
    expect(rankedCategories).toEqual(['tokens', 'layout', 'reuse', 'contrast']);
    expect(scoreResult.findings[0].message).toContain('3 upstream warn/fail finding(s)');
    expect(scoreResult.metrics['score.overall']).toBeGreaterThan(0);
    expect(scoreResult.summary).toMatch(/^Dev-readiness: \d+\/100$/);
  });

  it('runs end-to-end on the fixture via the default registry', async () => {
    const file = loadFigmaFile(FIXTURE);
    const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
    const results = await buildDefaultRegistry().runAll(ctx);
    const score = results.find((r) => r.analyzerId === 'dev-readiness')!;
    expect(score.error).toBeUndefined();
    const payload = score.payload as ScoreResult;
    expect(payload.overall).toBeGreaterThan(0);
    expect(payload.overall).toBeLessThan(100);
    expect(payload.categories.filter((c) => c.included)).toHaveLength(8);
  });
});
