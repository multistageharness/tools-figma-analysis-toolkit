/**
 * Corpus tier — the loader and the two traversals, against real Figma files.
 *
 * Skips entirely when `packages/ts/corpus/` is empty, which is the normal state in CI and for
 * anyone without a token. Run `npm run corpus:fetch` to populate it.
 *
 * A failure here is a real finding about the toolkit, not about the file: `loadFigmaFile()`'s
 * notion of "structurally valid" was derived from two synthetic fixtures, and these are the
 * first payloads Figma actually emitted that it has ever seen. Do not soften the loader to make
 * a test pass — record the finding.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../core/node-index.js';
import { LoadError, type FigmaNode } from '../core/types.js';
import { walk } from '../core/walk.js';
import { corpusPath, hasCorpus, listCorpus, loadCorpusFile } from '../testing/corpus.js';

// Evaluated at collection time so each real file becomes its own named test.
const keys = hasCorpus() ? listCorpus() : [];

describe.skipIf(!hasCorpus())('loader over the real corpus', () => {
  it.each(keys)('loads %s without throwing', (key) => {
    const file = loadCorpusFile(key);
    expect(file.document.type).toBe('DOCUMENT');
    expect(file.name).toBeTruthy();
    expect(Array.isArray(file.document.children)).toBe(true);
  });

  it('reports a LoadError with the path and the reason for a malformed file', () => {
    // Pins the failure format the suite above relies on: a real rejection must be diagnosable.
    const error = new LoadError('/x/y.json', 'root of the file is not a JSON object');
    expect(error.message).toContain('/x/y.json');
    expect(error.message).toContain('root of the file is not a JSON object');
  });
});

describe.skipIf(!hasCorpus())('walk and buildNodeIndex agree', () => {
  it.each(keys)('%s', (key) => {
    const file = loadCorpusFile(key);
    const index = buildNodeIndex(file);

    const visited: FigmaNode[] = [];
    const ids = new Set<string>();
    walk(file.document, {
      enter(node) {
        visited.push(node);
        ids.add(node.id);
      },
    });

    // The real scale of the corpus — the number that justifies the perf budget later.
    console.info(`  ${key}: ${visited.length} nodes, ${index.size()} indexed`);

    // 1. Count agreement between the two independent traversals.
    expect(index.size()).toBe(visited.length);

    // 2. Id uniqueness. A duplicate id silently overwrites an index entry and corrupts every
    //    nodeId-keyed lookup in the toolkit; buildNodeIndex records it as a warning.
    expect(ids.size, `${key}: duplicate node ids — index warnings: ${index.warnings.slice(0, 3).join('; ')}`).toBe(
      visited.length,
    );
    expect(index.warnings).toEqual([]);

    // 3. Every parent chain terminates at the DOCUMENT root, with no cycle and no dangling link.
    for (const node of index.all()) {
      let current: FigmaNode | undefined = node;
      let hops = 0;
      while (current && current.type !== 'DOCUMENT') {
        const parentId: string | undefined = index.parentIdOf(current.id);
        expect(parentId, `${key}: node '${current.id}' has no parent link`).toBeDefined();
        const parent: FigmaNode | undefined = index.byId(parentId!);
        expect(parent, `${key}: node '${current.id}' has a dangling parent '${parentId}'`).toBeDefined();
        current = parent;
        hops += 1;
        expect(hops, `${key}: parent chain from '${node.id}' does not terminate (cycle?)`).toBeLessThan(
          visited.length,
        );
      }
      expect(current?.type, `${key}: chain from '${node.id}' ended somewhere other than DOCUMENT`).toBe('DOCUMENT');
    }
  });
});

describe.skipIf(!hasCorpus())('component references', () => {
  it.each(keys)('%s — unresolved componentIds are reported, not assumed absent', (key) => {
    const file = loadCorpusFile(key);

    let instances = 0;
    let unresolved = 0;
    let empty = 0;
    walk(file.document, {
      enter(node) {
        if (node.type !== 'INSTANCE') return;
        instances += 1;
        const componentId = node.componentId;
        if (!componentId) {
          empty += 1;
          return;
        }
        if (!(componentId in file.components)) unresolved += 1;
      },
    });

    // Instances of a shared team-library component are legitimately absent from the consuming
    // file's `components` map. That is normal Figma, not corruption — so this is a reported
    // metric, never an assertion that the count is zero.
    console.info(
      `  ${key}: ${instances} instance(s), ${unresolved} referencing a component not in this file, ${empty} with no componentId`,
    );

    expect(unresolved).toBeLessThanOrEqual(instances);
    expect(instances).toBeGreaterThanOrEqual(0);
  });
});

describe.skipIf(!hasCorpus())('the corpus is real data', () => {
  it.each(keys)('%s parses as a Figma REST payload on disk', (key) => {
    const raw = JSON.parse(readFileSync(corpusPath(key), 'utf8')) as { document?: unknown; name?: unknown };
    expect(typeof raw.name).toBe('string');
    expect(raw.document).toBeTypeOf('object');
  });
});
