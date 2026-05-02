const cache = new Map();
const { config } = require('./config');
const DEFAULT_TTL_MS = config.cacheTtlMs;

function getFromCache(key) {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() > item.expiresAt) {
    cache.delete(key);
    return null;
  }
  return item.value;
}

function setInCache(key, value, ttlMs = DEFAULT_TTL_MS) {
  cache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs
  });
}

module.exports = {
  getFromCache,
  setInCache,
  DEFAULT_TTL_MS
};
