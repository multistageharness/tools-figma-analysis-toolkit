import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import type { PropertyRecord } from '../properties/types.js';

/**
 * Histogram of spacing values (itemSpacing + paddings of auto-layout
 * frames) and conformance to the spacing grid (`ctx.options.gridBase`,
 * default 4). Payload: `{ value, count }[]`.
 */
export const spacingAnalyzer: Analyzer = {
  id: 'spacing',
  title: 'Spacing Histogram',
  category: 'layout',
  dependsOn: ['properties'],
  run(ctx): AnalyzerResult {
    const gridBase = typeof ctx.options.gridBase === 'number' && ctx.options.gridBase > 0 ? ctx.options.gridBase : 4;
    const records = (ctx.priorResults.get('properties')?.payload ?? []) as PropertyRecord[];

    const histogram = new Map<number, number>();
    const add = (value: number): void => {
      histogram.set(value, (histogram.get(value) ?? 0) + 1);
    };

    for (const record of records) {
      if (record.layout.mode !== 'HORIZONTAL' && record.layout.mode !== 'VERTICAL') continue;
      if (record.layout.itemSpacing !== undefined) add(record.layout.itemSpacing);
      if (record.layout.padding) {
        add(record.layout.padding.left);
        add(record.layout.padding.right);
        add(record.layout.padding.top);
        add(record.layout.padding.bottom);
      }
    }

    const findings: Finding[] = [];
    let total = 0;
    let onGrid = 0;
    for (const [value, count] of histogram) {
      total += count;
      // 0 always conforms.
      if (value % gridBase === 0) {
        onGrid += count;
      } else {
        const nearest = Math.round(value / gridBase) * gridBase;
        findings.push({
          severity: 'warn',
          message: `${value}px used ${count}× — off the ${gridBase}px grid, nearest grid value ${nearest}`,
          data: { value, count, nearest, gridBase },
        });
      }
    }

    const sorted = [...histogram.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([value, count]) => ({ value, count }));

    return {
      analyzerId: this.id,
      summary: `${histogram.size} distinct spacing value(s), ${total === 0 ? 100 : Math.round((onGrid / total) * 100)}% on the ${gridBase}px grid`,
      metrics: {
        'spacing.onGridRatio': total === 0 ? 1 : round4(onGrid / total),
        'spacing.distinctValues': histogram.size,
      },
      findings,
      payload: sorted,
    };
  },
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
