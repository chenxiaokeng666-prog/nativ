// Runs one screen of the built Studio on untidy answers and reads the words on it.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FIXTURE_DIR } from './server.mjs';
import { textIssues } from './text-rules.mjs';

export async function loadMessyAnswers() {
  const file = path.join(FIXTURE_DIR, '..', 'studio-real', 'project.mjs');
  const mod = await import(pathToFileURL(file).href);
  return mod.messyAnswers();
}

export async function messyIssues(page, screen) {
  const text = await page.evaluate(`document.querySelector('main#main')?.innerText || ''`);
  return textIssues(screen, text);
}
