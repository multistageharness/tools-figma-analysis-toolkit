import type { FigmaFile } from '../../core/types.js';
import { select } from '../../core/select.js';
import type { NodeIndex } from '../../core/node-index.js';
import type { ComponentRecord, ComponentSetRecord } from './types.js';

export interface ComponentCatalog {
  components: ComponentRecord[];
  sets: ComponentSetRecord[];
  /** Variant names that did not parse as comma-separated `Prop=Value` pairs. */
  unparseableVariantNames: string[];
}

/** Parses `"Size=Large, State=Default"` into props; returns undefined when malformed. */
export function parseVariantName(name: string): Record<string, string> | undefined {
  const parts = name.split(',').map((p) => p.trim());
  if (parts.length === 0) return undefined;
  const props: Record<string, string> = {};
  for (const part of parts) {
    const match = /^([^=]+)=([^=]+)$/.exec(part);
    if (!match) return undefined;
    props[match[1].trim()] = match[2].trim();
  }
  return props;
}

/**
 * Merges the file's `components`/`componentSets` metadata maps with the
 * COMPONENT / COMPONENT_SET nodes found in-tree. Metadata-only entries are
 * marked `remote` (library components not present in this file's tree).
 */
export function buildComponentCatalog(file: FigmaFile, index: NodeIndex): ComponentCatalog {
  const components: ComponentRecord[] = [];
  const sets: ComponentSetRecord[] = [];
  const unparseableVariantNames: string[] = [];

  const setNodes = select(file.document, (n) => n.type === 'COMPONENT_SET');
  const seenSetIds = new Set<string>();
  for (const node of setNodes) {
    if (node.type !== 'COMPONENT_SET') continue;
    sets.push({
      key: file.componentSets[node.id]?.key,
      id: node.id,
      name: node.name,
      variantAxes: Object.entries(node.componentPropertyDefinitions ?? {})
        .filter(([, def]) => def.type === 'VARIANT')
        .map(([prop]) => prop),
      remote: false,
    });
    seenSetIds.add(node.id);
  }

  const componentNodes = select(file.document, (n) => n.type === 'COMPONENT');
  const seenComponentIds = new Set<string>();
  for (const node of componentNodes) {
    const meta = file.components[node.id];
    const parent = index.parentOf(node.id);
    const setId = parent?.type === 'COMPONENT_SET' ? parent.id : meta?.componentSetId;

    let variantProps: Record<string, string> | undefined;
    if (setId !== undefined) {
      variantProps = parseVariantName(node.name);
      if (!variantProps) unparseableVariantNames.push(node.name);
    }

    components.push({
      key: meta?.key,
      id: node.id,
      name: node.name,
      setId,
      variantProps,
      remote: false,
    });
    seenComponentIds.add(node.id);
  }

  for (const [id, meta] of Object.entries(file.components)) {
    if (seenComponentIds.has(id)) continue;
    let variantProps: Record<string, string> | undefined;
    if (meta.componentSetId !== undefined) {
      variantProps = parseVariantName(meta.name);
      if (!variantProps) unparseableVariantNames.push(meta.name);
    }
    components.push({
      key: meta.key,
      id,
      name: meta.name,
      setId: meta.componentSetId,
      variantProps,
      remote: true,
    });
  }

  for (const [id, meta] of Object.entries(file.componentSets)) {
    if (seenSetIds.has(id)) continue;
    sets.push({ key: meta.key, id, name: meta.name, variantAxes: [], remote: true });
  }

  return { components, sets, unparseableVariantNames };
}
