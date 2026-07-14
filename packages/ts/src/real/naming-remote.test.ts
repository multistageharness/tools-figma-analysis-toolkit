/**
 * Fixture tier — F-0002 regression: `naming` must not judge components the file does not own.
 *
 * Remote components live in another file's library. They are declared in `file.components` /
 * `file.componentSets` metadata but have **no node in this file's tree** — normal Figma behavior
 * for a shared library. `naming` was the only analyzer that did not skip them (its four siblings —
 * components, reuse, variants, a11y/color-only — all guard on `remote`), which broke two things:
 *
 *   1. It emitted findings whose `nodeId` came from the *metadata* id space, so a consumer
 *      resolving `finding.nodeId` against the node index could not navigate to them.
 *   2. It counted those violations into `naming.compliance`, which feeds `score.naming` at weight
 *      0.1 — so a file's dev-readiness score fell in proportion to how much shared library it
 *      consumed. The more a team reused a library (the behavior `reuse` explicitly rewards), the
 *      worse their naming score got.
 *
 * Always on: no token, no corpus.
 */
import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../core/node-index.js';
import { loadRealFixture, realFixtureKeys, runAnalyzers } from '../testing/fixtures.js';
import { isSlashPascal } from '../analyzers/naming.js';
import type { ComponentGraph } from '../analyzers/components/types.js';

const keys = realFixtureKeys();

describe('naming over real fixtures — remote components (F-0002)', () => {
  it('the fixtures still cover the path F-0002 broke', () => {
    const withRemote = keys.filter((key) => {
      const file = loadRealFixture(key);
      return (
        Object.values(file.components).some((component) => component.remote) ||
        Object.values(file.componentSets).some((set) => set.remote)
      );
    });
    expect(
      withRemote.length,
      'no fixture declares a remote component — the F-0002 regression is no longer covered',
    ).toBeGreaterThan(0);
  });

  it.each(keys)('%s — every naming finding resolves in the node index', async (key) => {
    const file = loadRealFixture(key);
    const index = buildNodeIndex(file);
    const result = (await runAnalyzers(file, ['components', 'naming'])).get('naming')!;

    // `Finding.nodeId` means "an id resolvable via buildNodeIndex()". Before F-0002 was fixed,
    // naming also used it for component-metadata ids, which resolve to nothing in the tree.
    for (const finding of result.findings) {
      if (finding.nodeId === undefined) continue;
      expect(
        index.byId(finding.nodeId),
        `${key}: naming finding cites nodeId '${finding.nodeId}' (${finding.message}), which does not resolve in the node index`,
      ).toBeDefined();
    }
  });

  it.each(keys)('%s — no finding is scoped to a remote entity', async (key) => {
    const file = loadRealFixture(key);
    const results = await runAnalyzers(file, ['components', 'naming']);
    const graph = results.get('components')!.payload as ComponentGraph;
    const naming = results.get('naming')!;

    // Checked by id, not by name: the fixtures are redacted (every letter maps to a/A), which
    // collapses distinct names onto the same string — so a local component and a remote one can
    // easily share the name 'Aaa Aaaa'. Ids survive redaction and are unambiguous.
    const remoteIds = new Set([
      ...graph.components.filter((component) => component.remote).map((component) => component.id),
      ...graph.sets.filter((set) => set.remote).map((set) => set.id),
    ]);
    if (remoteIds.size === 0) return;

    for (const finding of naming.findings) {
      if (finding.nodeId === undefined) continue;
      expect(
        remoteIds.has(finding.nodeId),
        `${key}: naming reports against remote entity '${finding.nodeId}' (${finding.message}), which lives in another file's library`,
      ).toBe(false);
    }
  });

  it.each(keys)('%s — compliance is measured only over what the file owns', async (key) => {
    const file = loadRealFixture(key);
    const results = await runAnalyzers(file, ['components', 'naming']);
    const graph = results.get('components')!.payload as ComponentGraph;
    const naming = results.get('naming')!;

    // Recompute the metric from the file, independently of the analyzer: the entities it is
    // accountable for are its *local* components (variant members excluded — Figma names those
    // `Prop=Value`, the set carries the human name), its local component sets, and its styles.
    const judged = [
      ...graph.components.filter((component) => !component.remote && component.setId === undefined),
      ...graph.sets.filter((set) => !set.remote),
      ...Object.values(file.styles),
    ].map((entity) => entity.name);

    const violations = judged.filter((name) => !isSlashPascal(name)).length;
    const expected = judged.length === 0 ? 1 : Math.round((1 - violations / judged.length) * 10_000) / 10_000;

    expect(naming.metrics['naming.conventionViolations']).toBe(violations);
    expect(
      naming.metrics['naming.compliance'],
      `${key}: compliance is computed over a population that is not the file's own local entities`,
    ).toBeCloseTo(expected, 4);
  });
});
