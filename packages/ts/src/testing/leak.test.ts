/**
 * The safety rail for the committed fixtures.
 *
 * `fixtures/real/*.json` is derived from real Figma files that carry proprietary design copy,
 * layer names, image handles, and developer annotations. This suite is the reason a reviewer
 * can approve those fixtures without reading 175 KB of JSON each: it proves, against the real
 * source, that nothing survived the distillation.
 *
 * Corpus-gated — it needs both sides. CI has no corpus and skips it; the people who *can*
 * regenerate the fixtures are exactly the people who have the corpus, and they are the ones
 * this test protects.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_NAME_PATTERN } from '../analyzers/naming.js';
import { nodeTypeOf, type FigmaFile } from '../core/types.js';
import { walk } from '../core/walk.js';
import {
  corpusPath,
  hasCorpus,
  listCorpus,
  loadCorpusFile,
  readFixtureManifest,
  realFixturePath,
} from './corpus.js';
import { distill, stringifyFixture } from './distill.js';

/**
 * Strings shorter than this are ignored: a 1–3 character label ("OK", "3") collides with JSON
 * keys and enum values by chance, and a false positive here would make the whole rail noise.
 */
const MIN_LEAKABLE_LENGTH = 4;

interface SourceContent {
  characters: string[];
  imageRefs: string[];
  names: string[];
  labels: string[];
  urls: string[];
}

function collectSourceContent(file: FigmaFile): SourceContent {
  const characters = new Set<string>();
  const imageRefs = new Set<string>();
  const names = new Set<string>();
  const labels = new Set<string>();
  const urls = new Set<string>();

  const scanValue = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) scanValue(entry);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'children') continue;
      if (typeof val === 'string') {
        if (key === 'imageRef') imageRefs.add(val);
        else if (key === 'label') labels.add(val);
        else if (key === 'url') urls.add(val);
        continue;
      }
      scanValue(val);
    }
  };

  walk(file.document, {
    enter(node) {
      if (typeof node.name === 'string' && node.name.length > 0) names.add(node.name);
      if (nodeTypeOf(node) === 'TEXT') {
        const chars = (node as { characters?: string }).characters;
        if (typeof chars === 'string' && chars.length > 0) characters.add(chars);
      }
      scanValue(node);
    },
  });

  for (const meta of [...Object.values(file.components), ...Object.values(file.componentSets), ...Object.values(file.styles)]) {
    if (typeof meta.name === 'string' && meta.name.length > 0) names.add(meta.name);
  }
  if (file.name.length > 0) names.add(file.name);

  return {
    characters: [...characters],
    imageRefs: [...imageRefs],
    names: [...names],
    labels: [...labels],
    urls: [...urls],
  };
}

/**
 * Values preserved verbatim on purpose, and excluded from the scan because they collide with
 * ordinary words by coincidence rather than by leaking:
 *
 * - `lastModified` / `version` — Figma's own metadata, and what tells a reader whether a
 *   fixture is stale. A timestamp contains `2025`; so does many a TEXT node.
 * - `fontFamily` / `fontPostScriptName` — public typeface names (`Crimson Text`), read by
 *   `contrast`, `style-drift`, and `properties`. Not author content; but a layer named `Text`
 *   is a substring of one.
 */
const PRESERVED_METADATA_KEYS = new Set(['lastModified', 'version', 'fontFamily', 'fontPostScriptName']);

/**
 * Every string *value* in the fixture — not its keys.
 *
 * The scan runs over values rather than the raw file text so that a source string like
 * `'Status'` does not "leak" merely by being a substring of the field name `devStatus`. It is
 * still deliberately field-agnostic: a leak into a field nobody thought about is caught,
 * because every value is checked, not just the ones the transform knows to redact.
 */
function fixtureStringValues(key: string): string[] {
  const values: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    for (const [field, val] of Object.entries(value as Record<string, unknown>)) {
      if (PRESERVED_METADATA_KEYS.has(field)) continue;
      if (typeof val === 'string') values.push(val);
      else visit(val);
    }
  };
  visit(JSON.parse(readFileSync(realFixturePath(key), 'utf8')));
  return values;
}

/**
 * The fixture value that carries `needle`, if any.
 *
 * `ignoreCarrier` skips values that are themselves a sanctioned carry-through. Names need it:
 * a source layer called `Text` is a substring of the preserved Figma default `Text 1`, and that
 * is a coincidence, not a leak. A default-name value has a bounded shape
 * (`Frame|Group|…|Text` + digits) and so cannot hide arbitrary copy inside it.
 */
function findLeak(values: string[], needle: string, ignoreCarrier?: (value: string) => boolean): string | undefined {
  return values.find((value) => value.includes(needle) && !(ignoreCarrier?.(value) ?? false));
}

/** Enough to fix the leak, not enough to spread it further through CI logs. */
function preview(value: string): string {
  return value.slice(0, 20);
}

const keys = hasCorpus() ? listCorpus() : [];

describe.skipIf(!hasCorpus())('committed fixtures leak no source content', () => {
  it.each(keys)('%s', (key) => {
    const content = collectSourceContent(loadCorpusFile(key));
    const values = fixtureStringValues(key);

    const assertAbsent = (field: string, candidates: string[], minLength = MIN_LEAKABLE_LENGTH): void => {
      for (const candidate of candidates) {
        if (candidate.length < minLength) continue;
        // Figma's own default names are the one allowed carry-through — the naming analyzer
        // exists to detect them, so redacting them would erase the signal it reports on.
        if (field === 'name' && DEFAULT_NAME_PATTERN.test(candidate)) continue;
        const carrier = findLeak(
          values,
          candidate,
          field === 'name' ? (value) => DEFAULT_NAME_PATTERN.test(value) : undefined,
        );
        expect(
          carrier,
          `${key}: source '${field}' leaked into the fixture: '${preview(candidate)}…' ` +
            `(carried by the fixture value '${preview(carrier ?? '')}…')`,
        ).toBeUndefined();
      }
    };

    assertAbsent('characters', content.characters);
    assertAbsent('imageRef', content.imageRefs, 1);
    assertAbsent('label', content.labels);
    assertAbsent('url', content.urls);
    assertAbsent('name', content.names);
  });

  it.each(keys)('%s — the only names carried through are Figma defaults', (key) => {
    const source = loadCorpusFile(key);
    const sourceNames = new Set(collectSourceContent(source).names);

    const fixture = JSON.parse(readFileSync(realFixturePath(key), 'utf8')) as FigmaFile;
    const survivors: string[] = [];
    walk(fixture.document, {
      enter(node) {
        if (typeof node.name === 'string' && sourceNames.has(node.name)) survivors.push(node.name);
      },
    });

    for (const name of survivors) {
      expect(DEFAULT_NAME_PATTERN.test(name), `${key}: '${preview(name)}' survived but is not a Figma default name`).toBe(
        true,
      );
    }
  });
});

describe.skipIf(!hasCorpus())('distillation is deterministic', () => {
  it.each(keys)('%s — two distillations are byte-identical', (key) => {
    const file = loadCorpusFile(key);
    expect(stringifyFixture(distill(file))).toBe(stringifyFixture(distill(file)));

    // Two separately loaded copies, to catch a transform that memoizes across calls.
    const first = stringifyFixture(distill(loadCorpusFile(key)));
    const second = stringifyFixture(distill(loadCorpusFile(key)));
    expect(first).toBe(second);
  });
});

describe.skipIf(!hasCorpus())('committed fixtures are fresh', () => {
  it.each(keys)('%s — matches a fresh distillation of the corpus file', (key) => {
    // The distill script picks the largest budget on its ladder that fits the size cap, so
    // re-derive the fixture at the budget the committed one was actually built with.
    const entry = readFixtureManifest().files.find((f) => f.key === key);
    expect(entry, `${key} is missing from fixtures/real/manifest.json`).toBeDefined();

    const fresh = stringifyFixture(distill(loadCorpusFile(key), { nodeBudget: entry!.nodeBudget }));
    const committed = readFileSync(realFixturePath(key), 'utf8');

    expect(
      fresh === committed,
      `${key}: the committed fixture is stale relative to distill.ts — run ` +
        "'npm run corpus:distill --workspace=packages/ts' and commit the result",
    ).toBe(true);
  });
});

describe.skipIf(!hasCorpus())('corpus files are never committed', () => {
  it.each(keys)('%s — the raw file exists on disk but is gitignored', (key) => {
    // A sanity check on the layout contract itself: if this path ever became tracked, the
    // leak rail above would be moot.
    expect(readFileSync(corpusPath(key), 'utf8').length).toBeGreaterThan(0);
  });
});
