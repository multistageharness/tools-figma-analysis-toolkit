import { describe, expect, it } from 'vitest';
import type { ChannelValue } from '../token-adoption/scan.js';
import { buildClusters, clusterColors, clusterNumerics } from './cluster.js';
import { colorDistance } from './oklch.js';

describe('oklch colorDistance', () => {
  it('rates near-identical grays as close and red/gray as far', () => {
    expect(colorDistance('#888888', '#8A8A8A')).toBeLessThan(0.02);
    expect(colorDistance('#888888', '#FF0000')).toBeGreaterThan(0.02);
  });
});

describe('clusterColors', () => {
  it('clusters #888888 with #8A8A8A but not #FF0000', () => {
    const clusters = clusterColors([
      { value: '#888888', count: 5 },
      { value: '#8A8A8A', count: 2 },
      { value: '#FF0000', count: 3 },
    ]);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].members.map((m) => m.value).sort()).toEqual(['#888888', '#8A8A8A']);
    expect(clusters[0].totalCount).toBe(7);
  });

  it('excludes single-value clusters', () => {
    expect(clusterColors([{ value: '#888888', count: 5 }])).toEqual([]);
    expect(
      clusterColors([
        { value: '#000000', count: 1 },
        { value: '#FF0000', count: 1 },
      ]),
    ).toEqual([]);
  });
});

describe('clusterNumerics', () => {
  it('merges 15/16/17 into one cluster at the 5% threshold', () => {
    const clusters = clusterNumerics('fontSize', [
      { value: 15, count: 1 },
      { value: 16, count: 10 },
      { value: 17, count: 2 },
    ]);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].members.map((m) => m.value)).toEqual([16, 17, 15]);
    expect(clusters[0].totalCount).toBe(13);
  });

  it('keeps clearly distinct values apart and drops singletons', () => {
    const clusters = clusterNumerics('cornerRadius', [
      { value: 4, count: 3 },
      { value: 8, count: 5 },
      { value: 24, count: 1 },
    ]);
    expect(clusters).toEqual([]);
  });
});

describe('buildClusters', () => {
  it('groups channel values into color and numeric clusters', () => {
    const cv = (channel: ChannelValue['channel'], value: string | number): ChannelValue => ({
      nodeId: 'n',
      nodePath: 'p',
      channel,
      value,
      bound: false,
    });
    const clusters = buildClusters([
      cv('fill', '#888888'),
      cv('fill', '#888888'),
      cv('stroke', '#8A8A8A'),
      cv('text', 15),
      cv('text', 16),
      cv('radius', 8),
      cv('spacing', 12),
    ]);
    const kinds = clusters.map((c) => c.kind).sort();
    expect(kinds).toEqual(['color', 'fontSize']);
    const color = clusters.find((c) => c.kind === 'color')!;
    expect(color.members.find((m) => m.value === '#888888')!.count).toBe(2);
  });
});
