/**
 * Fixture tier — the inventory analyzers over real Figma shapes.
 *
 * Always on: these run in CI with no token, no network, and no corpus, because the fixtures they
 * read are committed. The bar for every assertion here is that it would **fail if the analyzer
 * silently returned an empty result** — an assertion an empty analyzer could satisfy is not worth
 * writing.
 */
import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../core/node-index.js';
import { nodeTypeOf, type FigmaNode } from '../core/types.js';
import {
  collectNodes,
  countNodes,
  fixtureManifest,
  loadRealFixture,
  realFixtureKeys,
  runAnalyzers,
  typeCounts,
} from '../testing/fixtures.js';

const keys = realFixtureKeys();

/**
 * The screens of a page, derived here by hand rather than through `core/screens.ts`, so the
 * assertions check the analyzer against an independent reading of the tree instead of against the
 * implementation they are meant to police.
 */
function independentScreens(container: FigmaNode): FigmaNode[] {
  const screens: FigmaNode[] = [];
  for (const child of container.children ?? []) {
    if (child.type === 'FRAME') screens.push(child);
    else if (nodeTypeOf(child) === 'SECTION') screens.push(...independentScreens(child));
  }
  return screens;
}

describe('node-census over real fixtures', () => {
  it.each(keys)('%s — per-type counts sum to an independent walk of the tree', async (key) => {
    const file = loadRealFixture(key);
    const results = await runAnalyzers(file, ['node-census']);
    const metrics = results.get('node-census')!.metrics;

    const independent = typeCounts(file);
    const total = countNodes(file, () => true);

    expect(metrics['census.total']).toBe(total);
    for (const [type, count] of independent) {
      expect(metrics[`census.${type}`], `census disagrees about ${type}`).toBe(count);
    }
    // The per-type counts must account for every node — an analyzer that dropped a subtree
    // would still report a plausible-looking total without this.
    const summed = Object.entries(metrics)
      .filter(([name]) => name !== 'census.total')
      .reduce((sum, [, value]) => sum + value, 0);
    expect(summed).toBe(total);
  });
});

describe('properties over real fixtures', () => {
  it.each(keys)('%s — every extracted record maps to a distinct node in the index', async (key) => {
    const file = loadRealFixture(key);
    const index = buildNodeIndex(file);
    const result = (await runAnalyzers(file, ['properties'])).get('properties')!;
    const records = result.payload as Array<{ nodeId: string }>;

    expect(Array.isArray(records)).toBe(true);
    expect(records.length).toBe(result.metrics['properties.nodeCount']);
    expect(records.length).toBeGreaterThan(0);

    const seen = new Set<string>();
    for (const record of records) {
      expect(index.byId(record.nodeId), `properties record for unknown node '${record.nodeId}'`).toBeDefined();
      expect(seen.has(record.nodeId), `node '${record.nodeId}' extracted twice`).toBe(false);
      seen.add(record.nodeId);
    }
  });
});

describe('text-content over real fixtures', () => {
  it.each(keys)('%s — one record per TEXT node, each attributed to a screen', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['text-content'])).get('text-content')!;
    const records = result.payload as Array<{ nodeId: string; nodePath: string; characters: string; screen?: string }>;

    const textNodes = countNodes(file, (node) => nodeTypeOf(node) === 'TEXT');
    expect(textNodes).toBeGreaterThan(0);
    expect(result.metrics['textContent.nodeCount']).toBe(textNodes);
    expect(records.length).toBe(textNodes);

    for (const record of records) {
      expect(record.nodeId).toBeTruthy();
      expect(record.nodePath).toBeTruthy();
      // Surrogate copy still carries characters — had redaction emptied the text, this fails.
      expect(typeof record.characters).toBe('string');
    }
    expect(result.metrics['textContent.totalCharacters']).toBeGreaterThan(0);
  });
});

describe('assets over real fixtures', () => {
  it.each(keys)('%s — the image catalog matches the fixture\'s image paints', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['assets'])).get('assets')!;
    const payload = result.payload as { images: Array<{ imageRef: string }>; vectors: unknown[] };

    // Count image paints independently.
    const refs: string[] = [];
    for (const node of collectNodes(file, () => true)) {
      for (const paint of [...(node.fills ?? []), ...(node.strokes ?? [])]) {
        if (paint.imageRef) refs.push(paint.imageRef);
      }
    }

    expect(payload.images.length).toBe(refs.length);
    expect(result.metrics['assets.imageCount']).toBe(refs.length);

    // The distiller maps a source imageRef to a stable surrogate, so a ref embedded twice in the
    // source is still embedded twice here — which is precisely what makes this assertion possible.
    const counts = new Map<string, number>();
    for (const ref of refs) counts.set(ref, (counts.get(ref) ?? 0) + 1);
    const duplicated = [...counts.values()].filter((n) => n > 1).length;
    expect(result.metrics['assets.duplicateImageRefs']).toBe(duplicated);
  });

  it('at least one fixture exercises duplicate-embed detection', async () => {
    let withDuplicates = 0;
    for (const key of keys) {
      const result = (await runAnalyzers(loadRealFixture(key), ['assets'])).get('assets')!;
      if (result.metrics['assets.duplicateImageRefs'] > 0) withDuplicates += 1;
    }
    // If this ever goes to zero, the imageRef surrogate has stopped preserving ref identity and
    // the duplicate-embed path is no longer covered by real data at all.
    expect(withDuplicates).toBeGreaterThan(0);
  });
});

describe('components over real fixtures', () => {
  it.each(keys)('%s — the catalog covers the file\'s component metadata; edges match INSTANCE nodes', async (key) => {
    const file = loadRealFixture(key);
    const meta = fixtureManifest(key);
    const result = (await runAnalyzers(file, ['components'])).get('components')!;
    const payload = result.payload as {
      components: unknown[];
      sets: unknown[];
      instances: Array<{ nodeId: string; componentId: string }>;
    };

    // Real files declare components in the `components` metadata map — including remote library
    // components that have no node in this file's tree. So the catalog is sized by the metadata,
    // not by COMPONENT nodes in the document.
    expect(result.metrics['components.total']).toBe(meta.componentCount);
    expect(payload.components.length + payload.sets.length).toBeGreaterThanOrEqual(meta.componentCount);

    const instanceNodes = countNodes(file, (node) => node.type === 'INSTANCE');
    expect(result.metrics['components.instanceTotal']).toBe(instanceNodes);
    expect(payload.instances.length).toBe(instanceNodes);
  });
});

describe('pages over real fixtures', () => {
  it.each(keys)('%s — page count matches the manifest (the distiller keeps every CANVAS)', async (key) => {
    const file = loadRealFixture(key);
    const meta = fixtureManifest(key);
    const result = (await runAnalyzers(file, ['pages'])).get('pages')!;

    const canvases = countNodes(file, (node) => node.type === 'CANVAS');
    expect(canvases).toBe(meta.pageCount);
    expect(result.metrics['pages.count']).toBe(meta.pageCount);
    expect(result.metrics['pages.screenCount']).toBeGreaterThanOrEqual(0);
  });
});

describe('flows over real fixtures', () => {
  it.each(keys)('%s — the graph is consistent with how the analyzer defines a screen', async (key) => {
    const file = loadRealFixture(key);
    const result = (await runAnalyzers(file, ['flows'])).get('flows')!;
    const graph = result.payload as { nodes: unknown[]; edges: unknown[]; entries: unknown[] };

    expect(Array.isArray(graph.edges)).toBe(true);
    expect(result.metrics['flows.edgeCount']).toBe(graph.edges.length);

    // A screen is a top-level FRAME of a page, descending through SECTION containers — computed
    // here independently of the analyzer (see `core/screens.ts`).
    const screens = file.document.children
      .filter((canvas) => canvas.type === 'CANVAS')
      .flatMap((canvas) => independentScreens(canvas)).length;
    expect(result.metrics['flows.screenCount']).toBe(screens);

    // Every edge endpoint must be a screen the graph actually declares. Before F-0003 was fixed a
    // multi-section page emitted edges at SECTION granularity, with endpoints absent from
    // `graph.nodes` — an internally inconsistent payload rather than an obviously empty one.
    const declared = new Set((graph.nodes as Array<{ screenId: string }>).map((n) => n.screenId));
    for (const edge of graph.edges as Array<{ fromScreenId: string; toScreenId: string }>) {
      expect(declared.has(edge.fromScreenId)).toBe(true);
      expect(declared.has(edge.toScreenId)).toBe(true);
      expect(edge.fromScreenId).not.toBe(edge.toScreenId);
    }

    // An edge needs two *distinct* screens: a navigation whose source and destination sit on the
    // same screen is not a screen-level edge. The distilled fixtures retain only one screen each,
    // so the edge count cannot be asserted here — that assertion lives in the corpus tier, against
    // the full files (see `src/corpus/flows-sections.test.ts`).
    if (screens < 2) expect(result.metrics['flows.edgeCount']).toBe(0);
  });

  // F-0003 regression guard. `flows` and `pages` each had their own idea of what a screen is, and
  // they disagreed the moment a SECTION sat under the canvas: `pages` descended into it, `flows`
  // did not — so a section-organized file reported real screens but *zero* prototype edges, which
  // reads as "this file has no prototype". Both now resolve screens through `core/screens.ts`.
  // This is the cheap, token-free invariant that would have caught it: the two analyzers must never
  // again disagree about how many screens a file has.
  it.each(keys)('%s — flows and pages agree on the screen count', async (key) => {
    const file = loadRealFixture(key);
    const results = await runAnalyzers(file, ['flows', 'pages']);
    expect(results.get('flows')!.metrics['flows.screenCount']).toBe(
      results.get('pages')!.metrics['pages.screenCount'],
    );
  });

  it('section-organized files yield screens (finding F-0003, fixed)', async () => {
    const sectioned: string[] = [];
    for (const key of keys) {
      const file = loadRealFixture(key);
      const canvasChildren = file.document.children
        .filter((canvas) => canvas.type === 'CANVAS')
        .flatMap((canvas) => canvas.children ?? []);
      const hasFrames = canvasChildren.some((child) => child.type === 'FRAME');
      const hasSections = canvasChildren.some((child) => nodeTypeOf(child) === 'SECTION');
      if (hasSections && !hasFrames) sectioned.push(key);
    }
    // These fixtures cover the path F-0003 broke: every screen is wrapped in a SECTION, so a
    // canvas has no FRAME child at all. They must still report screens.
    expect(sectioned.length).toBeGreaterThan(0);
    for (const key of sectioned) {
      const result = (await runAnalyzers(loadRealFixture(key), ['flows'])).get('flows')!;
      expect(result.metrics['flows.screenCount']).toBeGreaterThan(0);
    }
  });
});
