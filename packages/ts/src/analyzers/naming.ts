import type { Analyzer, AnalyzerResult, Finding } from '../core/analyzer.js';
import { walk } from '../core/walk.js';
import type { ComponentGraph } from './components/types.js';

/** Figma's auto-generated layer names: `Frame 427`, `Rectangle 12`, … */
export const DEFAULT_NAME_PATTERN =
  /^(Frame|Group|Rectangle|Ellipse|Line|Polygon|Star|Vector|Component|Text|Slice|Section|Image)\s+\d+$/;

export type NamingConfig = { pattern: 'slash-pascal' | RegExp };

const PASCAL_SEGMENT = /^[A-Z][A-Za-z0-9]*$/;

/** Default convention: `Segment/Segment/Leaf` with PascalCase segments. */
export function isSlashPascal(name: string): boolean {
  const segments = name.split('/');
  return segments.length > 0 && segments.every((s) => PASCAL_SEGMENT.test(s.trim()));
}

function checkConvention(name: string, config: NamingConfig): boolean {
  if (config.pattern === 'slash-pascal') return isSlashPascal(name);
  return config.pattern.test(name);
}

/**
 * Default-name detection over all nodes plus naming-convention checks for
 * components, styles, and variables (config via `ctx.options.namingConfig`).
 */
export const namingAnalyzer: Analyzer = {
  id: 'naming',
  title: 'Naming Convention Audit',
  category: 'system-health',
  dependsOn: ['components'],
  run(ctx): AnalyzerResult {
    const config = (ctx.options.namingConfig as NamingConfig | undefined) ?? { pattern: 'slash-pascal' };
    const findings: Finding[] = [];

    let defaultNameCount = 0;
    walk(ctx.file.document, {
      enter(node) {
        if (node.type === 'DOCUMENT' || node.type === 'CANVAS') return;
        if (DEFAULT_NAME_PATTERN.test(node.name)) {
          defaultNameCount += 1;
          findings.push({
            severity: 'warn',
            nodeId: node.id,
            nodePath: ctx.index.pathOf(node.id),
            message: `default layer name '${node.name}' — rename before handoff`,
          });
        }
      },
    });

    const expected = config.pattern === 'slash-pascal' ? 'Segment/Segment/Leaf with PascalCase segments' : String(config.pattern);
    let checked = 0;
    let conventionViolations = 0;
    const checkName = (kind: string, name: string, nodeId?: string): void => {
      checked += 1;
      if (!checkConvention(name, config)) {
        conventionViolations += 1;
        findings.push({
          severity: 'warn',
          nodeId,
          message: `${kind} name '${name}' violates the naming convention (expected ${expected})`,
        });
      }
    };

    const graph = ctx.priorResults.get('components')?.payload as ComponentGraph;
    for (const component of graph.components) {
      // Remote components live in another file's library: their names are not
      // this file's to fix, and they have no node in this file's tree, so a
      // finding against one would carry an unresolvable nodeId. Matches the
      // guards in components, reuse, variants and a11y/color-only.
      if (component.remote) continue;
      // Variant members are named `Prop=Value` by Figma — the set carries the human name.
      if (component.setId !== undefined) continue;
      checkName('component', component.name, component.id);
    }
    for (const set of graph.sets) {
      if (set.remote) continue;
      checkName('component set', set.name, set.id);
    }
    for (const style of Object.values(ctx.file.styles)) checkName('style', style.name);
    for (const collection of ctx.variables?.collections ?? []) {
      for (const variable of collection.variables) checkName('variable', variable.name);
    }

    return {
      analyzerId: this.id,
      summary: `${defaultNameCount} default layer name(s), ${conventionViolations}/${checked} convention violation(s)`,
      metrics: {
        'naming.defaultNameCount': defaultNameCount,
        'naming.conventionViolations': conventionViolations,
        'naming.compliance': checked === 0 ? 1 : round4(1 - conventionViolations / checked),
      },
      findings,
    };
  },
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
