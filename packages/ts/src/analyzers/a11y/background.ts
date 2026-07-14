/**
 * Effective background resolution for contrast checking: composes the color
 * actually behind a node from its (possibly translucent) ancestors.
 *
 * Known limit: only ancestors whose bounding box contains the node's box
 * count — overlapping siblings that happen to sit behind the node are out
 * of scope.
 */
import type { AnalyzerContext } from '../../core/analyzer.js';
import type { Paint, Rect } from '../../core/types.js';
import { rgbaToHex } from '../properties/color.js';

export type BackgroundResolution =
  | { kind: 'resolved'; hex: string; /** true when compositing fell through to an assumed white canvas */ assumedCanvas: boolean }
  | { kind: 'unverifiable'; reason: string };

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function contains(outer: Rect, inner: Rect, epsilon = 0.5): boolean {
  return (
    inner.x >= outer.x - epsilon &&
    inner.y >= outer.y - epsilon &&
    inner.x + inner.width <= outer.x + outer.width + epsilon &&
    inner.y + inner.height <= outer.y + outer.height + epsilon
  );
}

const OPAQUE = 0.999;

/**
 * Walks ancestors from the node upward, compositing visible solid fills
 * front-to-back (nearest ancestor is on top) until opacity ≥ 0.999. A
 * gradient/image fill hit before opacity is reached makes the background
 * unverifiable. Reaching the root while translucent composites over white
 * with `assumedCanvas: true`.
 */
export function resolveBackground(nodeId: string, ctx: AnalyzerContext): BackgroundResolution {
  const nodeBox = ctx.index.byId(nodeId)?.absoluteBoundingBox ?? undefined;

  // Front-to-back accumulation: acc is what the layers seen so far show.
  const acc: Rgb = { r: 0, g: 0, b: 0 };
  let accAlpha = 0;

  const addLayer = (layer: Rgb, alpha: number): void => {
    const contribution = alpha * (1 - accAlpha);
    acc.r += layer.r * contribution;
    acc.g += layer.g * contribution;
    acc.b += layer.b * contribution;
    accAlpha += contribution;
  };

  let current = ctx.index.parentOf(nodeId);
  while (current) {
    const box = current.absoluteBoundingBox ?? undefined;
    const applicable = !nodeBox || !box ? true : contains(box, nodeBox);
    if (applicable) {
      // Figma paints the fills array bottom→top; iterate top→bottom.
      const fills = [...(current.fills ?? [])].reverse();
      for (const paint of fills) {
        if (paint.visible === false) continue;
        if (paint.type === 'SOLID' && paint.color) {
          addLayer(paint.color, paint.color.a * (paint.opacity ?? 1));
          if (accAlpha >= OPAQUE) {
            return { kind: 'resolved', hex: rgbToHex(acc, accAlpha), assumedCanvas: false };
          }
        } else if (isRenderedPaint(paint)) {
          return {
            kind: 'unverifiable',
            reason: `${paint.type} fill on ancestor '${current.name}' — cannot compute a single background color`,
          };
        }
      }
      if (current.type === 'CANVAS' && current.backgroundColor) {
        addLayer(current.backgroundColor, current.backgroundColor.a);
        if (accAlpha >= OPAQUE) {
          return { kind: 'resolved', hex: rgbToHex(acc, accAlpha), assumedCanvas: false };
        }
      }
    }
    current = ctx.index.parentOf(current.id);
  }

  // Root reached while translucent: composite over white.
  addLayer({ r: 1, g: 1, b: 1 }, 1);
  return { kind: 'resolved', hex: rgbToHex(acc, accAlpha), assumedCanvas: true };
}

function isRenderedPaint(paint: Paint): boolean {
  return paint.type.startsWith('GRADIENT_') || paint.type === 'IMAGE' || paint.type === 'VIDEO';
}

function rgbToHex(acc: Rgb, alpha: number): string {
  // acc is premultiplied by alpha; at this point alpha ≈ 1.
  return rgbaToHex({ r: acc.r / alpha, g: acc.g / alpha, b: acc.b / alpha, a: 1 });
}
