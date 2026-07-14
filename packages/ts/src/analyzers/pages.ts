import type { Analyzer, AnalyzerResult, Finding } from '../core/analyzer.js';
import { screensOf } from '../core/screens.js';
import type { CanvasNode } from '../core/types.js';

export type DeviceClass = 'mobile' | 'tablet' | 'desktop';

export interface ScreenRecord {
  frameId: string;
  name: string;
  width?: number;
  height?: number;
  deviceClass?: DeviceClass;
}

export interface PageRecord {
  pageId: string;
  name: string;
  screens: ScreenRecord[];
}

const STALE_NAME = /\b(old|archive|backup|wip|copy|deprecated|v\d+)\b/i;

export function deviceClassOf(width: number): DeviceClass {
  if (width < 480) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

/**
 * What screens exist, at what sizes, plus file-hygiene signals (stale page
 * names, duplicate frame names). Payload: `PageRecord[]`.
 */
export const pagesAnalyzer: Analyzer = {
  id: 'pages',
  title: 'Page & Frame Map',
  category: 'inventory',
  run(ctx): AnalyzerResult {
    const findings: Finding[] = [];
    const pages: PageRecord[] = [];
    let screenCount = 0;
    let staleSignals = 0;

    for (const canvas of ctx.file.document.children) {
      if (canvas.type !== 'CANVAS') continue;
      const page = canvas as CanvasNode;

      const screens: ScreenRecord[] = screensOf(page).map((frame) => {
        const width = frame.absoluteBoundingBox?.width;
        return {
          frameId: frame.id,
          name: frame.name,
          width,
          height: frame.absoluteBoundingBox?.height,
          deviceClass: width !== undefined ? deviceClassOf(width) : undefined,
        };
      });
      screenCount += screens.length;
      pages.push({ pageId: page.id, name: page.name, screens });

      if (STALE_NAME.test(page.name)) {
        staleSignals += 1;
        findings.push({
          severity: 'info',
          nodeId: page.id,
          message: `page '${page.name}' looks stale (old/archive/backup/wip/copy/deprecated/vN naming)`,
        });
      }

      const nameCounts = new Map<string, number>();
      for (const screen of screens) {
        nameCounts.set(screen.name, (nameCounts.get(screen.name) ?? 0) + 1);
      }
      for (const [name, count] of nameCounts) {
        if (count >= 2) {
          staleSignals += 1;
          findings.push({
            severity: 'info',
            nodeId: page.id,
            message: `page '${page.name}' has ${count} top-level frames named '${name}' — unresolved iteration?`,
          });
        }
      }
    }

    return {
      analyzerId: this.id,
      summary: `${pages.length} page(s), ${screenCount} screen(s)`,
      metrics: {
        'pages.count': pages.length,
        'pages.screenCount': screenCount,
        'pages.staleSignals': staleSignals,
      },
      findings,
      payload: pages,
    };
  },
};
