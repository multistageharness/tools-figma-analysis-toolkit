import type { AnalyzerResult, Finding } from '../core/analyzer.js';
import type { FigmaFile } from '../core/types.js';
import type { Report } from '../report/report.js';
import type { ComponentGraph } from '../analyzers/components/types.js';
import type { FileDiff } from './engine.js';

const VISUAL_CHANNELS = new Set(['fill', 'stroke', 'effect', 'radius', 'text']);

/** Screens (by name) showing instances of a component, from the new snapshot's graph. */
export function blastRadius(graph: ComponentGraph, componentId: string): string[] {
  const screens = new Set<string>();
  for (const edge of graph.instances) {
    if (edge.componentId === componentId && edge.screen) screens.add(edge.screen);
  }
  return [...screens].sort();
}

function componentIdsOfSet(graph: ComponentGraph, setId: string): string[] {
  return graph.components.filter((c) => c.setId === setId).map((c) => c.id);
}

function setBlastRadius(graph: ComponentGraph, setId: string): string[] {
  const screens = new Set<string>();
  for (const componentId of componentIdsOfSet(graph, setId)) {
    for (const screen of blastRadius(graph, componentId)) screens.add(screen);
  }
  return [...screens].sort();
}

function buildNodeFindings(diff: FileDiff): { findings: Finding[]; breaking: number } {
  const findings: Finding[] = [];
  let breaking = 0;

  const componentById = new Map(diff.newGraph.components.map((c) => [c.id, c]));

  for (const change of diff.added) {
    findings.push({
      severity: 'info',
      nodeId: change.nodeId,
      nodePath: change.nodePath,
      message: `added ${change.type} '${change.name}'`,
    });
  }
  for (const change of diff.removed) {
    const component = diff.oldGraph.components.find((c) => c.id === change.nodeId);
    findings.push({
      severity: component ? 'warn' : 'info',
      nodeId: change.nodeId,
      nodePath: change.nodePath,
      message: `removed ${change.type} '${change.name}'${component ? ' (was a component)' : ''}`,
    });
  }
  for (const change of diff.modified) {
    const visual = (change.changedChannels ?? []).filter((c) => VISUAL_CHANNELS.has(c));
    const component = componentById.get(change.nodeId);
    if (component && visual.length > 0) {
      const screens = blastRadius(diff.newGraph, change.nodeId);
      findings.push({
        severity: 'warn',
        nodeId: change.nodeId,
        nodePath: change.nodePath,
        message:
          `component '${change.name}' visual change (${visual.join(', ')})` +
          (screens.length > 0 ? ` — affects screen(s): ${screens.join(', ')}` : ' — no instances on screens'),
        data: { changedChannels: change.changedChannels, affectedScreens: screens },
      });
    } else {
      findings.push({
        severity: 'info',
        nodeId: change.nodeId,
        nodePath: change.nodePath,
        message: `modified ${change.type} '${change.name}' (${(change.changedChannels ?? []).join(', ')})`,
        data: { changedChannels: change.changedChannels },
      });
    }
  }

  return { findings, breaking };
}

function buildComponentFindings(diff: FileDiff): { findings: Finding[]; breaking: number } {
  const findings: Finding[] = [];
  let breaking = 0;

  for (const change of diff.componentApiChanges) {
    const screens = setBlastRadius(diff.newGraph, change.setId);
    const suffix = screens.length > 0 ? ` — affects screen(s): ${screens.join(', ')}` : '';
    switch (change.kind) {
      case 'prop-renamed':
        breaking += 1;
        findings.push({
          severity: 'fail',
          nodeId: change.setId,
          message: `variant property renamed '${change.from}' → '${change.to}' on set '${change.setName}' (breaking for generated code)${suffix}`,
          data: change,
        });
        break;
      case 'prop-removed':
        breaking += 1;
        findings.push({
          severity: 'fail',
          nodeId: change.setId,
          message: `variant property '${change.prop}' removed from set '${change.setName}' (breaking for generated code)${suffix}`,
          data: change,
        });
        break;
      case 'value-removed':
        breaking += 1;
        findings.push({
          severity: 'fail',
          nodeId: change.setId,
          message: `variant value(s) ${change.values!.map((v) => `'${v}'`).join(', ')} removed from '${change.prop}' on set '${change.setName}' (breaking)${suffix}`,
          data: change,
        });
        break;
      case 'prop-added':
        findings.push({
          severity: 'info',
          nodeId: change.setId,
          message: `variant property '${change.prop}' added to set '${change.setName}'`,
          data: change,
        });
        break;
      case 'value-added':
        findings.push({
          severity: 'info',
          nodeId: change.setId,
          message: `variant value(s) ${change.values!.map((v) => `'${v}'`).join(', ')} added to '${change.prop}' on set '${change.setName}'`,
          data: change,
        });
        break;
    }
  }

  return { findings, breaking };
}

/**
 * Renders a FileDiff as a standard Report with pseudo-analyzer sections
 * (`diff-nodes`, `diff-components`) so the existing Markdown/JSON reporters
 * work unchanged.
 */
export function buildDiffReport(
  diff: FileDiff,
  oldFile: FigmaFile,
  newFile: FigmaFile,
  opts: { generatedAt: string },
): Report {
  const nodes = buildNodeFindings(diff);
  const components = buildComponentFindings(diff);

  const nodeResult: AnalyzerResult = {
    analyzerId: 'diff-nodes',
    summary: `${diff.added.length} added, ${diff.removed.length} removed, ${diff.modified.length} modified (vs '${oldFile.name}')`,
    metrics: {
      'diff.added': diff.added.length,
      'diff.removed': diff.removed.length,
      'diff.modified': diff.modified.length,
    },
    findings: nodes.findings,
    payload: { added: diff.added, removed: diff.removed, modified: diff.modified },
  };

  const componentResult: AnalyzerResult = {
    analyzerId: 'diff-components',
    summary: `${diff.componentApiChanges.length} component API change(s), ${components.breaking} breaking`,
    metrics: {
      'diff.componentApiChanges': diff.componentApiChanges.length,
      'diff.breaking': components.breaking,
    },
    findings: components.findings,
    payload: diff.componentApiChanges,
  };

  return {
    schemaVersion: 1,
    meta: {
      fileName: `${oldFile.name} → ${newFile.name}`,
      lastModified: newFile.lastModified,
      pageCount: newFile.document.children.length,
      generatedAt: opts.generatedAt,
    },
    results: [nodeResult, componentResult],
  };
}
