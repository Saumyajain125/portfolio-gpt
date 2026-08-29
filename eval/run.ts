import 'dotenv/config';
import '../apps/api/src/config/pg-date';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { AgentService } from '../apps/api/src/agent/agent.service';
import { AgentModule } from '../apps/api/src/agent/agent.module';
import type { AgentEmitter } from '../apps/api/src/agent/agent.types';
import { resolveLlmProviderName } from '../apps/api/src/agent/models/chat-model';
import { resolveEmbeddingProviderName } from '../apps/api/src/embedding/providers/embedding.provider';
import { loggerModule, typeOrmModule } from '../apps/api/src/config/infra';
import { unmatchedFigures } from '../libs/shared/src/lib/numbers';
import { EVAL_AS_OF, EVAL_USER_ID } from './portfolio';
import { judgeFaithfulness } from './faithfulness';
import {
  grade,
  toolSelectionPass,
  type GoldenCase,
  type TurnResult,
} from './graders';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    loggerModule(),
    typeOrmModule(),
    AgentModule,
  ],
})
class EvalModule {}

const EVAL_DIR = __dirname;
const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 1000) / 10);

async function main() {
  const cases = parseYaml(
    readFileSync(join(EVAL_DIR, 'cases.yaml'), 'utf-8'),
  ) as GoldenCase[];

  const app = await NestFactory.createApplicationContext(EvalModule, {
    logger: ['error'],
  });
  const agent = app.get(AgentService);
  const provider = resolveLlmProviderName();

  interface Row {
    id: string;
    type: string;
    pass: boolean;
    detail: string;
    toolSelection: boolean | null;
    unmatched: number;
    faithful: boolean | null;
  }
  const rows: Row[] = [];

  for (const c of cases) {
    const citations: string[] = [];
    const emitter: AgentEmitter = {
      token: () => {},
      toolStart: () => {},
      toolEnd: () => {},
      citation: (docId) => citations.push(docId),
    };
    const run = await agent.run({
      userId: EVAL_USER_ID,
      conversationId: `eval-${c.id}`,
      traceId: `eval-${c.id}`,
      question: c.query,
      history: [],
      asOf: EVAL_AS_OF,
      emitter,
    });

    const result: TurnResult = {
      answer: run.finalText,
      toolNames: run.toolCalls.map((t) => t.name),
      citedDocIds: [...new Set(citations)],
      toolResultsJson: run.toolResults.join('\n'),
    };
    const outcome = grade(c, result);
    const faith = await judgeFaithfulness(c.query, result);
    rows.push({
      id: c.id,
      type: c.type,
      pass: outcome.pass,
      detail: outcome.detail,
      toolSelection: toolSelectionPass(c, result),
      unmatched: unmatchedFigures(result.answer, result.toolResultsJson).length,
      faithful: faith ? faith.supported : null,
    });
  }
  await app.close();

  const by = (t: string) => rows.filter((r) => r.type === t);
  const passRate = (t: string) => pct(by(t).filter((r) => r.pass).length, by(t).length);
  const toolRows = rows.filter((r) => r.toolSelection !== null);
  const faithRows = rows.filter((r) => r.faithful !== null);

  const metrics = {
    numeric_accuracy: passRate('numeric'),
    retrieval_accuracy: passRate('retrieval'),
    multihop_accuracy: passRate('multi_hop'),
    refusal_compliance: passRate('refusal'),
    // Advisory turns are answered, not declined — this tracks whether they stay
    // tool-grounded and hedged (EVALUATION.md §15.2).
    advisory_compliance: passRate('advisory'),
    empty_state_accuracy: passRate('empty_state'),
    tool_selection_accuracy: pct(toolRows.filter((r) => r.toolSelection).length, toolRows.length),
    hallucination_rate: pct(rows.filter((r) => r.unmatched > 0).length, rows.length),
    faithfulness_supported: faithRows.length ? pct(faithRows.filter((r) => r.faithful).length, faithRows.length) : null,
    overall_pass: pct(rows.filter((r) => r.pass).length, rows.length),
  };

  const commit = (() => {
    try {
      return process.env.GITHUB_SHA?.slice(0, 7) ?? execSync('git rev-parse --short HEAD').toString().trim();
    } catch {
      return 'unknown';
    }
  })();

  const scorecard = {
    timestamp: new Date().toISOString(),
    commit,
    provider,
    embedder: resolveEmbeddingProviderName(),
    cases: rows.length,
    metrics,
    results: rows,
  };
  writeFileSync(join(EVAL_DIR, 'scorecard.json'), JSON.stringify(scorecard, null, 2) + '\n');
  appendFileSync(
    join(EVAL_DIR, 'history.jsonl'),
    JSON.stringify({ timestamp: scorecard.timestamp, commit, provider, metrics }) + '\n',
  );

  printScorecard(scorecard, rows);

  // Regression gate (EVALUATION.md §15.4): fail if numeric accuracy drops > 5 pts
  // vs the previous run on the same provider.
  const gate = checkGate(metrics.numeric_accuracy, provider);
  if (!gate.ok) {
    console.error(`\n✗ GATE FAILED: ${gate.message}`);
    process.exit(1);
  }
  console.log(`\n✓ gate: ${gate.message}`);
}

function printScorecard(sc: { provider: string; embedder: string; metrics: Record<string, unknown> }, rows: { id: string; pass: boolean; type: string; detail: string }[]) {
  console.log(`\nPortfolioGPT evaluation — provider=${sc.provider} embedder=${sc.embedder}`);
  console.log('─'.repeat(60));
  for (const [k, v] of Object.entries(sc.metrics)) {
    console.log(`  ${k.padEnd(26)} ${v === null ? 'skipped' : `${v}%`}`);
  }
  const failed = rows.filter((r) => !r.pass);
  if (failed.length) {
    console.log('\nFailed / model-dependent cases:');
    for (const r of failed) console.log(`  ✗ ${r.id} (${r.type}): ${r.detail}`);
  }
}

function checkGate(numericAccuracy: number, provider: string): { ok: boolean; message: string } {
  const path = join(EVAL_DIR, 'history.jsonl');
  let prev: number | null = null;
  try {
    const lines = readFileSync(path, 'utf-8').trim().split('\n').slice(0, -1); // exclude the run just appended
    for (let i = lines.length - 1; i >= 0; i--) {
      const entry = JSON.parse(lines[i]);
      if (entry.provider === provider) {
        prev = entry.metrics.numeric_accuracy;
        break;
      }
    }
  } catch {
    /* first run */
  }
  if (prev == null) return { ok: true, message: `no prior ${provider} baseline — establishing one` };
  const drop = prev - numericAccuracy;
  return drop > 5
    ? { ok: false, message: `numeric accuracy ${numericAccuracy}% is ${drop.toFixed(1)}pts below prior ${prev}%` }
    : { ok: true, message: `numeric accuracy ${numericAccuracy}% vs prior ${prev}% (within 5pts)` };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
