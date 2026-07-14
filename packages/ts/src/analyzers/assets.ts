import type { Analyzer, AnalyzerResult, Finding } from '../core/analyzer.js';
import { nodeTypeOf, type FigmaNode } from '../core/types.js';
import { walk } from '../core/walk.js';
import type { PropertyRecord } from './properties/types.js';

export interface ImageAssetRecord {
  imageRef: string;
  nodeId: string;
  nodePath: string;
  renderW?: number;
  renderH?: number;
}

export interface VectorAssetRecord {
  nodeId: string;
  nodePath: string;
  type: string;
  hasExportSettings: boolean;
}

const VECTOR_TYPES = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'LINE', 'POLYGON', 'STAR']);

function isIconNode(node: FigmaNode, ancestors: FigmaNode[]): boolean {
  if (/^icon\//i.test(node.name)) return true;
  return ancestors.some((a) => a.name.toLowerCase() === 'icons');
}

/**
 * Catalog of image fills and exportable vectors; flags duplicate embeds and
 * icon nodes missing export configuration.
 */
export const assetsAnalyzer: Analyzer = {
  id: 'assets',
  title: 'Asset Inventory',
  category: 'inventory',
  dependsOn: ['properties'],
  run(ctx): AnalyzerResult {
    const propertyRecords = (ctx.priorResults.get('properties')?.payload ?? []) as PropertyRecord[];

    const images: ImageAssetRecord[] = [];
    for (const record of propertyRecords) {
      for (const paint of [...record.fills, ...record.strokes]) {
        if (paint.kind === 'image') {
          images.push({
            imageRef: paint.imageRef,
            nodeId: record.nodeId,
            nodePath: record.nodePath,
            renderW: record.layout.bounds?.width,
            renderH: record.layout.bounds?.height,
          });
        }
      }
    }

    const vectors: VectorAssetRecord[] = [];
    const findings: Finding[] = [];
    let missingExportConfig = 0;
    const ancestorStack: FigmaNode[] = [];
    walk(
      ctx.file.document,
      {
        enter(node) {
          const type = nodeTypeOf(node);
          if (VECTOR_TYPES.has(type)) {
            const hasExportSettings = (node.exportSettings ?? []).length > 0;
            vectors.push({
              nodeId: node.id,
              nodePath: ctx.index.pathOf(node.id),
              type,
              hasExportSettings,
            });
            if (!hasExportSettings && isIconNode(node, ancestorStack)) {
              missingExportConfig += 1;
              findings.push({
                severity: 'warn',
                nodeId: node.id,
                nodePath: ctx.index.pathOf(node.id),
                message: `icon '${node.name}' has no export settings — add an export config for handoff`,
              });
            }
          }
          ancestorStack.push(node);
        },
        leave() {
          ancestorStack.pop();
        },
      },
      { includeHidden: false },
    );

    const byRef = new Map<string, ImageAssetRecord[]>();
    for (const image of images) {
      const list = byRef.get(image.imageRef) ?? [];
      list.push(image);
      byRef.set(image.imageRef, list);
    }
    let duplicateImageRefs = 0;
    for (const [imageRef, uses] of byRef) {
      if (uses.length >= 2) {
        duplicateImageRefs += 1;
        findings.push({
          severity: 'info',
          message: `image '${imageRef}' is embedded in ${uses.length} places: ${uses
            .map((u) => u.nodePath || u.nodeId)
            .join('; ')}`,
          data: { imageRef, locations: uses.map((u) => u.nodeId) },
        });
      }
    }

    return {
      analyzerId: this.id,
      summary: `${images.length} image use(s), ${vectors.length} vector asset(s)`,
      metrics: {
        'assets.imageCount': images.length,
        'assets.duplicateImageRefs': duplicateImageRefs,
        'assets.missingExportConfig': missingExportConfig,
      },
      findings,
      payload: { images, vectors },
    };
  },
};
