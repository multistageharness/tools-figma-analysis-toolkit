import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import type { FigmaNode } from '../../core/types.js';
import { walk } from '../../core/walk.js';
import { classifySizing, findFragileMixes, type SizingClass } from './constraints.js';

export { classifySizing, findFragileMixes } from './constraints.js';
export type { SizingClass, SizingClassification, FragileMix } from './constraints.js';

export interface FrameSizingCounts {
  frameId: string;
  frameName: string;
  counts: Record<SizingClass, number>;
}

function hasAutoLayout(node: FigmaNode): boolean {
  return node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL';
}

function hasTextDescendant(ctx: Parameters<Analyzer['run']>[0], nodeId: string): boolean {
  for (const descendant of ctx.index.descendantsOf(nodeId)) {
    if (descendant.type === 'TEXT') return true;
  }
  return false;
}

/**
 * Auto-layout coverage (the headline responsiveness metric), per-frame
 * sizing classification, and the fragile fixed-text-next-to-fill pattern.
 */
export const autolayoutAnalyzer: Analyzer = {
  id: 'autolayout',
  title: 'Auto-layout & Constraints',
  category: 'layout',
  dependsOn: ['properties'],
  run(ctx): AnalyzerResult {
    const findings: Finding[] = [];

    // Coverage: FRAME nodes with ≥2 children (auto-layout adds nothing to
    // single-child or leaf frames).
    let eligible = 0;
    let covered = 0;
    let fixedTextContainers = 0;
    let fragileMixes = 0;

    walk(
      ctx.file.document,
      {
        enter: (node, parent) => {
          if (node.type !== 'FRAME' && node.type !== 'COMPONENT' && node.type !== 'INSTANCE') return;
          const childCount = node.children?.length ?? 0;

          if (node.type === 'FRAME' && childCount >= 2) {
            eligible += 1;
            if (hasAutoLayout(node)) covered += 1;
          }

          const sizing = classifySizing(node, parent);
          if ((sizing.h === 'fixed' || sizing.v === 'fixed') && hasTextDescendant(ctx, node.id)) {
            fixedTextContainers += 1;
            findings.push({
              severity: 'warn',
              nodeId: node.id,
              nodePath: ctx.index.pathOf(node.id),
              message: `container '${node.name}' is fixed-size (${sizing.h}/${sizing.v}) but holds text — resize/localization break risk`,
            });
          }

          for (const mix of findFragileMixes(node)) {
            fragileMixes += 1;
            findings.push({
              severity: 'warn',
              nodeId: mix.textId,
              nodePath: ctx.index.pathOf(mix.textId),
              message: `fixed-width text next to a fill-width sibling in horizontal row '${node.name}' — text truncates while sibling grows`,
              data: mix,
            });
          }
        },
      },
      { includeHidden: false },
    );

    // Payload: sizing class counts per top-level frame (h and v both counted).
    const frames: FrameSizingCounts[] = [];
    for (const canvas of ctx.file.document.children) {
      if (canvas.type !== 'CANVAS') continue;
      for (const top of canvas.children ?? []) {
        if (top.type !== 'FRAME') continue;
        const counts: Record<SizingClass, number> = { fill: 0, hug: 0, fixed: 0 };
        walk(
          top,
          {
            enter(node, parent) {
              const sizing = classifySizing(node, parent);
              counts[sizing.h] += 1;
              counts[sizing.v] += 1;
            },
          },
          { includeHidden: false },
        );
        frames.push({ frameId: top.id, frameName: top.name, counts });
      }
    }

    const coverage = eligible === 0 ? 1 : round4(covered / eligible);
    return {
      analyzerId: this.id,
      summary: `auto-layout coverage ${Math.round(coverage * 100)}% (${covered}/${eligible} eligible frames)`,
      metrics: {
        'autolayout.coverage': coverage,
        'autolayout.fixedTextContainers': fixedTextContainers,
        'autolayout.fragileMixes': fragileMixes,
      },
      findings,
      payload: frames,
    };
  },
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
