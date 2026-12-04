import { markDelivered, pendingMessages } from '../core/inbox.js';
import type { TranscriptWriter } from './transcript.js';

/** The inbox key a Studio-run agent reads; the CLI launchers get the same run id in env. */
export function runInboxKey(runId: string): string {
  return `run:${runId}`;
}

function frame(at: string, text: string): string {
  return `Message from the owner (sent ${at}): ${text}`;
}

/**
 * Takes the owner messages waiting for a run, marks each delivered at this step,
 * writes an owner transcript event, and returns the framed texts to inject.
 */
export function takeRunMessages(
  root: string,
  runId: string,
  step: number,
  transcript: TranscriptWriter | null,
): string[] {
  const key = runInboxKey(runId);
  const texts: string[] = [];
  for (const message of pendingMessages(root, key)) {
    markDelivered(root, key, message.id, step, 'runner');
    transcript?.write('owner', { messageId: message.id, text: message.text, via: 'runner', deliveredStep: step });
    texts.push(frame(message.at, message.text));
  }
  return texts;
}
