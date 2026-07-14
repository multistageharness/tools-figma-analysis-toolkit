import type { Color, Paint } from '../../core/types.js';
import type { ResolvedPaint } from './types.js';

function channelToHex(value: number): string {
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(clamped * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

/** `#RRGGBB`, uppercase. Alpha is carried separately. */
export function rgbaToHex(color: Color): string {
  return `#${channelToHex(color.r)}${channelToHex(color.g)}${channelToHex(color.b)}`;
}

/**
 * Normalizes a raw paint to a {@link ResolvedPaint}. Returns undefined for
 * invisible paints and paint kinds the toolkit does not model (EMOJI, VIDEO).
 */
export function normalizePaint(paint: Paint): ResolvedPaint | undefined {
  if (paint.visible === false) return undefined;
  const paintOpacity = paint.opacity ?? 1;

  if (paint.type === 'SOLID' && paint.color) {
    return {
      kind: 'solid',
      hex: rgbaToHex(paint.color),
      alpha: round4(paint.color.a * paintOpacity),
    };
  }

  if (paint.type.startsWith('GRADIENT_')) {
    const stops = (paint.gradientStops ?? []).map((stop) => ({
      position: stop.position,
      hex: rgbaToHex(stop.color),
      alpha: round4(stop.color.a * paintOpacity),
    }));
    return { kind: 'gradient', stops };
  }

  if (paint.type === 'IMAGE' && paint.imageRef) {
    return { kind: 'image', imageRef: paint.imageRef };
  }

  return undefined;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
