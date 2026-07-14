import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import type { FigmaNode, Rect } from '../../core/types.js';
import { walk } from '../../core/walk.js';

const TEXT_EDGE_TOLERANCE = 2;
const OVERHANG_TOLERANCE = 1;

interface Overhang {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overhangOf(child: Rect, parent: Rect): Overhang {
  return {
    left: Math.max(0, parent.x - child.x),
    right: Math.max(0, child.x + child.width - (parent.x + parent.width)),
    top: Math.max(0, parent.y - child.y),
    bottom: Math.max(0, child.y + child.height - (parent.y + parent.height)),
  };
}

/**
 * Predicts clipping/truncation from bounding-box geometry: text hugging the
 * edge of its clipping ancestor, and children escaping their parent's box.
 */
export const overflowAnalyzer: Analyzer = {
  id: 'overflow',
  title: 'Overflow Risk',
  category: 'layout',
  dependsOn: ['properties'],
  run(ctx): AnalyzerResult {
    const findings: Finding[] = [];
    let textAtBounds = 0;
    let childExceedsParent = 0;

    const clippingAncestorOf = (nodeId: string): FigmaNode | undefined => {
      let parent = ctx.index.parentOf(nodeId);
      while (parent) {
        if (parent.clipsContent === true) return parent;
        parent = ctx.index.parentOf(parent.id);
      }
      return undefined;
    };

    walk(
      ctx.file.document,
      {
        enter: (node, parent) => {
          const box = node.absoluteBoundingBox;
          if (!box || !parent) return;

          // (a) TEXT at the edge of its clipping ancestor on the growth axis.
          if (node.type === 'TEXT') {
            const clipper = clippingAncestorOf(node.id);
            const clipBox = clipper?.absoluteBoundingBox;
            if (clipper && clipBox) {
              // Hug-sized text inside a fill-sized parent reflows instead of clipping.
              const hugInFill =
                node.layoutSizingHorizontal === 'HUG' && parent.layoutSizingHorizontal === 'FILL';
              const growsVertically = node.style?.textAutoResize === 'HEIGHT';
              const gap = growsVertically
                ? clipBox.y + clipBox.height - (box.y + box.height)
                : clipBox.x + clipBox.width - (box.x + box.width);
              if (!hugInFill && gap <= TEXT_EDGE_TOLERANCE) {
                textAtBounds += 1;
                findings.push({
                  severity: 'warn',
                  nodeId: node.id,
                  nodePath: ctx.index.pathOf(node.id),
                  message: `text '${node.name}' ends within ${Math.max(0, Math.round(gap))}px of clipping container '${clipper.name}' — truncation risk with real content`,
                });
              }
            }
          }

          // (b) child box exceeding the parent box (visible-by-design inside
          // non-clipping GROUPs is skipped).
          const parentBox = parent.absoluteBoundingBox;
          if (parentBox && !(parent.type === 'GROUP' && parent.clipsContent !== true)) {
            const overhang = overhangOf(box, parentBox);
            const worst = Math.max(overhang.left, overhang.right, overhang.top, overhang.bottom);
            if (worst > OVERHANG_TOLERANCE) {
              childExceedsParent += 1;
              const sides = (Object.entries(overhang) as Array<[string, number]>)
                .filter(([, px]) => px > OVERHANG_TOLERANCE)
                .map(([side, px]) => `${side} ${Math.round(px)}px`)
                .join(', ');
              findings.push({
                severity: 'warn',
                nodeId: node.id,
                nodePath: ctx.index.pathOf(node.id),
                message: `'${node.name}' overhangs its parent '${parent.name}': ${sides}`,
                data: overhang,
              });
            }
          }
        },
      },
      { includeHidden: false },
    );

    return {
      analyzerId: this.id,
      summary: `${textAtBounds} text truncation risk(s), ${childExceedsParent} child overflow(s)`,
      metrics: {
        'overflow.textAtBounds': textAtBounds,
        'overflow.childExceedsParent': childExceedsParent,
      },
      findings,
    };
  },
};
