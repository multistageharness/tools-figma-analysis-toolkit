/**
 * Fixture tier — the content analyzers over real Figma shapes.
 *
 * These two are the analyzers most affected by distillation, because they read copy *content* —
 * exactly what redaction replaces. Their assertions therefore do double duty: they test the
 * analyzers, and they measure whether the surrogate text preserved enough signal to be worth
 * analyzing at all. If `copy-consistency` can say nothing about a distilled fixture, the redaction
 * is too aggressive and `redactText()` needs revisiting.
 */
import { describe, expect, it } from 'vitest';
import { nodeTypeOf } from '../core/types.js';
import { collectNodes, loadRealFixture, realFixtureKeys, runAnalyzers } from '../testing/fixtures.js';

const keys = realFixtureKeys();

/** The candidate-label window `copy-consistency` clusters within (copy-consistency.ts:18-19). */
const MAX_WORDS = 4;
const MAX_CHARS = 30;

function candidateLabels(key: string): number {
  return collectNodes(loadRealFixture(key), (node) => {
    if (nodeTypeOf(node) !== 'TEXT') return false;
    const characters = (node as { characters?: string }).characters ?? '';
    const normalized = characters.trim().replace(/\s+/g, ' ');
    return normalized.length > 0 && normalized.length <= MAX_CHARS && normalized.split(' ').length <= MAX_WORDS;
  }).length;
}

describe('copy-consistency over real fixtures', () => {
  it.each(keys)('%s — the analyzer has candidate labels to work with', async (key) => {
    const result = (await runAnalyzers(loadRealFixture(key), ['copy-consistency'])).get('copy-consistency')!;

    // Surrogate text preserves word count and per-word length, so short action labels stay short
    // and near-duplicate *shapes* survive redaction even though the words do not. This is the
    // assertion that proves it: if redaction ever collapses or lengthens the copy such that no
    // label lands in the clustering window, the analyzer goes silent on every fixture and this
    // fails.
    const candidates = candidateLabels(key);
    expect(candidates, `${key}: redaction left no short labels for copy-consistency to cluster`).toBeGreaterThan(0);
    expect(result.summary).toContain(`${candidates} candidate label`);

    // Not a specific cluster count: the clusters are an artifact of the surrogate alphabet (which
    // maps every 4-letter word to `aaaa`), not of the real copy. Asserting one would be asserting
    // a property of the redaction, not of the analyzer.
    expect(result.metrics['content.inconsistentLabelGroups']).toBeGreaterThanOrEqual(0);
    expect(result.error).toBeUndefined();
  });
});

describe('placeholders over real fixtures', () => {
  it.each(keys)('%s — reports zero, and that zero is correct', async (key) => {
    const result = (await runAnalyzers(loadRealFixture(key), ['placeholders'])).get('placeholders')!;

    // `placeholders` looks for real strings — `Lorem ipsum`, `TODO`, `xxx`, `Untitled`. None of
    // them can survive `redactText()`, which maps every letter to `a`/`A` by construction. So a
    // zero here is *not* evidence the analyzer works; it is evidence the redaction worked.
    //
    // This is a known, accepted limitation of the distillation strategy (finding F-0004), not a
    // bug to chase. Real placeholder coverage lives in the synthetic-fixture unit test
    // (`src/analyzers/content/placeholders.test.ts`), which is the right home for it: it can put
    // an actual `Lorem ipsum` in the tree.
    expect(result.metrics['content.placeholderCount']).toBe(0);
    expect(result.findings).toEqual([]);
    expect(result.error).toBeUndefined();
  });

  it('the fixtures genuinely contain no placeholder strings to find', () => {
    // Guards the reasoning above: the zero must come from redaction having removed the words, not
    // from the analyzer having gone silent. If a surrogate ever *did* spell a placeholder token,
    // the assertion above would be masking a real finding.
    const tokens = [/lorem/i, /ipsum/i, /todo/i, /untitled/i, /placeholder/i, /\bxxx\b/i];
    for (const key of keys) {
      for (const node of collectNodes(loadRealFixture(key), (n) => nodeTypeOf(n) === 'TEXT')) {
        const characters = (node as { characters?: string }).characters ?? '';
        for (const token of tokens) {
          expect(token.test(characters), `${key}: fixture text '${characters}' matches ${token}`).toBe(false);
        }
      }
    }
  });
});
