import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import type { TextRecord } from '../text-content.js';
import { levenshtein } from './levenshtein.js';

export { levenshtein } from './levenshtein.js';

/** Interchangeable first tokens: each group maps to one canonical token. */
const SYNONYM_GROUPS: string[][] = [
  ['sign', 'log'],
  ['ok', 'okay'],
];
const CANONICAL_TOKEN = new Map<string, string>();
for (const group of SYNONYM_GROUPS) {
  for (const token of group) CANONICAL_TOKEN.set(token, group[0]);
}

const MAX_WORDS = 4;
const MAX_CHARS = 30;
const MAX_DISTANCE = 2;

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Normalized form with the first token replaced by its synonym canonical. */
function canonicalize(normalized: string): string {
  const [first, ...rest] = normalized.split(' ');
  const canonical = CANONICAL_TOKEN.get(first) ?? first;
  return [canonical, ...rest].join(' ');
}

function isCandidate(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CHARS) return false;
  return trimmed.split(/\s+/).length <= MAX_WORDS;
}

interface LabelGroup {
  /** Distinct original surface forms with one representative location each. */
  forms: Map<string, TextRecord>;
}

/**
 * Terminology-drift detection over short action labels: "Sign in" vs
 * "Log in" vs "Sign In" group together; a group with more than one surface
 * form is a consistency finding.
 */
export const copyConsistencyAnalyzer: Analyzer = {
  id: 'copy-consistency',
  title: 'Copy Consistency',
  category: 'content',
  dependsOn: ['text-content'],
  run(ctx): AnalyzerResult {
    const records = ((ctx.priorResults.get('text-content')?.payload ?? []) as TextRecord[]).filter((r) =>
      isCandidate(r.characters),
    );

    // Distinct canonical keys; union-find over them by first-token match + edit distance.
    const keys: string[] = [];
    const keyIndex = new Map<string, number>();
    const byKey = new Map<string, LabelGroup>();
    for (const record of records) {
      const surface = record.characters.trim().replace(/\s+/g, ' ');
      const key = canonicalize(normalize(surface));
      if (!keyIndex.has(key)) {
        keyIndex.set(key, keys.length);
        keys.push(key);
        byKey.set(key, { forms: new Map() });
      }
      const group = byKey.get(key)!;
      if (!group.forms.has(surface)) group.forms.set(surface, record);
    }

    const parent = keys.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const firstI = keys[i].split(' ')[0];
        const firstJ = keys[j].split(' ')[0];
        if (firstI !== firstJ) continue; // canonicalized: synonyms already share a first token
        if (levenshtein(keys[i], keys[j]) <= MAX_DISTANCE) parent[find(i)] = find(j);
      }
    }

    const merged = new Map<number, Map<string, TextRecord>>();
    for (let i = 0; i < keys.length; i++) {
      const root = find(i);
      const forms = merged.get(root) ?? new Map<string, TextRecord>();
      for (const [surface, record] of byKey.get(keys[i])!.forms) {
        if (!forms.has(surface)) forms.set(surface, record);
      }
      merged.set(root, forms);
    }

    const findings: Finding[] = [];
    for (const forms of merged.values()) {
      if (forms.size <= 1) continue;
      const list = [...forms.entries()]
        .map(([surface, record]) => `"${surface}" (${record.screen ?? '?'}: ${record.nodePath || record.nodeId})`)
        .join(', ');
      findings.push({
        severity: 'warn',
        message: `inconsistent label wording — ${forms.size} forms of the same action: ${list}`,
        data: { forms: [...forms.keys()] },
      });
    }

    return {
      analyzerId: this.id,
      summary: `${findings.length} inconsistent label group(s) across ${records.length} candidate label(s)`,
      metrics: { 'content.inconsistentLabelGroups': findings.length },
      findings,
    };
  },
};
