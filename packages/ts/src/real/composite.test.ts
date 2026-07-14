/**
 * Fixture tier — the composite `dev-readiness` score over real Figma shapes.
 *
 * The score is a weighted roll-up over every other analyzer, which makes it the single number most
 * sensitive to nondeterminism anywhere in the toolkit — and the number a user is most likely to
 * track over time. A score that silently varies between runs is a serious defect.
 */
import { describe, expect, it } from 'vitest';
import { validateWeights } from '../analyzers/score/index.js';
import type { ScoreResult } from '../analyzers/score/model.js';
import { loadRealFixture, realFixtureKeys, runAnalyzers } from '../testing/fixtures.js';

const keys = realFixtureKeys();

async function score(key: string): Promise<{ result: ScoreResult; summary: string }> {
  const results = await runAnalyzers(loadRealFixture(key));
  const devReadiness = results.get('dev-readiness')!;
  expect(devReadiness.error, `${key}: dev-readiness crashed`).toBeUndefined();
  return { result: devReadiness.payload as ScoreResult, summary: devReadiness.summary };
}

describe('dev-readiness over real fixtures', () => {
  it.each(keys)('%s — the score is a finite number in [0, 100]', async (key) => {
    const { result } = await score(key);

    expect(Number.isFinite(result.overall), `${key}: score is not finite (${result.overall})`).toBe(true);
    expect(result.overall).toBeGreaterThanOrEqual(0);
    expect(result.overall).toBeLessThanOrEqual(100);

    for (const category of result.categories) {
      expect(Number.isFinite(category.subscore), `${key}: ${category.id} subscore is not finite`).toBe(true);
      expect(category.subscore).toBeGreaterThanOrEqual(0);
      expect(category.subscore).toBeLessThanOrEqual(100);
    }
  });

  it.each(keys)('%s — the score is reproducible across two independent runs', async (key) => {
    // Two separately loaded copies, so a memoizing analyzer is caught too.
    const first = await score(key);
    const second = await score(key);

    // Identical, not merely close: a score that drifts in the last decimal is still a score that
    // drifts, and it would make the golden baselines flap forever.
    expect(second.result.overall).toBe(first.result.overall);
    expect(second.result.categories).toEqual(first.result.categories);
    expect(second.summary).toBe(first.summary);
  });

  it('the default weight table satisfies its own validator', async () => {
    const { result } = await score(keys[0]);
    const weights = Object.fromEntries(result.categories.map((category) => [category.id, category.weight]));

    // `validateWeights()` enforces "sums to 1.0" for *user-supplied* weights. Nothing checked that
    // the built-in table passes its own rule — so a default that quietly summed to 0.95 would
    // scale every score in the world down by 5% and no test would notice.
    expect(validateWeights(weights), `the default weight table is invalid: ${validateWeights(weights)}`).toBeUndefined();

    const total = result.categories.reduce((sum, category) => sum + category.weight, 0);
    expect(total).toBeCloseTo(1, 6);
  });

  it('the score discriminates between the ten real files', async () => {
    const scores = await Promise.all(keys.map(async (key) => (await score(key)).result.overall));

    // A weak but genuinely useful smoke signal: ten real files with different structure scoring
    // identically would mean the composite is not actually measuring anything.
    expect(new Set(scores).size, `only ${new Set(scores).size} distinct scores across ${keys.length} files`).toBe(
      keys.length,
    );
    console.info(`  dev-readiness across the corpus: ${scores.map((s) => s.toFixed(1)).join(', ')}`);
  });
});
