function parseBool(value, fallback = true) {
  if (value === undefined || value === null || value === '') return fallback;
  const normalized = String(value).toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(normalized);
}

function parseList(value) {
  if (!value) return [];
  return String(value).split(',').map(v => v.trim()).filter(Boolean);
}

const config = {
  sources: {
    ML: parseBool(process.env.SOURCE_ML, true),
    OLX: parseBool(process.env.SOURCE_OLX, true),
    GOOGLE: parseBool(process.env.SOURCE_GOOGLE, true),
    AMAZON: parseBool(process.env.SOURCE_AMAZON, true)
  },
  proxyUrls: parseList(process.env.PROXY_URLS),
  cacheTtlMs: Number(process.env.CACHE_TTL_MS || 7 * 60 * 1000),
  fetchTimeoutMs: Number(process.env.FETCH_TIMEOUT_MS || 12000)
};

module.exports = { config };
