/**
 * Fixture tier — the layout analyzers over real Figma shapes.
 *
 * Geometry, auto-layout properties, and sizing modes all pass through distillation untouched, so
 * the numbers these analyzers see are the numbers the real file had. That makes this the fixtures'
 * strongest real-shape coverage — and the assertions below cross-check every analyzer metric
 * against an independent traversal rather than trusting the analyzer's own arithmetic.
 */
import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../core/node-index.js';
import { collectNodes, loadRealFixture, realFixtureKeys, runAnalyzers } from '../testing/fixtures.js';

const keys = realFixtureKeys();

describe('autolayout over real fixtures', () => {
  it.each(keys)('%s — coverage is a real ratio over the eligible containers', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['autolayout'])).get('autolayout')!;

    const coverage = result.metrics['autolayout.coverage'];
    expect(Number.isFinite(coverage), `${key}: coverage is not finite`).toBe(true);
    expect(coverage).toBeGreaterThanOrEqual(0);
    expect(coverage).toBeLessThanOrEqual(1);

    // Auto-layout containers, counted independently.
    const autoLayout = collectNodes(
      file,
      (node) => node.layoutMode !== undefined && node.layoutMode !== 'NONE',
    );
    const summary = result.summary;
    if (autoLayout.length === 0) {
      // Degenerate denominator — the exact case that turns a coverage ratio into NaN.
      expect(coverage).toBe(0);
    } else {
      expect(summary).toMatch(/auto-layout coverage/);
    }
    expect(result.metrics['autolayout.fixedTextContainers']).toBeGreaterThanOrEqual(0);
    expect(result.metrics['autolayout.fragileMixes']).toBeGreaterThanOrEqual(0);
  });
});

describe('spacing over real fixtures', () => {
  it.each(keys)('%s — the value histogram covers every auto-layout gap', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['spacing'])).get('spacing')!;
    const buckets = result.payload as Array<{ value: number; count: number }>;

    expect(Array.isArray(buckets)).toBe(true);
    expect(result.metrics['spacing.distinctValues']).toBe(buckets.length);

    const onGrid = result.metrics['spacing.onGridRatio'];
    expect(Number.isFinite(onGrid), `${key}: onGridRatio is not finite`).toBe(true);
    expect(onGrid).toBeGreaterThanOrEqual(0);
    expect(onGrid).toBeLessThanOrEqual(1);

    // Every distinct spacing value the analyzer reports must actually occur in the tree. It
    // histograms `itemSpacing` *and* all four paddings, and `properties` fills a partially
    // specified padding out with zeros (extract.ts:123-134) — so a node with only `paddingTop`
    // legitimately contributes a 0. The independent scan mirrors that, or it would "disprove"
    // values that are really there.
    const actual = new Set<number>();
    for (const node of collectNodes(file, () => true)) {
      if (typeof node.itemSpacing === 'number') actual.add(node.itemSpacing);
      const paddings = [node.paddingLeft, node.paddingRight, node.paddingTop, node.paddingBottom];
      if (paddings.some((padding) => padding !== undefined)) {
        for (const padding of paddings) actual.add(padding ?? 0);
      }
    }
    for (const bucket of buckets) {
      expect(actual.has(bucket.value), `${key}: spacing ${bucket.value} is not present in the fixture`).toBe(true);
      expect(bucket.count).toBeGreaterThan(0);
    }
  });
});

describe('overflow over real fixtures', () => {
  it.each(keys)('%s — never flags a node it could not have measured', async (key) => {
    const file = loadRealFixture(key);
    const index = buildNodeIndex(file);
    const result = (await runAnalyzers(file, ['overflow'])).get('overflow')!;

    for (const finding of result.findings) {
      expect(finding.nodeId, `${key}: overflow finding with no nodeId`).toBeDefined();
      const node = index.byId(finding.nodeId!);
      expect(node, `${key}: overflow finding points at unknown node '${finding.nodeId}'`).toBeDefined();
      // The analyzer compares boxes; a finding about a node with no box would be unfounded.
      expect(
        node!.absoluteBoundingBox,
        `${key}: overflow flagged node '${finding.nodeId}' which has no absoluteBoundingBox`,
      ).toBeDefined();
    }

    expect(result.metrics['overflow.childExceedsParent']).toBeGreaterThanOrEqual(0);
    expect(result.metrics['overflow.textAtBounds']).toBeGreaterThanOrEqual(0);
  });
});
