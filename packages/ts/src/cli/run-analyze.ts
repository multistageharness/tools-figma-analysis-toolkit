import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnalyzerContext, VariablesSidecar } from '../core/analyzer.js';
import { loadFigmaFile } from '../core/loader.js';
import { buildNodeIndex } from '../core/node-index.js';
import { AnalyzerRegistry } from '../core/registry.js';
import { nodeCensus } from '../analyzers/node-census.js';
import { propertiesAnalyzer } from '../analyzers/properties/index.js';
import { textContentAnalyzer } from '../analyzers/text-content.js';
import { assetsAnalyzer } from '../analyzers/assets.js';
import { componentsAnalyzer } from '../analyzers/components/index.js';
import { pagesAnalyzer } from '../analyzers/pages.js';
import { flowsAnalyzer } from '../analyzers/flows.js';
import { tokenAdoptionAnalyzer } from '../analyzers/token-adoption/index.js';
import { styleDriftAnalyzer } from '../analyzers/style-drift/index.js';
import { reuseAnalyzer } from '../analyzers/reuse/index.js';
import { namingAnalyzer } from '../analyzers/naming.js';
import { variantsAnalyzer } from '../analyzers/variants.js';
import { autolayoutAnalyzer } from '../analyzers/layout/autolayout.js';
import { spacingAnalyzer } from '../analyzers/layout/spacing.js';
import { overflowAnalyzer } from '../analyzers/layout/overflow.js';
import { contrastAnalyzer } from '../analyzers/a11y/contrast.js';
import { targetsAnalyzer } from '../analyzers/a11y/targets.js';
import { colorOnlyAnalyzer } from '../analyzers/a11y/color-only.js';
import { placeholdersAnalyzer } from '../analyzers/content/placeholders.js';
import { copyConsistencyAnalyzer } from '../analyzers/content/copy-consistency.js';
import { scoreAnalyzer } from '../analyzers/score/index.js';
import type { ScoreResult } from '../analyzers/score/model.js';
import { renderJsonReport } from '../report/json.js';
import { renderMarkdownReport } from '../report/markdown.js';
import { buildReport } from '../report/report.js';

/** All built-in analyzers, registered in a fresh registry. */
export function buildDefaultRegistry(): AnalyzerRegistry {
  const registry = new AnalyzerRegistry();
  registry.register(nodeCensus);
  registry.register(propertiesAnalyzer);
  registry.register(textContentAnalyzer);
  registry.register(assetsAnalyzer);
  registry.register(componentsAnalyzer);
  registry.register(pagesAnalyzer);
  registry.register(flowsAnalyzer);
  registry.register(tokenAdoptionAnalyzer);
  registry.register(styleDriftAnalyzer);
  registry.register(reuseAnalyzer);
  registry.register(namingAnalyzer);
  registry.register(variantsAnalyzer);
  registry.register(autolayoutAnalyzer);
  registry.register(spacingAnalyzer);
  registry.register(overflowAnalyzer);
  registry.register(contrastAnalyzer);
  registry.register(targetsAnalyzer);
  registry.register(colorOnlyAnalyzer);
  registry.register(placeholdersAnalyzer);
  registry.register(copyConsistencyAnalyzer);
  registry.register(scoreAnalyzer);
  return registry;
}

export type ReportFormat = 'md' | 'json' | 'both';

export interface AnalyzeOptions {
  /** Analyzer ids to run (default: all registered). */
  analyzers?: string[];
  format?: ReportFormat;
  out?: string;
  /** Path to a variables sidecar JSON. */
  variables?: string;
  /** When true (default), a `fail` finding makes the returned exit code 1. */
  failExit?: boolean;
  registry?: AnalyzerRegistry;
  /** Analyzer options exposed as `ctx.options` (e.g. gridBase, scoreWeights). */
  analyzerOptions?: Record<string, unknown>;
  /** Clock override for deterministic tests. */
  now?: () => Date;
}

export function loadVariablesSidecar(filePath: string): VariablesSidecar {
  const data = JSON.parse(readFileSync(filePath, 'utf8')) as VariablesSidecar;
  if (!Array.isArray(data.collections)) {
    return { collections: [] };
  }
  return data;
}

/**
 * The `analyze` pipeline: load → index → run analyzers → build report →
 * write `report.json` / `report.md`. Returns the process exit code:
 * 1 when any `fail` finding exists and `failExit` is enabled, else 0.
 */
export async function runAnalyze(filePath: string, opts: AnalyzeOptions = {}): Promise<number> {
  const registry = opts.registry ?? buildDefaultRegistry();
  const file = loadFigmaFile(filePath);
  const variables = opts.variables ? loadVariablesSidecar(opts.variables) : undefined;
  const index = buildNodeIndex(file);

  const ctx: AnalyzerContext = {
    file,
    index,
    variables,
    options: opts.analyzerOptions ?? {},
    priorResults: new Map(),
  };
  const results = await registry.runAll(ctx, opts.analyzers);

  const generatedAt = (opts.now ? opts.now() : new Date()).toISOString();
  const report = buildReport(file, results, { generatedAt });

  const format: ReportFormat = opts.format ?? 'both';
  const outDir = opts.out ?? './figma-insight-report';
  mkdirSync(outDir, { recursive: true });
  if (format === 'json' || format === 'both') {
    writeFileSync(join(outDir, 'report.json'), renderJsonReport(report), 'utf8');
  }
  if (format === 'md' || format === 'both') {
    writeFileSync(join(outDir, 'report.md'), renderMarkdownReport(report), 'utf8');
  }

  const failExit = opts.failExit ?? true;
  const hasFail = results.some((r) => r.findings.some((f) => f.severity === 'fail'));
  return failExit && hasFail ? 1 : 0;
}

/**
 * The `score` pipeline: the full analyzer set forced, the scorecard section
 * rendered first in the Markdown report, and the score printed to stdout.
 */
export async function runScore(filePath: string, opts: AnalyzeOptions = {}): Promise<number> {
  const registry = opts.registry ?? buildDefaultRegistry();
  const file = loadFigmaFile(filePath);
  const variables = opts.variables ? loadVariablesSidecar(opts.variables) : undefined;
  const index = buildNodeIndex(file);

  const ctx: AnalyzerContext = {
    file,
    index,
    variables,
    options: opts.analyzerOptions ?? {},
    priorResults: new Map(),
  };
  const results = await registry.runAll(ctx);

  const generatedAt = (opts.now ? opts.now() : new Date()).toISOString();
  const report = buildReport(file, results, { generatedAt });

  const scoreResult = results.find((r) => r.analyzerId === 'dev-readiness');
  const score = scoreResult?.payload as ScoreResult | undefined;
  const scorecardLines: string[] = [];
  if (scoreResult && score) {
    scorecardLines.push(`# Scorecard — ${file.name}`, '', `**${scoreResult.summary}**`, '');
    scorecardLines.push('| Category | Subscore | Weight | Included |');
    scorecardLines.push('| --- | ---: | ---: | --- |');
    for (const category of score.categories) {
      scorecardLines.push(
        `| ${category.id} | ${category.included ? category.subscore : '—'} | ${category.weight} | ${category.included ? 'yes' : 'no (missing upstream)'} |`,
      );
    }
    scorecardLines.push('');
  }

  const format: ReportFormat = opts.format ?? 'both';
  const outDir = opts.out ?? './figma-insight-report';
  mkdirSync(outDir, { recursive: true });
  if (format === 'json' || format === 'both') {
    writeFileSync(join(outDir, 'report.json'), renderJsonReport(report), 'utf8');
  }
  if (format === 'md' || format === 'both') {
    writeFileSync(join(outDir, 'report.md'), scorecardLines.join('\n') + '\n' + renderMarkdownReport(report), 'utf8');
  }

  console.log(scoreResult?.summary ?? 'Dev-readiness: unavailable');
  for (const finding of scoreResult?.findings ?? []) {
    console.log(`  - ${finding.message}`);
  }

  const failExit = opts.failExit ?? true;
  const hasFail = results.some((r) => r.findings.some((f) => f.severity === 'fail'));
  return failExit && hasFail ? 1 : 0;
}
