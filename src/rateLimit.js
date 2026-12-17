'use strict';

function createLimiter({ windowMs, max }) {
  const entries = new Map();

  function prune(now) {
    for (const [key, entry] of entries) {
      if (now - entry.first > windowMs) entries.delete(key);
    }
  }

  return {
    isBlocked(key, now = Date.now()) {
      const entry = entries.get(key);
      if (!entry) return false;
      if (now - entry.first > windowMs) {
        entries.delete(key);
        return false;
      }
      return entry.count >= max;
    },
    recordFailure(key, now = Date.now()) {
      if (entries.size > 5000) prune(now);
      const entry = entries.get(key);
      if (!entry || now - entry.first > windowMs) {
        entries.set(key, { count: 1, first: now });
      } else {
        entry.count += 1;
      }
    },
    clear(key) {
      entries.delete(key);
    },
    retryAfterSeconds(key, now = Date.now()) {
      const entry = entries.get(key);
      if (!entry) return 0;
      return Math.max(1, Math.ceil((entry.first + windowMs - now) / 1000));
    },
    prune
  };
}

module.exports = { createLimiter };
