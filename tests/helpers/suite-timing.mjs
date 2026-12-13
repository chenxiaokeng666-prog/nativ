// Pure helpers for the per-suite timing file and its printout.
// A serial run records its own total; a parallel run carries the previous serial total.
export function buildTimingsFile({
  commit, mode, jobs, totalMs, startupMs, suites, previousSerialMs,
}) {
  const serialTotalMs = mode === 'serial' ? totalMs : previousSerialMs;
  const extra = serialTotalMs === undefined ? {} : { serialTotalMs };
  return {
    v: 1,
    at: new Date().toISOString(),
    commit,
    mode,
    jobs,
    totalMs,
    startupMs,
    suites: suites.map((s) => ({ name: s.name, ms: s.ms, code: s.code })),
    ...extra,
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

function minutes(ms) {
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}m${String(total % 60).padStart(2, '0')}s`;
}

export function formatWallTime(file) {
  if (file.mode !== 'parallel') return `Wall time ${minutes(file.totalMs)} (serial)`;
  const own = `Wall time ${minutes(file.totalMs)} (parallel, ${file.jobs} jobs)`;
  if (file.serialTotalMs === undefined) return own;
  return `${own}; last serial run ${minutes(file.serialTotalMs)}`;
}
