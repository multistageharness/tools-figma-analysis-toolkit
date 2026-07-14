import type { Analyzer, AnalyzerContext, AnalyzerResult } from './analyzer.js';

/**
 * Holds registered analyzers and runs them in dependency order with error
 * isolation: one crashing analyzer becomes an error result, not a failed run.
 */
export class AnalyzerRegistry {
  private readonly analyzers = new Map<string, Analyzer>();

  register(analyzer: Analyzer): void {
    if (this.analyzers.has(analyzer.id)) {
      throw new Error(`analyzer id '${analyzer.id}' is already registered`);
    }
    this.analyzers.set(analyzer.id, analyzer);
  }

  list(): Analyzer[] {
    return [...this.analyzers.values()];
  }

  get(id: string): Analyzer | undefined {
    return this.analyzers.get(id);
  }

  /**
   * Runs the requested analyzers (all when `ids` is omitted) topologically
   * sorted by `dependsOn`; requesting an analyzer pulls in its transitive
   * dependencies. Each result is stored into `ctx.priorResults` before the
   * next analyzer runs.
   */
  async runAll(ctx: AnalyzerContext, ids?: string[]): Promise<AnalyzerResult[]> {
    const requested = ids ?? [...this.analyzers.keys()];
    for (const id of requested) {
      if (!this.analyzers.has(id)) throw new Error(`unknown analyzer id '${id}'`);
    }

    const sorted = this.topoSort(requested);
    const results: AnalyzerResult[] = [];
    for (const analyzer of sorted) {
      let result: AnalyzerResult;
      try {
        result = await analyzer.run(ctx);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        result = {
          analyzerId: analyzer.id,
          summary: `crashed: ${message}`,
          error: message,
          metrics: {},
          findings: [],
        };
      }
      ctx.priorResults.set(analyzer.id, result);
      results.push(result);
    }
    return results;
  }

  private topoSort(ids: string[]): Analyzer[] {
    const sorted: Analyzer[] = [];
    const done = new Set<string>();
    const visiting = new Set<string>();

    const visit = (id: string, chain: string[]): void => {
      if (done.has(id)) return;
      if (visiting.has(id)) {
        throw new Error(`dependency cycle among analyzers: ${[...chain, id].join(' -> ')}`);
      }
      const analyzer = this.analyzers.get(id);
      if (!analyzer) {
        throw new Error(`analyzer '${chain[chain.length - 1]}' depends on unknown analyzer '${id}'`);
      }
      visiting.add(id);
      for (const dep of analyzer.dependsOn ?? []) visit(dep, [...chain, id]);
      visiting.delete(id);
      done.add(id);
      sorted.push(analyzer);
    };

    for (const id of ids) visit(id, []);
    return sorted;
  }
}
