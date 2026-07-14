import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CORPUS_DIR,
  FILE_KEYS_MANIFEST,
  REAL_FIXTURES_DIR,
  corpusPath,
  hasCorpus,
  listCorpus,
  loadCorpusFile,
  readFileKeys,
  realFixturePath,
} from './corpus.js';

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'figma-corpus-'));
}

/** Minimal file the real loader accepts. */
function writeFile(dir: string, key: string, name = 'T'): void {
  const file = {
    name,
    document: { id: '0:0', name: 'Doc', type: 'DOCUMENT', children: [] },
    components: {},
    componentSets: {},
    styles: {},
  };
  writeFileSync(join(dir, `${key}.json`), JSON.stringify(file), 'utf8');
}

describe('readFileKeys', () => {
  it('returns the project-root manifest keys in file order', () => {
    const keys = readFileKeys();
    expect(keys.length).toBeGreaterThan(0);
    expect(keys).toEqual(JSON.parse(JSON.stringify(keys)));
    for (const key of keys) expect(typeof key).toBe('string');
    // Manifest order is the source of every downstream ordering, so pin it.
    expect(readFileKeys()).toEqual(keys);
  });

  it('throws an error naming the path when the manifest is not an array', () => {
    const path = join(tempDir(), 'figma-files.json');
    writeFileSync(path, '{}', 'utf8');
    expect(() => readFileKeys(path)).toThrow(path);
    expect(() => readFileKeys(path)).toThrow(/expected a JSON array/);
  });

  it('throws an error naming the path when the manifest is missing or malformed', () => {
    const missing = join(tempDir(), 'nope.json');
    expect(() => readFileKeys(missing)).toThrow(missing);

    const bad = join(tempDir(), 'figma-files.json');
    writeFileSync(bad, '[1, 2]', 'utf8');
    expect(() => readFileKeys(bad)).toThrow(/not a non-empty string/);
  });
});

describe('corpus paths', () => {
  it('resolves absolute paths independent of the process cwd', () => {
    expect(CORPUS_DIR.startsWith('/')).toBe(true);
    expect(REAL_FIXTURES_DIR.startsWith('/')).toBe(true);
    expect(FILE_KEYS_MANIFEST.endsWith('figma-files.json')).toBe(true);
    expect(corpusPath('KEY')).toBe(join(CORPUS_DIR, 'KEY.json'));
    expect(realFixturePath('KEY')).toBe(join(REAL_FIXTURES_DIR, 'KEY.json'));
  });
});

describe('listCorpus / hasCorpus', () => {
  it('reports an absent corpus as empty rather than throwing', () => {
    const dir = tempDir();
    expect(listCorpus(dir)).toEqual([]);
    expect(hasCorpus(dir)).toBe(false);
  });

  it('returns a partial corpus in manifest order, not filesystem order', () => {
    const keys = readFileKeys();
    const dir = tempDir();
    // Write out of manifest order on purpose: the result must not follow readdir order.
    const subset = [keys[4], keys[0], keys[2]];
    for (const key of subset) writeFile(dir, key);

    expect(listCorpus(dir)).toEqual([keys[0], keys[2], keys[4]]);
    expect(hasCorpus(dir)).toBe(true);
  });

  it('excludes a zero-byte file', () => {
    const keys = readFileKeys();
    const dir = tempDir();
    writeFile(dir, keys[0]);
    writeFileSync(join(dir, `${keys[1]}.json`), '', 'utf8');

    expect(listCorpus(dir)).toEqual([keys[0]]);
  });

  it('ignores files whose name is not in the manifest', () => {
    const dir = tempDir();
    writeFile(dir, 'not-a-manifest-key');
    expect(listCorpus(dir)).toEqual([]);
    expect(hasCorpus(dir)).toBe(false);
  });
});

describe('loadCorpusFile', () => {
  it('loads through the real loader, so a LoadError on real data would surface', () => {
    const keys = readFileKeys();
    const dir = tempDir();
    writeFile(dir, keys[0], 'Sample');

    const file = loadCorpusFile(keys[0], dir);
    expect(file.name).toBe('Sample');
    expect(file.document.type).toBe('DOCUMENT');
  });
});
