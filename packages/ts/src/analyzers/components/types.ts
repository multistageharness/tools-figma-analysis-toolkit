export interface ComponentRecord {
  /** Publish key from the file metadata, when known. */
  key?: string;
  id: string;
  name: string;
  /** Containing COMPONENT_SET id, when the component is a variant. */
  setId?: string;
  /** Parsed `Prop=Value` pairs from a variant name. */
  variantProps?: Record<string, string>;
  /** Present in the metadata map but absent from the tree (library component). */
  remote: boolean;
}

export interface ComponentSetRecord {
  key?: string;
  id: string;
  name: string;
  /** VARIANT property names declared on the set. */
  variantAxes: string[];
  remote: boolean;
}

export interface InstanceEdge {
  instanceId: string;
  componentId: string;
  /** Name of the top-level frame the instance sits on, if any. */
  screen?: string;
}

export interface ComponentGraph {
  components: ComponentRecord[];
  sets: ComponentSetRecord[];
  instances: InstanceEdge[];
  /** componentId → number of instances. */
  usageCounts: Record<string, number>;
}
