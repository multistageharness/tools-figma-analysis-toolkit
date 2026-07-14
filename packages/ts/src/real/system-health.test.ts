/**
 * Fixture tier — the design-system-health analyzers over real Figma shapes.
 *
 * Ratio metrics are the theme here: every one of them is a division, and real files supply the
 * degenerate denominators (zero components, zero styleable values, zero variant sets) that
 * synthetic fixtures never do. A `NaN` ratio would sail straight through into the composite
 * score, so each is pinned to a finite value in `[0, 1]`.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_NAME_PATTERN } from '../analyzers/naming.js';
import { nodeTypeOf } from '../core/types.js';
import {
  collectNodes,
  countNodes,
  fixtureManifest,
  loadRealFixture,
  realFixtureKeys,
  runAnalyzers,
  sourceHasType,
} from '../testing/fixtures.js';

const keys = realFixtureKeys();

const RATIO_METRICS = [
  'tokenAdoption.overall',
  'tokenAdoption.fill',
  'tokenAdoption.stroke',
  'tokenAdoption.text',
  'tokenAdoption.spacing',
  'naming.compliance',
  'reuse.ratio',
];

describe('every ratio metric is finite and within [0, 1] on real data', () => {
  it.each(keys)('%s', async (key) => {
    const results = await runAnalyzers(loadRealFixture(key));
    const metrics = Object.fromEntries([...results.values()].flatMap((r) => Object.entries(r.metrics)));

    for (const name of RATIO_METRICS) {
      const value = metrics[name];
      expect(value, `${key}: ${name} is missing`).toBeDefined();
      expect(Number.isFinite(value), `${key}: ${name} is not finite (${value})`).toBe(true);
      expect(value, `${key}: ${name} = ${value} is outside [0, 1]`).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });
});

describe('token-adoption over real fixtures', () => {
  it.each(keys)('%s — bound and raw values account for every styleable value', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['token-adoption'])).get('token-adoption')!;
    const records = result.payload as Array<{ bound: boolean }>;

    expect(Array.isArray(records)).toBe(true);
    const bound = records.filter((r) => r.bound).length;
    const raw = records.length - bound;
    expect(bound + raw).toBe(records.length);

    // The overall ratio is exactly bound / total — not an independently drifting number.
    const expected = records.length === 0 ? 0 : bound / records.length;
    expect(result.metrics['tokenAdoption.overall']).toBeCloseTo(expected, 4);
  });
});

describe('naming over real fixtures', () => {
  it.each(keys)('%s — the default-name count matches an independent scan', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['naming'])).get('naming')!;

    // The distiller deliberately preserves Figma's auto-generated names verbatim, because this
    // analyzer exists to detect exactly them. Counting them independently is the end-to-end proof
    // that the redaction's carve-out survived distillation.
    const defaults = collectNodes(
      file,
      (node) =>
        node.type !== 'DOCUMENT' && node.type !== 'CANVAS' && DEFAULT_NAME_PATTERN.test(node.name),
    ).length;

    expect(result.metrics['naming.defaultNameCount']).toBe(defaults);
  });

  it('the default-name carve-out is exercised by at least one fixture', async () => {
    let withDefaults = 0;
    for (const key of keys) {
      const result = (await runAnalyzers(loadRealFixture(key), ['naming'])).get('naming')!;
      if (result.metrics['naming.defaultNameCount'] > 0) withDefaults += 1;
    }
    // If this hits zero, `redactName()` has stopped passing Figma defaults through and the
    // analyzer's whole reason for existing is no longer covered by real data.
    expect(withDefaults).toBeGreaterThan(0);
  });
});

describe('style-drift over real fixtures', () => {
  it.each(keys)('%s — clusters are non-negative and consistent with their payload', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['style-drift'])).get('style-drift')!;
    const clusters = result.payload as Array<{ kind: string; members: unknown[]; totalCount: number }>;

    expect(result.metrics['styleDrift.clusterCount']).toBe(clusters.length);
    expect(result.metrics['styleDrift.consolidatableValues']).toBeGreaterThanOrEqual(0);
    // Paints and geometry pass through distillation untouched, so drift clustering sees exactly
    // the numbers the real file had — this is the fixtures' strongest coverage. A "cluster" of
    // one is a contradiction in terms: near-duplicates need at least two members.
    for (const cluster of clusters) {
      expect(cluster.members.length, `${key}: ${cluster.kind} cluster has fewer than 2 members`).toBeGreaterThan(1);
      expect(cluster.totalCount).toBeGreaterThanOrEqual(cluster.members.length);
    }
  });
});

describe('reuse over real fixtures', () => {
  it.each(keys)('%s — instance counts agree with the tree', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['reuse'])).get('reuse')!;

    const instances = countNodes(file, (node) => node.type === 'INSTANCE');
    expect(result.metrics['reuse.instanceCount']).toBe(instances);
    expect(Number.isFinite(result.metrics['reuse.avgInstancesPerComponent'])).toBe(true);
  });
});

describe('variants over real fixtures', () => {
  it.each(keys)('%s — the variant table reflects the file\'s component sets', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['variants'])).get('variants')!;
    const meta = fixtureManifest(key);

    const localSets = countNodes(file, (node) => nodeTypeOf(node) === 'COMPONENT_SET');
    expect(result.metrics['variants.setCount']).toBeLessThanOrEqual(localSets + meta.componentSetCount);

    if (localSets === 0 && meta.componentSetCount === 0) {
      // No sets to reason about: an empty result on empty input is correct, and pinning it is
      // what keeps a future regression (a phantom set) visible.
      expect(result.metrics['variants.setCount']).toBe(0);
      expect(result.metrics['variants.inconsistentSets']).toBe(0);
    }
    expect(sourceHasType(key, 'DOCUMENT')).toBe(true);
  });
});
