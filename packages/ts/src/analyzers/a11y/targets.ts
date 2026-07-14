import type { Analyzer, AnalyzerContext, AnalyzerResult, Finding } from '../../core/analyzer.js';
import type { FigmaNode } from '../../core/types.js';
import { walk } from '../../core/walk.js';

const INTERACTIVE_NAME = /\b(button|btn|link|input|checkbox|radio|switch|tab|chip)\b/i;

export interface InteractivityVerdict {
  interactive: boolean;
  /** Which heuristic fired: 'prototype-link' or 'component-name'. */
  reason?: 'prototype-link' | 'component-name';
}

/** Shared interactivity heuristic for target-size checks. */
export function isInteractive(node: FigmaNode, ctx?: AnalyzerContext): InteractivityVerdict {
  if (node.transitionNodeID || (node.interactions ?? []).length > 0) {
    return { interactive: true, reason: 'prototype-link' };
  }
  if (node.type === 'INSTANCE') {
    const componentName = ctx?.file.components[node.componentId]?.name;
    const setName = (() => {
      const setId = ctx?.file.components[node.componentId]?.componentSetId;
      return setId ? ctx?.file.componentSets[setId]?.name : undefined;
    })();
    for (const name of [node.name, componentName, setName]) {
      if (name && INTERACTIVE_NAME.test(name)) return { interactive: true, reason: 'component-name' };
    }
  }
  return { interactive: false };
}

/**
 * Two threshold audits: text below the minimum font size, and interactive
 * elements smaller than the minimum tap target.
 */
export const targetsAnalyzer: Analyzer = {
  id: 'touch-targets',
  title: 'Font Size & Tap Targets',
  category: 'a11y',
  dependsOn: ['properties'],
  run(ctx): AnalyzerResult {
    const minFontSize = typeof ctx.options.minFontSize === 'number' ? ctx.options.minFontSize : 12;
    const minTarget = typeof ctx.options.minTarget === 'number' ? ctx.options.minTarget : 44;

    const findings: Finding[] = [];
    let smallTextCount = 0;
    let smallTargetCount = 0;
    let interactiveCount = 0;

    walk(
      ctx.file.document,
      {
        enter: (node) => {
          if (node.type === 'TEXT') {
            const size = node.style?.fontSize;
            if (size !== undefined && size < minFontSize) {
              smallTextCount += 1;
              findings.push({
                severity: 'warn',
                nodeId: node.id,
                nodePath: ctx.index.pathOf(node.id),
                message: `text '${node.name}' is ${size}px — below the ${minFontSize}px minimum`,
              });
            }
          }

          const verdict = isInteractive(node, ctx);
          if (verdict.interactive) {
            interactiveCount += 1;
            const box = node.absoluteBoundingBox;
            if (box && (box.width < minTarget || box.height < minTarget)) {
              smallTargetCount += 1;
              const why =
                verdict.reason === 'prototype-link'
                  ? 'carries a prototype link'
                  : 'is an instance of an interactive-named component';
              findings.push({
                severity: 'warn',
                nodeId: node.id,
                nodePath: ctx.index.pathOf(node.id),
                message: `interactive element '${node.name}' (${why}) is ${Math.round(box.width)}×${Math.round(
                  box.height,
                )}px — below the ${minTarget}px tap-target minimum`,
              });
            }
          }
        },
      },
      { includeHidden: false },
    );

    return {
      analyzerId: this.id,
      summary: `${smallTextCount} small text node(s), ${smallTargetCount}/${interactiveCount} interactive element(s) under ${minTarget}px`,
      metrics: {
        'a11y.smallTextCount': smallTextCount,
        'a11y.smallTargetCount': smallTargetCount,
        'a11y.interactiveCount': interactiveCount,
      },
      findings,
    };
  },
};
