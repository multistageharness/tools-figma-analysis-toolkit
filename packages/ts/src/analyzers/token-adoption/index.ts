import type { Analyzer, AnalyzerResult, Finding, VariablesSidecar } from '../../core/analyzer.js';
import type { Color } from '../../core/types.js';
import { rgbaToHex } from '../properties/color.js';
import type { PropertyRecord } from '../properties/types.js';
import { scanBindings, type ChannelValue, type ScanOptions } from './scan.js';

export { scanBindings, type ChannelValue, type ScanOptions } from './scan.js';

interface VariableMatch {
  name: string;
}

function isColorValue(value: unknown): value is Color {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Color).r === 'number' &&
    typeof (value as Color).g === 'number' &&
    typeof (value as Color).b === 'number'
  );
}

/** Finds a sidecar variable whose value (any mode) exactly equals the raw value. */
export function matchVariable(value: string | number, variables: VariablesSidecar | undefined): VariableMatch | undefined {
  if (!variables) return undefined;
  for (const collection of variables.collections) {
    for (const variable of collection.variables) {
      for (const modeValue of Object.values(variable.valuesByMode)) {
        if (typeof value === 'string') {
          if (typeof modeValue === 'string' && modeValue.toUpperCase() === value.toUpperCase()) {
            return { name: variable.name };
          }
          if (isColorValue(modeValue) && rgbaToHex(modeValue) === value.toUpperCase()) {
            return { name: variable.name };
          }
        } else if (typeof modeValue === 'number' && modeValue === value) {
          return { name: variable.name };
        }
      }
    }
  }
  return undefined;
}

/**
 * Token adoption scorecard: per-channel and overall bound/raw ratios, one
 * finding per raw value (downgraded to an `info` suggestion when the value
 * exactly matches an existing sidecar variable). Payload: `ChannelValue[]`.
 */
export const tokenAdoptionAnalyzer: Analyzer = {
  id: 'token-adoption',
  title: 'Token Adoption',
  category: 'system-health',
  dependsOn: ['properties'],
  run(ctx): AnalyzerResult {
    const records = (ctx.priorResults.get('properties')?.payload ?? []) as PropertyRecord[];
    const values = scanBindings(records, ctx.index, {
      includeInstances: ctx.options.includeInstances === true,
    });

    const perChannel = new Map<string, { bound: number; total: number }>();
    let boundTotal = 0;
    for (const value of values) {
      const bucket = perChannel.get(value.channel) ?? { bound: 0, total: 0 };
      bucket.total += 1;
      if (value.bound) {
        bucket.bound += 1;
        boundTotal += 1;
      }
      perChannel.set(value.channel, bucket);
    }

    const metrics: Record<string, number> = {};
    for (const [channel, { bound, total }] of perChannel) {
      metrics[`tokenAdoption.${channel}`] = total === 0 ? 0 : round4(bound / total);
    }
    metrics['tokenAdoption.overall'] = values.length === 0 ? 0 : round4(boundTotal / values.length);

    const findings: Finding[] = [];
    for (const value of values) {
      if (value.bound) continue;
      const match = matchVariable(value.value, ctx.variables);
      if (match) {
        findings.push({
          severity: 'info',
          nodeId: value.nodeId,
          nodePath: value.nodePath,
          message: `raw ${value.channel} value '${value.value}' — bind to '${match.name}'`,
          data: { channel: value.channel, value: value.value, suggestedVariable: match.name },
        });
      } else {
        findings.push({
          severity: 'warn',
          nodeId: value.nodeId,
          nodePath: value.nodePath,
          message: `raw ${value.channel} value '${value.value}' is not bound to a style or variable`,
          data: { channel: value.channel, value: value.value },
        });
      }
    }

    return {
      analyzerId: this.id,
      summary: `${boundTotal}/${values.length} styleable values bound (${Math.round(
        (metrics['tokenAdoption.overall'] ?? 0) * 100,
      )}%)`,
      metrics,
      findings,
      payload: values,
    };
  },
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
