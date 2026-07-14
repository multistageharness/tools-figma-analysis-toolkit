import type { ChannelValue } from '../token-adoption/scan.js';
import { colorDistance } from './oklch.js';

/**
 * Colors within this OKLab distance are considered near-duplicates. 0.02 is
 * roughly "indistinguishable at a glance" — e.g. #888888 vs #8A8A8A.
 */
export const COLOR_DISTANCE_THRESHOLD = 0.02;

export interface ClusterMember {
  value: string | number;
  count: number;
}

export interface Cluster {
  /** `color`, `fontSize`, `cornerRadius`, or `spacing`. */
  kind: string;
  members: ClusterMember[];
  totalCount: number;
}

/** Single-linkage clustering of hex colors via union-find (distinct values are few). */
export function clusterColors(values: ClusterMember[]): Cluster[] {
  const parent = values.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (i: number, j: number): void => {
    parent[find(i)] = find(j);
  };

  for (let i = 0; i < values.length; i++) {
    for (let j = i + 1; j < values.length; j++) {
      if (colorDistance(String(values[i].value), String(values[j].value)) <= COLOR_DISTANCE_THRESHOLD) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, ClusterMember[]>();
  for (let i = 0; i < values.length; i++) {
    const root = find(i);
    const list = groups.get(root) ?? [];
    list.push(values[i]);
    groups.set(root, list);
  }

  return [...groups.values()]
    .filter((members) => members.length >= 2)
    .map((members) => ({
      kind: 'color',
      members: [...members].sort((a, b) => b.count - a.count),
      totalCount: members.reduce((sum, m) => sum + m.count, 0),
    }));
}

/** Numeric merge threshold: max(1px, 5% of the larger value). */
export function numericThreshold(a: number, b: number): number {
  return Math.max(1, 0.05 * Math.max(Math.abs(a), Math.abs(b)));
}

/**
 * Sort + sweep-merge adjacent values within threshold — O(n log n), no
 * dependency. Only clusters with ≥2 distinct member values are returned.
 */
export function clusterNumerics(kind: string, values: ClusterMember[]): Cluster[] {
  const sorted = [...values].sort((a, b) => Number(a.value) - Number(b.value));
  const clusters: Cluster[] = [];
  let current: ClusterMember[] = [];

  const flush = (): void => {
    if (current.length >= 2) {
      clusters.push({
        kind,
        members: [...current].sort((a, b) => b.count - a.count),
        totalCount: current.reduce((sum, m) => sum + m.count, 0),
      });
    }
    current = [];
  };

  for (const member of sorted) {
    if (current.length === 0) {
      current.push(member);
      continue;
    }
    const previous = Number(current[current.length - 1].value);
    const value = Number(member.value);
    if (value - previous <= numericThreshold(previous, value)) {
      current.push(member);
    } else {
      flush();
      current.push(member);
    }
  }
  flush();

  return clusters;
}

const NUMERIC_KIND_BY_CHANNEL: Record<string, string> = {
  text: 'fontSize',
  radius: 'cornerRadius',
  spacing: 'spacing',
};

/** Groups raw channel values into near-duplicate clusters per value kind. */
export function buildClusters(channelValues: ChannelValue[]): Cluster[] {
  const colorCounts = new Map<string, number>();
  const numericCounts = new Map<string, Map<number, number>>();

  for (const cv of channelValues) {
    if ((cv.channel === 'fill' || cv.channel === 'stroke') && typeof cv.value === 'string' && cv.value.startsWith('#')) {
      const hex = cv.value.toUpperCase();
      colorCounts.set(hex, (colorCounts.get(hex) ?? 0) + 1);
    } else if (typeof cv.value === 'number') {
      const kind = NUMERIC_KIND_BY_CHANNEL[cv.channel];
      if (!kind) continue;
      const counts = numericCounts.get(kind) ?? new Map<number, number>();
      counts.set(cv.value, (counts.get(cv.value) ?? 0) + 1);
      numericCounts.set(kind, counts);
    }
  }

  const clusters: Cluster[] = clusterColors(
    [...colorCounts.entries()].map(([value, count]) => ({ value, count })),
  );
  for (const [kind, counts] of numericCounts) {
    clusters.push(...clusterNumerics(kind, [...counts.entries()].map(([value, count]) => ({ value, count }))));
  }
  return clusters;
}
