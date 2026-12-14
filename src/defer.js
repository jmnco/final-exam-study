const jobs = new Map();

export function deferWrite(id, fn, ms = 120) {
  const existing = jobs.get(id);
  if (existing) clearTimeout(existing.timer);
  const timer = setTimeout(() => {
    jobs.delete(id);
    fn();
  }, ms);
  jobs.set(id, { timer, fn });
}

export function cancelWrite(id) {
  const existing = jobs.get(id);
  if (!existing) return;
  clearTimeout(existing.timer);
  jobs.delete(id);
}

export function flushWrites() {
  for (const [id, job] of jobs) {
    clearTimeout(job.timer);
    jobs.delete(id);
    job.fn();
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushWrites);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushWrites();
  });
}
