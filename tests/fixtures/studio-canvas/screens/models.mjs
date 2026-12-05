// Answers for the models screen: one provider per request, as the canvas sample shows them.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const all = base['/api/pipeline/providers'].providers;

export default {
  '/api/pipeline/providers': (url) => {
    const id = url.searchParams.get('provider');
    return { ok: true, providers: id ? all.filter((p) => p.id === id) : all };
  }
};
