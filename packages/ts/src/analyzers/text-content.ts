import type { Analyzer, AnalyzerResult, Finding } from '../core/analyzer.js';
import { selectByType } from '../core/select.js';

export interface TextRecord {
  nodeId: string;
  nodePath: string;
  /** Name of the containing top-level frame, if any. */
  screen?: string;
  characters: string;
  /** Shared text style id from the node's `styles` map, if bound. */
  styleRef?: string;
  boundsWidthPx?: number;
}

/**
 * Every piece of visible copy with its location — feeds localization prep
 * and content-quality analysis. Payload: `TextRecord[]`.
 */
export const textContentAnalyzer: Analyzer = {
  id: 'text-content',
  title: 'Text Inventory',
  category: 'inventory',
  run(ctx): AnalyzerResult {
    const texts = selectByType(ctx.file.document, 'TEXT', { includeHidden: false });
    const findings: Finding[] = [];
    let totalCharacters = 0;
    let emptyNodes = 0;

    const records: TextRecord[] = texts.map((node) => {
      totalCharacters += node.characters.length;
      if (node.characters.trim().length === 0) {
        emptyNodes += 1;
        findings.push({
          severity: 'info',
          nodeId: node.id,
          nodePath: ctx.index.pathOf(node.id),
          message: 'empty or whitespace-only text node — cruft or unfinished content',
        });
      }
      return {
        nodeId: node.id,
        nodePath: ctx.index.pathOf(node.id),
        screen: ctx.index.topLevelFrameOf(node.id)?.name,
        characters: node.characters,
        styleRef: node.styles?.text,
        boundsWidthPx: node.absoluteBoundingBox?.width,
      };
    });

    return {
      analyzerId: this.id,
      summary: `${records.length} text nodes, ${totalCharacters} characters`,
      metrics: {
        'textContent.nodeCount': records.length,
        'textContent.totalCharacters': totalCharacters,
        'textContent.emptyNodes': emptyNodes,
      },
      findings,
      payload: records,
    };
  },
};
