// Pure helpers for the per-suite timing file and its printout.
export function buildTimingsFile({ commit, mode, jobs, totalMs, startupMs, suites }) {
  return {
    v: 1,
    at: new Date().toISOString(),
    commit,
    mode,
    jobs,
    totalMs,
    startupMs,
    suites: suites.map((s) => ({ name: s.name, ms: s.ms, code: s.code })),
  };
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatSlowest(file, count) {
  const slowest = [...file.suites].sort((a, b) => b.ms - a.ms).slice(0, count);
  const lines = [`Slowest ${slowest.length} suites:`];
  for (const s of slowest) lines.push(`  ${seconds(s.ms).padStart(8)}  ${s.name}`);
  lines.push(`Total: ${seconds(file.totalMs)} (${file.mode}, ${file.jobs} job(s))`);
  const share = file.totalMs > 0 ? Math.round((file.startupMs / file.totalMs) * 100) : 0;
  lines.push(`Runner start-up (estimated): ${seconds(file.startupMs)}, ${share}% of total`);
  return lines;
}
