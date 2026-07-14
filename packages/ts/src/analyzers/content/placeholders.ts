import type { Analyzer, AnalyzerResult, Finding } from '../../core/analyzer.js';
import { DEFAULT_NAME_PATTERN } from '../naming.js';
import type { TextRecord } from '../text-content.js';

const WORDLIST: RegExp[] = [
  /lorem ipsum|dolor sit/i,
  /\b(TODO|TBD|FIXME|XXX)\b/i,
  /placeholder|asdf|qwerty|test test/i,
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Unfinished-copy detection over the text inventory: placeholder wordlists
 * (extendable via `ctx.options.placeholderWords`), default layer names
 * leaking into visible text, and empty text nodes.
 */
export const placeholdersAnalyzer: Analyzer = {
  id: 'placeholders',
  title: 'Placeholder Copy Scan',
  category: 'content',
  dependsOn: ['text-content'],
  run(ctx): AnalyzerResult {
    const records = (ctx.priorResults.get('text-content')?.payload ?? []) as TextRecord[];
    const extraWords = Array.isArray(ctx.options.placeholderWords)
      ? (ctx.options.placeholderWords as string[]).map((w) => new RegExp(escapeRegExp(w), 'i'))
      : [];
    const wordlist = [...WORDLIST, ...extraWords];

    const findings: Finding[] = [];
    const flag = (record: TextRecord, why: string): void => {
      findings.push({
        severity: 'warn',
        nodeId: record.nodeId,
        nodePath: record.nodePath,
        message: `${why} on screen '${record.screen ?? '(none)'}': "${record.characters.slice(0, 60)}"`,
        data: { screen: record.screen, characters: record.characters },
      });
    };

    for (const record of records) {
      const text = record.characters;
      if (text.trim().length === 0) {
        flag(record, 'empty text node');
        continue;
      }
      const hit = wordlist.find((pattern) => pattern.test(text));
      if (hit) {
        flag(record, 'placeholder copy');
        continue;
      }
      if (DEFAULT_NAME_PATTERN.test(text.trim())) {
        flag(record, 'default layer name leaked into visible text');
      }
    }

    return {
      analyzerId: this.id,
      summary: `${findings.length} placeholder/unfinished text node(s)`,
      metrics: { 'content.placeholderCount': findings.length },
      findings,
    };
  },
};
