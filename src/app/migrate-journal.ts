// The remove-old journal: which folder moves are done, so a re-run can finish or roll back.
import fs from 'node:fs';
import path from 'node:path';

export interface JournalEntry {
  from: string;
  to: string;
  status: 'pending' | 'done';
}

export interface Journal {
  status: 'moving' | 'done' | 'rolled-back';
  entries: JournalEntry[];
}

export function journalPath(home: string, projectId: string): string {
  return path.join(home, 'projects', projectId, 'remove-old.journal.json');
}

export function readJournal(home: string, projectId: string): Journal | null {
  const file = journalPath(home, projectId);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Journal;
}

export function writeJournal(home: string, projectId: string, journal: Journal): void {
  const file = journalPath(home, projectId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(journal, null, 2));
}
