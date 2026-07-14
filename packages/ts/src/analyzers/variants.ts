import type { Analyzer, AnalyzerResult, Finding } from '../core/analyzer.js';
import type { ComponentGraph } from './components/types.js';

const EXPECTED_STATES = ['Default', 'Hover', 'Disabled'];

/**
 * Variant API hygiene per COMPONENT_SET: property-name case drift,
 * incomplete variant matrices, and missing interaction states.
 */
export const variantsAnalyzer: Analyzer = {
  id: 'variants',
  title: 'Variant Hygiene Audit',
  category: 'system-health',
  dependsOn: ['components'],
  run(ctx): AnalyzerResult {
    const graph = ctx.priorResults.get('components')?.payload as ComponentGraph;
    const findings: Finding[] = [];

    let setCount = 0;
    let inconsistentSets = 0;
    let missingStates = 0;

    for (const set of graph.sets) {
      if (set.remote) continue;
      const members = graph.components.filter((c) => c.setId === set.id && c.variantProps);
      if (members.length === 0) continue;
      setCount += 1;
      let inconsistent = false;

      // (a) property-name case drift: same name modulo case/trim, different strings.
      const propSpellings = new Map<string, Set<string>>();
      for (const member of members) {
        for (const prop of Object.keys(member.variantProps!)) {
          const normalized = prop.trim().toLowerCase();
          const spellings = propSpellings.get(normalized) ?? new Set<string>();
          spellings.add(prop);
          propSpellings.set(normalized, spellings);
        }
      }
      for (const [normalized, spellings] of propSpellings) {
        if (spellings.size > 1) {
          inconsistent = true;
          findings.push({
            severity: 'warn',
            nodeId: set.id,
            message: `set '${set.name}': property '${normalized}' is spelled inconsistently: ${[...spellings].join(' vs ')}`,
          });
        }
      }

      // (b) incomplete matrix: members missing a property other members define.
      for (const [normalized, spellings] of propSpellings) {
        const missingMembers = members.filter(
          (m) => !Object.keys(m.variantProps!).some((p) => p.trim().toLowerCase() === normalized),
        );
        if (missingMembers.length > 0 && missingMembers.length < members.length) {
          inconsistent = true;
          findings.push({
            severity: 'warn',
            nodeId: set.id,
            message:
              `set '${set.name}': ${missingMembers.length} member(s) missing property '${[...spellings][0]}': ` +
              missingMembers.map((m) => `'${m.name}'`).join(', '),
          });
        }
      }

      // (c) missing states on a state/State property.
      const stateValues = new Set<string>();
      let hasStateProp = false;
      for (const member of members) {
        for (const [prop, value] of Object.entries(member.variantProps!)) {
          if (prop.trim().toLowerCase() === 'state') {
            hasStateProp = true;
            stateValues.add(value);
          }
        }
      }
      if (hasStateProp) {
        const missing = EXPECTED_STATES.filter((s) => !stateValues.has(s));
        if (missing.length > 0) {
          missingStates += missing.length;
          findings.push({
            severity: 'info',
            nodeId: set.id,
            message: `set '${set.name}': State values missing ${missing.map((m) => `'${m}'`).join(', ')} (has: ${[...stateValues].join(', ')})`,
          });
        }
      }

      if (inconsistent) inconsistentSets += 1;
    }

    return {
      analyzerId: this.id,
      summary: `${setCount} variant set(s), ${inconsistentSets} inconsistent, ${missingStates} missing state value(s)`,
      metrics: {
        'variants.setCount': setCount,
        'variants.inconsistentSets': inconsistentSets,
        'variants.missingStates': missingStates,
      },
      findings,
    };
  },
};
