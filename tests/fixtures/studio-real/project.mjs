// Untidy answers for the real-data run: ids where names belong, fractions, ISO dates.
import { baseAnswers } from '../studio-canvas/base.mjs';

export const MESSY_MODEL = 'run-9f3c2a71b0';

export function messyAnswers() {
  const answers = baseAnswers();
  const providers = answers['/api/pipeline/providers'];
  const agents = answers['/api/pipeline/agents'];
  if (Array.isArray(agents.agents)) agents.agents.forEach((a) => { a.model = MESSY_MODEL; });
  if (Array.isArray(providers.providers)) providers.providers.forEach((p) => { p.model = MESSY_MODEL; });
  return answers;
}
