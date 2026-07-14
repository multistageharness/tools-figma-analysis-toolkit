import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import {
  CATEGORY_UPSTREAMS,
  computeScore,
  DEFAULT_WEIGHTS,
  type CategoryId,
  type ScoreResult,
} from './model.js';

export { computeScore, decayScore, DEFAULT_WEIGHTS, DECAY_K, CATEGORY_UPSTREAMS } from './model.js';
export type { CategoryId, CategoryScore, ScoreResult } from './model.js';

/** Validates a weight override table: known keys, sum ≈ 1.0. */
export function validateWeights(weights: Record<string, number>): string | undefined {
  const known = new Set(Object.keys(DEFAULT_WEIGHTS));
  for (const key of Object.keys(weights)) {
    if (!known.has(key)) return `unknown weight key '${key}' — valid keys: ${[...known].join(', ')}`;
  }
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 0.01) return `weights must sum to 1.0 (got ${sum.toFixed(3)})`;
  return undefined;
}

/**
 * The composite dev-readiness scorecard. Ranks the top-5 improvement
 * opportunities by `weight × (100 − subscore)`.
 */
export const scoreAnalyzer: Analyzer = {
  id: 'dev-readiness',
  title: 'Dev-Readiness Score',
  category: 'composite',
  dependsOn: [
    'node-census',
    'token-adoption',
    'style-drift',
    'reuse',
    'naming',
    'variants',
    'autolayout',
    'contrast',
    'touch-targets',
    'placeholders',
    'copy-consistency',
  ],
  run(ctx): AnalyzerResult {
    const weights = {
      ...DEFAULT_WEIGHTS,
      ...((ctx.options.scoreWeights as Partial<Record<CategoryId, number>> | undefined) ?? {}),
    };
    const score: ScoreResult = computeScore(ctx.priorResults, weights);

    const metrics: Record<string, number> = { 'score.overall': score.overall };
    for (const category of score.categories) {
      metrics[`score.${category.id}`] = category.included ? category.subscore : -1;
    }

    const upstreamFindingCount = (categoryId: CategoryId): number => {
      let count = 0;
      for (const analyzerId of CATEGORY_UPSTREAMS[categoryId]) {
        const result = ctx.priorResults.get(analyzerId);
        if (result) count += result.findings.filter((f) => f.severity === 'warn' || f.severity === 'fail').length;
      }
      return count;
    };

    const findings: Finding[] = score.categories
      .filter((c) => c.included)
      .map((c) => ({ category: c, impact: c.weight * (100 - c.subscore) }))
      .filter((entry) => entry.impact > 0)
      .sort((a, b) => b.impact - a.impact)
      .slice(0, 5)
      .map(({ category, impact }) => ({
        severity: 'info' as const,
        message:
          `improve '${category.id}' (subscore ${category.subscore}/100, weight ${category.weight}) — ` +
          `${upstreamFindingCount(category.id)} upstream warn/fail finding(s); potential overall gain ${impact.toFixed(1)}`,
        data: { category: category.id, subscore: category.subscore, weight: category.weight },
      }));

    return {
      analyzerId: this.id,
      summary: `Dev-readiness: ${Math.round(score.overall)}/100`,
      metrics,
      findings,
      payload: score,
    };
  },
};
