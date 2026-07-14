import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import { selectByType } from '../../core/select.js';
import { parseHex } from '../style-drift/oklch.js';
import { rgbaToHex } from '../properties/color.js';
import type { PropertyRecord } from '../properties/types.js';
import { resolveBackground } from './background.js';

export { resolveBackground, type BackgroundResolution } from './background.js';

function channelLuminance(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** WCAG 2.1 relative luminance of an sRGB hex color. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** WCAG contrast ratio `(L1 + 0.05) / (L2 + 0.05)`, order-independent. */
export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/** Composites a translucent foreground hex onto a background hex. */
export function compositeOver(fgHex: string, alpha: number, bgHex: string): string {
  const fg = parseHex(fgHex);
  const bg = parseHex(bgHex);
  return rgbaToHex({
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  });
}

/** Large text per WCAG: ≥24px, or ≥18.66px at weight ≥700. */
export function isLargeText(size: number | undefined, weight: number | undefined): boolean {
  if (size === undefined) return false;
  return size >= 24 || (size >= 18.66 && (weight ?? 400) >= 700);
}

const AA = { normal: 4.5, large: 3.0 };
const AAA = { normal: 7.0, large: 4.5 };

/**
 * WCAG 2.1 contrast audit over every visible text node: resolves the
 * effective background, composites translucent text fills, grades AA/AAA.
 */
export const contrastAnalyzer: Analyzer = {
  id: 'contrast',
  title: 'WCAG Contrast',
  category: 'a11y',
  dependsOn: ['properties'],
  run(ctx): AnalyzerResult {
    const records = new Map(
      ((ctx.priorResults.get('properties')?.payload ?? []) as PropertyRecord[]).map((r) => [r.nodeId, r]),
    );
    const findings: Finding[] = [];
    let checked = 0;
    let aaPasses = 0;
    let unverifiable = 0;

    for (const text of selectByType(ctx.file.document, 'TEXT', { includeHidden: false })) {
      const record = records.get(text.id);
      const fill = record?.fills.find((f) => f.kind === 'solid');
      if (!fill || fill.kind !== 'solid') continue;

      const background = resolveBackground(text.id, ctx);
      if (background.kind === 'unverifiable') {
        unverifiable += 1;
        findings.push({
          severity: 'info',
          nodeId: text.id,
          nodePath: ctx.index.pathOf(text.id),
          message: `contrast unverifiable: ${background.reason}`,
        });
        continue;
      }

      const fgHex = fill.alpha < 1 ? compositeOver(fill.hex, fill.alpha, background.hex) : fill.hex;
      const ratio = contrastRatio(fgHex, background.hex);
      const large = isLargeText(record?.typography?.size, record?.typography?.weightInferred);
      const aaThreshold = large ? AA.large : AA.normal;
      const aaaThreshold = large ? AAA.large : AAA.normal;

      checked += 1;
      const ratioText = `${fgHex} on ${background.hex} = ${ratio.toFixed(2)}:1${large ? ' (large text)' : ''}`;
      if (ratio < aaThreshold) {
        findings.push({
          severity: 'fail',
          nodeId: text.id,
          nodePath: ctx.index.pathOf(text.id),
          message: `below WCAG AA: ${ratioText}, needs ${aaThreshold}:1`,
        });
      } else {
        aaPasses += 1;
        if (ratio < aaaThreshold) {
          findings.push({
            severity: 'warn',
            nodeId: text.id,
            nodePath: ctx.index.pathOf(text.id),
            message: `passes AA but not AAA: ${ratioText}, AAA needs ${aaaThreshold}:1`,
          });
        }
      }
    }

    return {
      analyzerId: this.id,
      summary: `${aaPasses}/${checked} text node(s) pass WCAG AA, ${unverifiable} unverifiable`,
      metrics: {
        'contrast.aaPassRatio': checked === 0 ? 1 : round4(aaPasses / checked),
        'contrast.checkedCount': checked,
        'contrast.unverifiable': unverifiable,
      },
      findings,
    };
  },
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
