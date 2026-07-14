/**
 * Fixture tier — the accessibility analyzers over real Figma shapes.
 *
 * These suites do **not** assert that any fixture is accessible. Real files fail WCAG; asserting
 * cleanliness would be asserting fiction. What is asserted is that the analyzers *account for*
 * every node they should have looked at — including the ones they cannot judge, which is where
 * real data differs most from synthetic (gradient and image backgrounds, zero-area boxes).
 */
import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../core/node-index.js';
import { nodeTypeOf } from '../core/types.js';
import { collectNodes, countNodes, loadRealFixture, realFixtureKeys, runAnalyzers } from '../testing/fixtures.js';

const keys = realFixtureKeys();

describe('contrast over real fixtures', () => {
  it.each(keys)('%s — every TEXT node is either checked or reported unverifiable', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['contrast'])).get('contrast')!;

    const textNodes = countNodes(file, (node) => nodeTypeOf(node) === 'TEXT');
    const checked = result.metrics['contrast.checkedCount'];
    const unverifiable = result.metrics['contrast.unverifiable'];

    // Nothing is silently dropped: a text node the analyzer cannot resolve a background for must
    // be *reported* as unverifiable, not skipped.
    expect(checked + unverifiable, `${key}: ${checked} checked + ${unverifiable} unverifiable != ${textNodes} TEXT nodes`).toBe(
      textNodes,
    );

    const ratio = result.metrics['contrast.aaPassRatio'];
    expect(Number.isFinite(ratio), `${key}: aaPassRatio is not finite (${ratio}) — a zero-denominator NaN`).toBe(true);
    expect(ratio).toBeGreaterThanOrEqual(0);
    expect(ratio).toBeLessThanOrEqual(1);
  });

  it('at least one fixture exercises the unverifiable-background path', async () => {
    let unverifiable = 0;
    for (const key of keys) {
      const result = (await runAnalyzers(loadRealFixture(key), ['contrast'])).get('contrast')!;
      unverifiable += result.metrics['contrast.unverifiable'];
    }
    // Gradient and image backgrounds are routine in real design and absent from the synthetic
    // fixtures. If this hits zero, that whole code path has lost its real-data coverage.
    expect(unverifiable).toBeGreaterThan(0);
  });

  it.each(keys)('%s — unverifiable text is reported as info, not as a WCAG failure', async (key) => {
    const result = (await runAnalyzers(loadRealFixture(key), ['contrast'])).get('contrast')!;
    for (const finding of result.findings) {
      if (/unverifiable|could not resolve|no resolvable background/i.test(finding.message)) {
        expect(finding.severity, `${key}: an unverifiable background was reported as '${finding.severity}'`).toBe(
          'info',
        );
      }
    }
  });
});

describe('touch-targets over real fixtures', () => {
  it.each(keys)('%s — never judges a target it could not measure', async (key) => {
    const file = loadRealFixture(key);
    const index = buildNodeIndex(file);
    const result = (await runAnalyzers(file, ['touch-targets'])).get('touch-targets')!;

    for (const finding of result.findings) {
      if (finding.nodeId === undefined) continue;
      const node = index.byId(finding.nodeId);
      expect(node, `${key}: touch-target finding points at unknown node '${finding.nodeId}'`).toBeDefined();
      expect(
        node!.absoluteBoundingBox,
        `${key}: touch-targets judged node '${finding.nodeId}', which has no absoluteBoundingBox`,
      ).toBeDefined();
    }

    const interactive = result.metrics['a11y.interactiveCount'];
    const small = result.metrics['a11y.smallTargetCount'];
    expect(small).toBeLessThanOrEqual(interactive);
    expect(interactive).toBeLessThanOrEqual(collectNodes(file, () => true).length);
  });
});

describe('color-only over real fixtures', () => {
  it.each(keys)('%s — runs and reports valid severities', async (key) => {
    const result = (await runAnalyzers(loadRealFixture(key), ['color-only'])).get('color-only')!;

    expect(result.error).toBeUndefined();
    expect(result.metrics['a11y.colorOnlyStates']).toBeGreaterThanOrEqual(0);
    expect(result.metrics['a11y.colorOnlySkipped']).toBeGreaterThanOrEqual(0);
    for (const finding of result.findings) {
      expect(['info', 'warn', 'fail']).toContain(finding.severity);
    }
  });
});
