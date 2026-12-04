/**
 * In-process keyed lock. Operations that read existing data and then write based
 * on it (seating generation, duty generation, layout versions, coordinator ranks)
 * run one at a time per key, so two simultaneous requests can't both see the
 * same "free" seats / faculty / version number.
 *
 * The backend runs as a single Node process; if it is ever scaled to several
 * processes this needs a database lock instead.
 */
const chains = new Map();

function withLock(key, fn) {
  const previous = chains.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  const tail = previous.then(() => current);
  chains.set(key, tail);
  return previous
    .then(() => fn())
    .finally(() => {
      release();
      if (chains.get(key) === tail) chains.delete(key);
    });
}

/** Several keys at once (taken in sorted order so two callers can't deadlock). */
function withLocks(keys, fn) {
  const sorted = [...new Set(keys)].sort();
  const run = (i) => (i >= sorted.length ? fn() : withLock(sorted[i], () => run(i + 1)));
  return run(0);
}

module.exports = { withLock, withLocks };
