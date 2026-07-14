import type { FigmaFile } from '../../core/types.js';
import { selectByType } from '../../core/select.js';
import type { NodeIndex } from '../../core/node-index.js';
import type { ComponentCatalog } from './catalog.js';
import type { ComponentGraph, InstanceEdge } from './types.js';

/** Walks INSTANCE nodes into usage edges and combines them with the catalog. */
export function buildInstanceGraph(file: FigmaFile, index: NodeIndex, catalog: ComponentCatalog): ComponentGraph {
  const instances: InstanceEdge[] = selectByType(file.document, 'INSTANCE').map((node) => ({
    instanceId: node.id,
    componentId: node.componentId,
    screen: index.topLevelFrameOf(node.id)?.name,
  }));

  const usageCounts: Record<string, number> = {};
  for (const edge of instances) {
    if (!edge.componentId) continue;
    usageCounts[edge.componentId] = (usageCounts[edge.componentId] ?? 0) + 1;
  }

  return {
    components: catalog.components,
    sets: catalog.sets,
    instances,
    usageCounts,
  };
}
