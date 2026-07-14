import type { Analyzer, AnalyzerResult, Finding, VariablesSidecar } from '../../core/analyzer.js';
import type { Color } from '../../core/types.js';
import { rgbaToHex } from '../properties/color.js';
import type { ChannelValue } from '../token-adoption/scan.js';
import { buildClusters, COLOR_DISTANCE_THRESHOLD, numericThreshold, type Cluster, type ClusterMember } from './cluster.js';
import { colorDistance } from './oklch.js';

export { buildClusters, clusterColors, clusterNumerics, COLOR_DISTANCE_THRESHOLD, numericThreshold } from './cluster.js';
export type { Cluster, ClusterMember } from './cluster.js';
export * from './oklch.js';

interface TokenCandidate {
  name: string;
  value: string | number;
}

function sidecarTokens(variables: VariablesSidecar | undefined): TokenCandidate[] {
  const tokens: TokenCandidate[] = [];
  for (const collection of variables?.collections ?? []) {
    for (const variable of collection.variables) {
      for (const modeValue of Object.values(variable.valuesByMode)) {
        if (typeof modeValue === 'number') {
          tokens.push({ name: variable.name, value: modeValue });
        } else if (typeof modeValue === 'string' && /^#?[0-9a-f]{6}$/i.test(modeValue.trim())) {
          tokens.push({ name: variable.name, value: modeValue.toUpperCase() });
        } else if (
          typeof modeValue === 'object' &&
          modeValue !== null &&
          typeof (modeValue as Color).r === 'number'
        ) {
          tokens.push({ name: variable.name, value: rgbaToHex(modeValue as Color) });
        }
      }
    }
  }
  return tokens;
}

function valuesClose(a: string | number, b: string | number): boolean {
  if (typeof a === 'string' && typeof b === 'string') {
    try {
      return colorDistance(a, b) <= COLOR_DISTANCE_THRESHOLD;
    } catch {
      return false;
    }
  }
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= numericThreshold(a, b);
  }
  return false;
}

function tokenDistance(value: string | number, token: TokenCandidate): number {
  if (typeof value === 'string' && typeof token.value === 'string') {
    try {
      return colorDistance(value, token.value);
    } catch {
      return Infinity;
    }
  }
  if (typeof value === 'number' && typeof token.value === 'number') {
    return Math.abs(value - token.value);
  }
  return Infinity;
}

function nearestToken(value: string | number, tokens: TokenCandidate[]): { token: TokenCandidate; distance: number } | undefined {
  let best: { token: TokenCandidate; distance: number } | undefined;
  for (const token of tokens) {
    if (!valuesClose(value, token.value)) continue;
    const distance = tokenDistance(value, token);
    if (!best || distance < best.distance) best = { token, distance };
  }
  return best;
}

/** Elects the member with the highest usage; ties → nearest token, else smallest value. */
export function electCanonical(cluster: Cluster, tokens: TokenCandidate[]): ClusterMember {
  const maxCount = Math.max(...cluster.members.map((m) => m.count));
  const top = cluster.members.filter((m) => m.count === maxCount);
  if (top.length === 1) return top[0];

  // Ties break toward the member nearest an existing token.
  let best: { member: ClusterMember; distance: number } | undefined;
  for (const member of top) {
    const near = nearestToken(member.value, tokens);
    if (near && (!best || near.distance < best.distance)) best = { member, distance: near.distance };
  }
  if (best) return best.member;

  return [...top].sort((a, b) => String(a.value).localeCompare(String(b.value), undefined, { numeric: true }))[0];
}

/**
 * Turns near-duplicate raw-value clusters into consolidation suggestions.
 * When an existing sidecar token lies within threshold of the canonical
 * value, the token is recommended instead of the raw value.
 */
export const styleDriftAnalyzer: Analyzer = {
  id: 'style-drift',
  title: 'Style Drift Clustering',
  category: 'system-health',
  dependsOn: ['token-adoption'],
  run(ctx): AnalyzerResult {
    const channelValues = ((ctx.priorResults.get('token-adoption')?.payload ?? []) as ChannelValue[]).filter(
      (cv) => !cv.bound,
    );
    const clusters = buildClusters(channelValues);
    const tokens = sidecarTokens(ctx.variables);

    const findings: Finding[] = [];
    let consolidatableValues = 0;
    for (const cluster of clusters) {
      const canonical = electCanonical(cluster, tokens);
      const near = nearestToken(canonical.value, tokens);
      const proposed = near ? `token '${near.token.name}' (${near.token.value})` : `'${canonical.value}'`;
      const nonCanonical = cluster.members.filter((m) => m.value !== canonical.value);
      const affected = nonCanonical.reduce((sum, m) => sum + m.count, 0);
      consolidatableValues += affected;

      findings.push({
        severity: 'warn',
        message:
          `${cluster.kind} drift: ${cluster.members.map((m) => `'${m.value}'×${m.count}`).join(', ')} — ` +
          `consolidate into ${proposed} (${affected} node value(s) affected)`,
        data: { kind: cluster.kind, members: cluster.members, proposed: near?.token.name ?? canonical.value, affected },
      });
    }

    return {
      analyzerId: this.id,
      summary: `${clusters.length} near-duplicate value cluster(s), ${consolidatableValues} consolidatable value(s)`,
      metrics: {
        'styleDrift.clusterCount': clusters.length,
        'styleDrift.consolidatableValues': consolidatableValues,
      },
      findings,
      payload: clusters,
    };
  },
};
