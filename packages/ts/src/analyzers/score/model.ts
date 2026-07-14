import type { AnalyzerResult } from '../../core/analyzer.js';

export type CategoryId =
  | 'tokens'
  | 'reuse'
  | 'naming'
  | 'variants'
  | 'layout'
  | 'contrast'
  | 'a11y-size'
  | 'content';

/** Sums to 1.0. */
export const DEFAULT_WEIGHTS: Record<CategoryId, number> = {
  tokens: 0.2,
  reuse: 0.15,
  naming: 0.1,
  variants: 0.05,
  layout: 0.2,
  contrast: 0.15,
  'a11y-size': 0.05,
  content: 0.1,
};

/**
 * Decay curve for count metrics: `100·e^(−k·rate)` where rate is findings
 * per 100 nodes and k = 0.1 — 0 findings scores 100, ~10 per 100 nodes
 * scores ~37, heavy problem counts asymptote to 0.
 */
export const DECAY_K = 0.1;

export function decayScore(ratePer100Nodes: number): number {
  return 100 * Math.exp(-DECAY_K * Math.max(0, ratePer100Nodes));
}

export interface CategoryScore {
  id: CategoryId;
  /** 0–100; 0 when excluded. */
  subscore: number;
  /** The configured (pre-renormalization) weight. */
  weight: number;
  /** False when upstream results were missing and the category was excluded. */
  included: boolean;
}

export interface ScoreResult {
  /** 0–100 weighted composite. */
  overall: number;
  categories: CategoryScore[];
}

type Results = Map<string, AnalyzerResult>;

function metric(results: Results, analyzerId: string, key: string): number | undefined {
  return results.get(analyzerId)?.metrics[key];
}

function ratio100(value: number | undefined): number | undefined {
  return value === undefined ? undefined : Math.max(0, Math.min(1, value)) * 100;
}

/** Findings per 100 nodes, using `census.total` when available. */
function per100(results: Results, count: number): number {
  const total = metric(results, 'node-census', 'census.total');
  const denominator = total && total > 0 ? total : 100;
  return (count / denominator) * 100;
}

interface CategorySpec {
  id: CategoryId;
  /** Analyzer ids that must be present for the category to count. */
  requires: string[];
  compute(results: Results): number;
}

const CATEGORY_SPECS: CategorySpec[] = [
  {
    // Adoption ratio blended with drift-cluster decay when style-drift ran.
    id: 'tokens',
    requires: ['token-adoption'],
    compute(results) {
      const adoption = ratio100(metric(results, 'token-adoption', 'tokenAdoption.overall')) ?? 0;
      const clusters = metric(results, 'style-drift', 'styleDrift.clusterCount');
      if (clusters === undefined) return adoption;
      return (adoption + decayScore(per100(results, clusters))) / 2;
    },
  },
  {
    id: 'reuse',
    requires: ['reuse'],
    compute: (results) => ratio100(metric(results, 'reuse', 'reuse.ratio')) ?? 0,
  },
  {
    id: 'naming',
    requires: ['naming'],
    compute: (results) => ratio100(metric(results, 'naming', 'naming.compliance')) ?? 0,
  },
  {
    id: 'variants',
    requires: ['variants'],
    compute(results) {
      const sets = metric(results, 'variants', 'variants.setCount') ?? 0;
      if (sets === 0) return 100;
      const inconsistent = metric(results, 'variants', 'variants.inconsistentSets') ?? 0;
      return Math.max(0, 1 - inconsistent / sets) * 100;
    },
  },
  {
    id: 'layout',
    requires: ['autolayout'],
    compute: (results) => ratio100(metric(results, 'autolayout', 'autolayout.coverage')) ?? 0,
  },
  {
    id: 'contrast',
    requires: ['contrast'],
    compute: (results) => ratio100(metric(results, 'contrast', 'contrast.aaPassRatio')) ?? 0,
  },
  {
    id: 'a11y-size',
    requires: ['touch-targets'],
    compute(results) {
      const smallTargets = metric(results, 'touch-targets', 'a11y.smallTargetCount') ?? 0;
      const smallText = metric(results, 'touch-targets', 'a11y.smallTextCount') ?? 0;
      return decayScore(per100(results, smallTargets + smallText));
    },
  },
  {
    id: 'content',
    requires: ['placeholders'],
    compute(results) {
      const placeholders = metric(results, 'placeholders', 'content.placeholderCount') ?? 0;
      const labelGroups = metric(results, 'copy-consistency', 'content.inconsistentLabelGroups') ?? 0;
      return decayScore(per100(results, placeholders + labelGroups));
    },
  },
];

/** Analyzer ids feeding each category — used for finding counts in the scorecard. */
export const CATEGORY_UPSTREAMS: Record<CategoryId, string[]> = {
  tokens: ['token-adoption', 'style-drift'],
  reuse: ['reuse'],
  naming: ['naming'],
  variants: ['variants'],
  layout: ['autolayout', 'spacing', 'overflow'],
  contrast: ['contrast'],
  'a11y-size': ['touch-targets'],
  content: ['placeholders', 'copy-consistency'],
};

/**
 * Composite dev-readiness score. Categories whose upstream analyzers did
 * not run are excluded and the remaining weights renormalized so the
 * overall stays on a 0–100 scale.
 */
export function computeScore(
  priorResults: Results,
  weights: Record<CategoryId, number> = DEFAULT_WEIGHTS,
): ScoreResult {
  const categories: CategoryScore[] = [];
  let weightedSum = 0;
  let includedWeight = 0;

  for (const spec of CATEGORY_SPECS) {
    const weight = weights[spec.id] ?? 0;
    const available = spec.requires.every((id) => {
      const result = priorResults.get(id);
      return result !== undefined && result.error === undefined;
    });
    if (!available) {
      categories.push({ id: spec.id, subscore: 0, weight, included: false });
      continue;
    }
    const subscore = round2(spec.compute(priorResults));
    categories.push({ id: spec.id, subscore, weight, included: true });
    weightedSum += subscore * weight;
    includedWeight += weight;
  }

  const overall = includedWeight === 0 ? 0 : round2(weightedSum / includedWeight);
  return { overall, categories };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
