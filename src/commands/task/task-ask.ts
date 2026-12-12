import pc from 'picocolors';
import { askQuestion, answerQuestion } from '../../modules/plan/index.js';
import { consumeGrant, credentialStoreKey } from '../../modules/guards/index.js';
import type { KeyProvider } from '../../modules/guards/index.js';
import { resolveState, statePath } from '../../modules/state/index.js';
import { SOURCE_HELP, resolveSourceRef } from '../../modules/governance/index.js';
import { getPlanPath } from './task-common.js';

export interface TaskAnswerOptions {
  source?: string;
  keyProvider?: KeyProvider;
  /** The words after `task answer`, as the grant was minted for them. */
  args?: string;
  /** Refuse an answer with no resolving source; on unless `args` is given. */
  requireSource?: boolean;
}

function sourceRefusal(root: string, source: string | undefined): string | null {
  if (!source) {
    return 'An answer needs --source. Start the architect or open a decision card instead. '
      + SOURCE_HELP;
  }
  const out = resolveSourceRef(root, source);
  return out.ok ? null : out.reason;
}

function argsAfterAnswer(): string {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('answer');
  return argv.slice(at + 1).join(' ');
}

/** A worker records a question on its task and keeps its claim. */
export async function runTaskAsk(taskId: string, question: string, targetDirArg?: string) {
  const { targetDir } = getPlanPath(targetDirArg);
  const askedBy = process.env.NATIV_AGENT_ID?.trim() || 'worker';
  const out = await askQuestion(targetDir, taskId, question, askedBy);
  if (!out.ok) {
    console.error(pc.red(`\n✖ ${out.reason}\n`));
    return null;
  }
  console.log(pc.green(`\n✔ Question recorded on [${taskId}]; wait for the answer.\n`));
  return out.value;
}

/** The PM answers a pending question; needs a grant minted by the hook. */
export async function runTaskAnswer(
  taskId: string, answer: string, targetDirArg?: string, options: TaskAnswerOptions = {},
) {
  const { targetDir } = getPlanPath(targetDirArg);
  // Callers that pass their own grant args (tests) opt in with requireSource.
  const mustCite = options.requireSource ?? options.args === undefined;
  const refusal = mustCite ? sourceRefusal(targetDir, options.source) : null;
  if (refusal) {
    console.error(pc.red(`\n✖ ${refusal}\n`));
    return null;
  }
  const dir = statePath(resolveState(targetDir), 'grants');
  const verdict = consumeGrant({
    dir, verb: 'task answer', args: options.args ?? argsAfterAnswer(),
    keyProvider: options.keyProvider ?? credentialStoreKey,
  });
  if (!verdict.ok) {
    console.error(pc.red(`\n✖ ${verdict.reason}\n`));
    return null;
  }
  const out = await answerQuestion(targetDir, taskId, answer, options.source, 'pm');
  if (!out.ok) {
    console.error(pc.red(`\n✖ ${out.reason}\n`));
    return null;
  }
  console.log(pc.green(`\n✔ Answered the question on [${taskId}].\n`));
  return out.value;
}
