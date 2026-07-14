import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadFigmaFile } from './loader.js';
import { LoadError } from './types.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));

function tmpFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'figma-insight-'));
  const filePath = join(dir, 'file.json');
  writeFileSync(filePath, content, 'utf8');
  return filePath;
}

describe('loadFigmaFile', () => {
  it('loads the sample fixture into a typed FigmaFile', () => {
    const file = loadFigmaFile(FIXTURE);
    expect(file.name).toBe('Sample App');
    expect(file.lastModified).toBe('2026-07-01T12:00:00Z');
    expect(file.document.type).toBe('DOCUMENT');
    expect(file.document.children).toHaveLength(2);
    expect(Object.keys(file.components)).toEqual(['2:2', '2:4']);
    expect(Object.keys(file.componentSets)).toEqual(['2:1']);
    expect(file.styles['S:heading'].styleType).toBe('TEXT');
  });

  // ELLIPSE, LINE, BOOLEAN_OPERATION and SECTION are types real Figma files routinely carry, and
  // are now modelled explicitly (finding F-0001) rather than falling through to UnknownNode.
  it('models the node types real files actually carry', () => {
    const file = loadFigmaFile(FIXTURE);
    const home = file.document.children[0].children?.find((n) => n.name === 'Home');
    const blob = home?.children?.find((n) => n.name === 'Blob');
    expect(blob).toBeDefined();
    expect(blob!.type).toBe('ELLIPSE');
  });

  it('maps genuinely unknown node types to UnknownNode keeping rawType and children', () => {
    const filePath = tmpFile(
      JSON.stringify({
        name: 'Unknown types',
        document: {
          id: '0:0',
          name: 'Document',
          type: 'DOCUMENT',
          children: [
            {
              id: '0:1',
              name: 'Page 1',
              type: 'CANVAS',
              children: [
                {
                  id: '1:1',
                  name: 'Sparkle',
                  type: 'STAR',
                  children: [{ id: '1:2', name: 'Inner', type: 'RECTANGLE' }],
                },
              ],
            },
          ],
        },
      }),
    );
    const star = loadFigmaFile(filePath).document.children[0].children![0];
    expect(star.type).toBe('UNKNOWN');
    // The preservation contract: the original type string survives, and the subtree is not dropped.
    expect(star.type === 'UNKNOWN' ? star.rawType : '').toBe('STAR');
    expect(star.children).toHaveLength(1);
    expect(star.children![0].type).toBe('RECTANGLE');
  });

  it('types TEXT and INSTANCE nodes', () => {
    const file = loadFigmaFile(FIXTURE);
    const home = file.document.children[0].children![0];
    const title = home.children![0];
    expect(title.type).toBe('TEXT');
    if (title.type === 'TEXT') expect(title.characters).toBe('Welcome home');
    const button = home.children![2];
    expect(button.type).toBe('INSTANCE');
    if (button.type === 'INSTANCE') expect(button.componentId).toBe('2:2');
  });

  it('throws LoadError on an empty object', () => {
    expect(() => loadFigmaFile(tmpFile('{}'))).toThrow(LoadError);
  });

  it('throws LoadError on truncated JSON', () => {
    expect(() => loadFigmaFile(tmpFile('{"name": "x", "docum'))).toThrow(LoadError);
  });

  it('throws LoadError on an unreadable path', () => {
    expect(() => loadFigmaFile(join(tmpdir(), 'figma-insight-does-not-exist.json'))).toThrow(LoadError);
  });

  it('includes path and reason in the error message', () => {
    const p = tmpFile('{}');
    try {
      loadFigmaFile(p);
      expect.unreachable('should have thrown');
    } catch (err) {
      const loadErr = err as LoadError;
      expect(loadErr.message).toContain(p);
      expect(loadErr.reason).toContain('name');
    }
  });
});
