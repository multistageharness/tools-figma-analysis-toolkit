/**
 * Fixture tier — the diff engine over real Figma shapes.
 *
 * Two halves. The **self-diff** is the cheapest diff test that exists and nothing currently
 * performs it: diffing a file against itself must report nothing, and any spurious difference is a
 * bug in the engine. The **seeded mutations** then prove the converse — that the changes the README
 * calls breaking are detected, with the severity it promises.
 */
import { describe, expect, it } from 'vitest';
import { changedChannels, diffFiles } from '../diff/engine.js';
import { buildDiffReport } from '../diff/report.js';
import type { FigmaFile, FigmaNode } from '../core/types.js';
import { walk } from '../core/walk.js';
import { loadRealFixture, realFixtureKeys } from '../testing/fixtures.js';

const keys = realFixtureKeys();

function clone(file: FigmaFile): FigmaFile {
  return JSON.parse(JSON.stringify(file)) as FigmaFile;
}

describe('self-diff over real fixtures', () => {
  it.each(keys)('%s — a file diffed against itself reports no change', (key) => {
    const file = loadRealFixture(key);
    const diff = diffFiles(file, clone(file));

    // Any non-empty bucket here is a spurious-difference bug in the engine: a property whose
    // comparison is order-sensitive, or a float compared for exact equality after a round-trip.
    expect(diff.added, `${key}: self-diff invented ${diff.added.length} added node(s)`).toEqual([]);
    expect(diff.removed, `${key}: self-diff invented ${diff.removed.length} removed node(s)`).toEqual([]);
    expect(diff.modified, `${key}: self-diff invented ${diff.modified.length} modified node(s)`).toEqual([]);
    expect(
      diff.componentApiChanges,
      `${key}: self-diff invented ${diff.componentApiChanges.length} component API change(s)`,
    ).toEqual([]);
  });
});

/**
 * The variant API the engine actually compares is the one parsed from component *names*
 * (`Size=Desktop`), via the component graph — not `componentPropertyDefinitions`. None of the ten
 * real files carries a *local* COMPONENT_SET (their variant components all come from remote
 * libraries), so these mutations are seeded on a set of the same shape rather than on a fixture.
 * The engine is what is under test; the corpus supplies the surrounding real file for the node-level
 * assertions above.
 */
describe('seeded mutations are detected exactly', () => {
  const breakingFindings = (before: FigmaFile, after: FigmaFile) => {
    const diff = diffFiles(before, after);
    const report = buildDiffReport(diff, before, after, { generatedAt: '2026-07-14T00:00:00.000Z' });
    return {
      diff,
      // Exactly the predicate `cli/index.ts` uses to set its exit code.
      failings: report.results.flatMap((result) => result.findings.filter((f) => f.severity === 'fail')),
    };
  };

  it('renaming a variant property is breaking', () => {
    const before = variantSet('Size', ['Desktop', 'Tablet', 'Mobile']);
    const after = variantSet('Scale', ['Desktop', 'Tablet', 'Mobile']);

    const { diff, failings } = breakingFindings(before, after);
    expect(diff.componentApiChanges.map((change) => change.kind)).toContain('prop-renamed');
    expect(failings.length).toBeGreaterThan(0);
    expect(failings[0].message).toContain('renamed');
  });

  it('removing a variant value is breaking', () => {
    const before = variantSet('Size', ['Desktop', 'Tablet', 'Mobile']);
    const after = variantSet('Size', ['Desktop', 'Tablet']);

    const { diff, failings } = breakingFindings(before, after);
    const removal = diff.componentApiChanges.find((change) => change.kind === 'value-removed');
    expect(removal, 'the removed variant value was not detected').toBeDefined();
    expect(removal!.values).toEqual(['Mobile']);
    expect(failings.some((f) => f.message.includes("'Mobile'"))).toBe(true);
  });

  it('deleting a leaf node is reported, but is not breaking', () => {
    const before = variantSet('Size', ['Desktop', 'Tablet', 'Mobile'], true);
    const after = variantSet('Size', ['Desktop', 'Tablet', 'Mobile'], false);

    const { diff, failings } = breakingFindings(before, after);
    // The node is gone and the diff says so…
    expect(diff.removed.length).toBeGreaterThan(0);
    // …but a deleted leaf does not break a component's API, so nothing exits 1 over it.
    expect(diff.componentApiChanges).toEqual([]);
    expect(failings).toEqual([]);
  });
});

describe('a real modification is localized', () => {
  it('changing one paint reports exactly that node as modified', () => {
    const key = keys[0];
    const before = loadRealFixture(key);
    const after = clone(before);

    // Repaint the first node that has a solid fill.
    let targetId: string | undefined;
    walk(after.document, {
      enter(node) {
        if (targetId) return;
        const fill = (node.fills ?? [])[0];
        if (fill?.type === 'SOLID' && fill.color) {
          fill.color = { r: 0.01, g: 0.02, b: 0.03, a: 1 };
          targetId = node.id;
        }
      },
    });
    expect(targetId, `${key}: no solid-filled node to mutate`).toBeDefined();

    const diff = diffFiles(before, after);
    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);
    // Exactly one node changed — a diff that reported the whole subtree would mean the engine
    // propagates changes up or down the tree.
    expect(diff.modified.map((change) => change.nodeId)).toEqual([targetId]);
    expect(changedChannels).toBeTypeOf('function');
  });
});

/**
 * A COMPONENT_SET whose members are named `<prop>=<value>` — the shape Figma itself produces and
 * the one the component graph parses its variant axes from. `keepLeaf` toggles a TEXT child inside
 * the first member, so a node deletion can be seeded independently of any API change.
 */
function variantSet(prop: string, values: string[], keepLeaf = true): FigmaFile {
  const members = values.map((value, i) => ({
    id: `2:${i + 1}`,
    name: `${prop}=${value}`,
    type: 'COMPONENT',
    children: i === 0 && keepLeaf ? [{ id: '3:1', name: 'Label', type: 'TEXT', characters: 'Aaaa' }] : [],
  }));

  const set = {
    id: '2:0',
    name: 'Button',
    type: 'COMPONENT_SET',
    componentPropertyDefinitions: {
      [prop]: { type: 'VARIANT', defaultValue: values[0], variantOptions: [...values] },
    },
    children: members,
  };

  return {
    name: 'Synthetic',
    document: {
      id: '0:0',
      name: 'Doc',
      type: 'DOCUMENT',
      children: [{ id: '1:0', name: 'Page', type: 'CANVAS', children: [set] }],
    },
    components: Object.fromEntries(
      members.map((member) => [member.id, { name: member.name, componentSetId: '2:0' }]),
    ),
    componentSets: { '2:0': { name: 'Button' } },
    styles: {},
  } as unknown as FigmaFile;
}
