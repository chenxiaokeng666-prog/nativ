import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { clearStopFlag, setStopFlag } from '../core/stop-flag.js';

export interface StopOptions {
  task?: string;
  clear?: boolean;
}

/** `nativ stop`: asks chat-run agents to stop writing. Runner children ignore it. */
export function runStop(targetDir: string | undefined, options: StopOptions = {}): void {
  const root = resolveMainRoot(targetDir);
  if (options.clear) {
    const had = clearStopFlag(root);
    console.log(had ? pc.green('Stop flag cleared.') : pc.dim('No stop flag was set.'));
    return;
  }
  setStopFlag(root, options.task);
  const scope = options.task ? `the lane holding ${options.task}` : 'all chat agents';
  console.log(pc.yellow(`Stop flag set for ${scope} (expires in 2 hours).`));
}
