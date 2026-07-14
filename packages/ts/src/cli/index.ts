#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Command } from 'commander';
import { validateWeights } from '../analyzers/score/index.js';
import { loadFigmaFile } from '../core/loader.js';
import { diffFiles } from '../diff/engine.js';
import { buildDiffReport } from '../diff/report.js';
import { renderJsonReport } from '../report/json.js';
import { renderMarkdownReport } from '../report/markdown.js';
import { buildDefaultRegistry, runAnalyze, runScore, type ReportFormat } from './run-analyze.js';

const pkg = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string };

interface AnalyzeCliOptions {
  analyzers?: string;
  format: string;
  out: string;
  variables?: string;
  failExit: boolean;
}

const program = new Command();

program
  .name('figma-insight')
  .description('Offline analysis of Figma file JSON: inventory, design-system health, layout, a11y, handoff insights')
  .version(pkg.version);

program
  .command('analyze')
  .description('Run analyzers over a Figma file JSON and write reports')
  .argument('<file>', 'path to the Figma file JSON (REST GET /v1/files/:key shape)')
  .option('--analyzers <ids>', 'comma-separated analyzer ids to run (default: all)')
  .option('--format <format>', 'report format: md | json | both', 'both')
  .option('--out <dir>', 'output directory for reports', './figma-insight-report')
  .option('--variables <file>', 'path to a variables sidecar JSON')
  .option('--no-fail-exit', 'do not exit with code 1 when fail-severity findings are present')
  .action(async (file: string, options: AnalyzeCliOptions) => {
    const registry = buildDefaultRegistry();

    let analyzers: string[] | undefined;
    if (options.analyzers) {
      analyzers = options.analyzers
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const valid = registry
        .list()
        .map((a) => a.id)
        .sort();
      const unknown = analyzers.filter((id) => !valid.includes(id));
      if (unknown.length > 0) {
        console.error(`Unknown analyzer id(s): ${unknown.join(', ')}`);
        console.error(`Valid analyzer ids: ${valid.join(', ')}`);
        process.exit(2);
      }
    }

    if (!['md', 'json', 'both'].includes(options.format)) {
      console.error(`Invalid --format '${options.format}' — expected md, json, or both.`);
      process.exit(2);
    }

    try {
      const code = await runAnalyze(file, {
        analyzers,
        format: options.format as ReportFormat,
        out: options.out,
        variables: options.variables,
        failExit: options.failExit,
        registry,
      });
      process.exitCode = code;
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

program
  .command('score')
  .description('Run the full analyzer set and print the composite dev-readiness score')
  .argument('<file>', 'path to the Figma file JSON')
  .option('--weights <file>', 'JSON file overriding the category weight table (must sum to 1.0)')
  .option('--format <format>', 'report format: md | json | both', 'both')
  .option('--out <dir>', 'output directory for reports', './figma-insight-report')
  .option('--variables <file>', 'path to a variables sidecar JSON')
  .option('--no-fail-exit', 'do not exit with code 1 when fail-severity findings are present')
  .action(async (file: string, options: { weights?: string; format: string; out: string; variables?: string; failExit: boolean }) => {
    let weights: Record<string, number> | undefined;
    if (options.weights) {
      try {
        weights = JSON.parse(readFileSync(options.weights, 'utf8')) as Record<string, number>;
      } catch (err) {
        console.error(`cannot read weights file: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(2);
      }
      const problem = validateWeights(weights);
      if (problem) {
        console.error(`invalid weights file: ${problem}`);
        process.exit(2);
      }
    }
    try {
      const code = await runScore(file, {
        format: options.format as ReportFormat,
        out: options.out,
        variables: options.variables,
        failExit: options.failExit,
        analyzerOptions: weights ? { scoreWeights: weights } : {},
      });
      process.exitCode = code;
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

program
  .command('diff')
  .description('Compare two Figma file JSON snapshots and report changes with breaking-change severity')
  .argument('<old>', 'path to the older snapshot JSON')
  .argument('<new>', 'path to the newer snapshot JSON')
  .option('--format <format>', 'report format: md | json | both', 'both')
  .option('--out <dir>', 'output directory for reports', './figma-insight-report')
  .option('--no-fail-exit', 'do not exit with code 1 on breaking changes')
  .action(async (oldPath: string, newPath: string, options: { format: string; out: string; failExit: boolean }) => {
    try {
      const oldFile = loadFigmaFile(oldPath);
      const newFile = loadFigmaFile(newPath);
      const diff = diffFiles(oldFile, newFile);
      const report = buildDiffReport(diff, oldFile, newFile, { generatedAt: new Date().toISOString() });

      mkdirSync(options.out, { recursive: true });
      if (options.format === 'json' || options.format === 'both') {
        writeFileSync(join(options.out, 'diff.json'), renderJsonReport(report), 'utf8');
      }
      if (options.format === 'md' || options.format === 'both') {
        writeFileSync(join(options.out, 'diff.md'), renderMarkdownReport(report), 'utf8');
      }

      for (const result of report.results) console.log(result.summary);
      const hasBreaking = report.results.some((r) => r.findings.some((f) => f.severity === 'fail'));
      process.exitCode = options.failExit && hasBreaking ? 1 : 0;
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

program.parseAsync(process.argv);
