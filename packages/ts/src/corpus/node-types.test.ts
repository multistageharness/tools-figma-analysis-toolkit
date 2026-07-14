/**
 * Corpus tier — what node types real Figma files actually contain, and whether the loader's
 * UNKNOWN-preservation contract holds for them.
 *
 * `KNOWN_TYPES` in `core/loader.ts` lists ten types. Everything else becomes an `UnknownNode`
 * carrying its original `rawType` and its children — the type model documents this ("children
 * are preserved so traversal never loses subtrees"), and until now nobody had ever checked the
 * claim against a file that contains such a type.
 *
 * When this suite finds unmodeled types, that is a **finding to record**, not a licence to widen
 * `KNOWN_TYPES` — modelling a new type changes analyzer behavior, which this plan puts out of
 * scope. See `.ai/agile/<plan>/findings.jsonl`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nodeTypeOf } from '../core/types.js';
import { walk } from '../core/walk.js';
import { corpusPath, hasCorpus, listCorpus, loadCorpusFile } from '../testing/corpus.js';

const keys = hasCorpus() ? listCorpus() : [];

/** The ten types `core/loader.ts` models explicitly. */
const KNOWN_TYPES = new Set([
  'DOCUMENT',
  'CANVAS',
  'FRAME',
  'GROUP',
  'TEXT',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'VECTOR',
  'RECTANGLE',
]);

interface RawNode {
  id: string;
  type: string;
  children?: RawNode[];
}

/** Indexes the raw on-disk JSON by id, so the loaded model can be compared against its source. */
function rawNodesById(key: string): Map<string, RawNode> {
  const raw = JSON.parse(readFileSync(corpusPath(key), 'utf8')) as { document: RawNode };
  const byId = new Map<string, RawNode>();
  const stack: RawNode[] = [raw.document];
  while (stack.length > 0) {
    const node = stack.pop()!;
    byId.set(node.id, node);
    for (const child of node.children ?? []) stack.push(child);
  }
  return byId;
}

describe.skipIf(!hasCorpus())('node-type census across the real corpus', () => {
  it('catalogues every type the corpus contains', () => {
    const census = new Map<string, number>();
    for (const key of keys) {
      walk(loadCorpusFile(key).document, {
        enter(node) {
          const type = nodeTypeOf(node);
          census.set(type, (census.get(type) ?? 0) + 1);
        },
      });
    }

    const sorted = [...census.entries()].sort((a, b) => b[1] - a[1]);
    console.info('\n  Real node-type census across the corpus:');
    for (const [type, count] of sorted) {
      console.info(`    ${type.padEnd(20)} ${String(count).padStart(6)}  ${KNOWN_TYPES.has(type) ? '' : '← not in KNOWN_TYPES'}`);
    }

    const unmodeled = sorted.filter(([type]) => !KNOWN_TYPES.has(type)).map(([type]) => type);
    console.info(
      unmodeled.length > 0
        ? `\n  ${unmodeled.length} unmodeled type(s): ${unmodeled.join(', ')} — loaded as UNKNOWN (see findings.jsonl)\n`
        : '\n  Every type in the corpus is modeled by the loader.\n',
    );

    // Guard against a vacuous pass: if the census were empty or trivial, every assertion below
    // would hold for the wrong reason.
    expect(census.size).toBeGreaterThan(2);
    expect(census.get('DOCUMENT')).toBe(keys.length);
  });
});

describe.skipIf(!hasCorpus())('UNKNOWN nodes preserve their source', () => {
  it.each(keys)('%s — rawType is intact and no subtree is dropped', (key) => {
    const file = loadCorpusFile(key);
    const source = rawNodesById(key);

    let unknownCount = 0;
    walk(file.document, {
      enter(node) {
        if (node.type !== 'UNKNOWN') return;
        unknownCount += 1;

        const raw = source.get(node.id);
        expect(raw, `${key}: loaded node '${node.id}' is not in the source file`).toBeDefined();

        // rawType must be the source's own type string, not the placeholder.
        expect(node.rawType, `${key}: node '${node.id}' lost its rawType`).toBe(raw!.type);
        expect(node.rawType).not.toBe('UNKNOWN');
        expect(KNOWN_TYPES.has(node.rawType)).toBe(false);

        // Children are preserved — an unmodeled type must not swallow its subtree.
        const sourceChildren = raw!.children?.length ?? 0;
        const loadedChildren = node.children?.length ?? 0;
        expect(
          loadedChildren,
          `${key}: UNKNOWN node '${node.id}' (${node.rawType}) dropped children: ${sourceChildren} → ${loadedChildren}`,
        ).toBe(sourceChildren);
      },
    });

    console.info(`  ${key}: ${unknownCount} UNKNOWN node(s)`);
  });

  it.each(keys)('%s — walk reaches descendants of UNKNOWN nodes', (key) => {
    const file = loadCorpusFile(key);

    const visited = new Set<string>();
    walk(file.document, {
      enter(node) {
        visited.add(node.id);
      },
    });

    // Every child of every UNKNOWN node must have been visited: a subtree under an unmodeled
    // type is not invisible to the analyzers.
    let checked = 0;
    walk(file.document, {
      enter(node) {
        if (node.type !== 'UNKNOWN') return;
        for (const child of node.children ?? []) {
          expect(
            visited.has(child.id),
            `${key}: walk did not reach '${child.id}', a child of UNKNOWN node '${node.id}'`,
          ).toBe(true);
          checked += 1;
        }
      },
    });
    expect(checked).toBeGreaterThanOrEqual(0);
  });
});
