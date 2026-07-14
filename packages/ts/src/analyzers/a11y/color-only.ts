import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import type { FigmaNode } from '../../core/types.js';
import { nodeTypeOf } from '../../core/types.js';
import { walk } from '../../core/walk.js';
import type { ComponentGraph } from '../components/types.js';
import type { PropertyRecord } from '../properties/types.js';

const SEMANTIC_STATE = /\b(error|success|warning|hover|active|selected|disabled)\b/i;

function subtreeNodes(root: FigmaNode): FigmaNode[] {
  const nodes: FigmaNode[] = [];
  walk(root, {
    enter(node) {
      nodes.push(node);
    },
  });
  return nodes;
}

type DeltaKind = 'color' | 'structural' | 'mismatch';

function classifyPair(
  a: FigmaNode,
  b: FigmaNode,
  recordOf: (id: string) => PropertyRecord | undefined,
): DeltaKind[] {
  if (nodeTypeOf(a) !== nodeTypeOf(b)) return ['mismatch'];
  const deltas: DeltaKind[] = [];

  const ra = recordOf(a.id);
  const rb = recordOf(b.id);

  // Structural deltas: text content, size, decoration.
  if (a.type === 'TEXT' && b.type === 'TEXT' && a.characters !== b.characters) deltas.push('structural');
  const boxA = a.absoluteBoundingBox;
  const boxB = b.absoluteBoundingBox;
  if (boxA && boxB && (Math.abs(boxA.width - boxB.width) > 1 || Math.abs(boxA.height - boxB.height) > 1)) {
    deltas.push('structural');
  }
  if (ra?.typography?.decoration !== rb?.typography?.decoration) deltas.push('structural');

  // Color-channel deltas: fill/stroke/effect colors.
  const colorSig = (r: PropertyRecord | undefined): string =>
    JSON.stringify([r?.fills ?? [], r?.strokes ?? [], (r?.effects ?? []).map((e) => e.color ?? null)]);
  if (colorSig(ra) !== colorSig(rb)) deltas.push('color');

  return deltas;
}

/**
 * Detects variant states that differ from the baseline only by color —
 * invisible to colorblind users. Variants are compared pairwise by
 * structural walk position (variant subtrees are near-identical by
 * construction).
 */
export const colorOnlyAnalyzer: Analyzer = {
  id: 'color-only',
  title: 'Color-only Signaling',
  category: 'a11y',
  dependsOn: ['properties', 'components'],
  run(ctx): AnalyzerResult {
    const graph = ctx.priorResults.get('components')?.payload as ComponentGraph;
    const records = new Map(
      ((ctx.priorResults.get('properties')?.payload ?? []) as PropertyRecord[]).map((r) => [r.nodeId, r]),
    );
    const recordOf = (id: string): PropertyRecord | undefined => records.get(id);

    const findings: Finding[] = [];
    let colorOnlyStates = 0;
    let skipped = 0;

    for (const set of graph.sets) {
      if (set.remote) continue;
      const members = graph.components.filter((c) => c.setId === set.id && c.variantProps);
      const statePropOf = (m: (typeof members)[number]): string | undefined => {
        const entry = Object.entries(m.variantProps!).find(([prop]) => prop.trim().toLowerCase() === 'state');
        return entry?.[1];
      };
      if (!members.some((m) => statePropOf(m) !== undefined)) continue;

      const baseline =
        members.find((m) => statePropOf(m)?.toLowerCase() === 'default') ?? members[0];
      const baselineNode = ctx.index.byId(baseline.id);
      if (!baselineNode) continue;
      const baselineSubtree = subtreeNodes(baselineNode);

      for (const member of members) {
        if (member.id === baseline.id) continue;
        const memberNode = ctx.index.byId(member.id);
        if (!memberNode) continue;
        const memberSubtree = subtreeNodes(memberNode);

        if (memberSubtree.length !== baselineSubtree.length) {
          // Extra/missing node — a structural difference, never color-only.
          continue;
        }

        let mismatch = false;
        let hasColorDelta = false;
        let hasStructuralDelta = false;
        for (let i = 1; i < baselineSubtree.length; i++) {
          const deltas = classifyPair(baselineSubtree[i], memberSubtree[i], recordOf);
          if (deltas.includes('mismatch')) {
            mismatch = true;
            break;
          }
          if (deltas.includes('structural')) hasStructuralDelta = true;
          if (deltas.includes('color')) hasColorDelta = true;
        }
        // Root pair: compare colors/size too (skip text/type checks — roots are components).
        const rootDeltas = classifyPair(baselineSubtree[0], memberSubtree[0], recordOf);
        if (rootDeltas.includes('structural')) hasStructuralDelta = true;
        if (rootDeltas.includes('color')) hasColorDelta = true;

        if (mismatch) {
          skipped += 1;
          continue;
        }

        const stateValue = statePropOf(member) ?? '';
        if (hasColorDelta && !hasStructuralDelta && SEMANTIC_STATE.test(stateValue)) {
          colorOnlyStates += 1;
          findings.push({
            severity: 'warn',
            nodeId: member.id,
            nodePath: ctx.index.pathOf(member.id),
            message: `variant '${member.name}' of set '${set.name}' signals state '${stateValue}' by color alone — add a non-color cue (icon, text, decoration)`,
          });
        }
      }
    }

    return {
      analyzerId: this.id,
      summary: `${colorOnlyStates} color-only state variant(s), ${skipped} pair(s) skipped (structure mismatch)`,
      metrics: {
        'a11y.colorOnlyStates': colorOnlyStates,
        'a11y.colorOnlySkipped': skipped,
      },
      findings,
    };
  },
};
