const { searchML } = require('./adapters/mlAdapter');
const { searchOLX } = require('./adapters/olxAdapter');
const { searchGoogle } = require('./adapters/googleAdapter');
const { searchAmazon } = require('./adapters/amazonAdapter');
const { searchBingFallback } = require('./adapters/bingFallbackAdapter');
const { buildQueryVariants } = require('./core/queryStrategy');
const { dedupeItems } = require('./core/dedupe');
const { getFromCache, setInCache } = require('./core/cache');
const { AggregatorError, ERROR_TYPES } = require('./core/errors');
const { config } = require('./core/config');

async function runSourceWithQueryFallback(sourceName, query, searchFn, debugState) {
  const variants = buildQueryVariants(query);
  let lastErr = null;

  for (const variant of variants) {
    try {
      // Add per-variant timeout to avoid long waits on a single source
      const timeoutMs = 7000; // 7s per variant
      const items = await Promise.race([
        searchFn(variant, debugState),
        new Promise((_, reject) => setTimeout(
          () => reject(new AggregatorError(ERROR_TYPES.NETWORK_ERROR, `${sourceName} timeout`, { source: sourceName, query: variant })),
          timeoutMs
        ))
      ]);
      if (items.length > 0) {
        return { ok: true, queryUsed: variant, items };
      }
      lastErr = new AggregatorError(
        ERROR_TYPES.EMPTY_RESPONSE,
        `${sourceName} returned empty for variant "${variant}"`,
        { source: sourceName, query: variant }
      );
    } catch (err) {
      lastErr = err;
    }
  }

  return { ok: false, queryUsed: variants[variants.length - 1], items: [], error: lastErr, sourceName };
}

async function aggregateProducts(query, { limit = 50, debug = false, minPrice = null, maxPrice = null } = {}) {
  const cacheKey = `agg:${query}:${limit}:${minPrice || '*'}:${maxPrice || '*'}`;
  const cached = getFromCache(cacheKey);
  if (cached) return { ...cached, cached: true };

  const debugState = [];

  const disabledSourceResult = (name) => ({
    ok: false,
    queryUsed: query,
    items: [],
    error: new AggregatorError(ERROR_TYPES.SOURCE_FAILED, `${name} disabled by configuration`)
  });

  const [mlRes, olxRes, googleRes, amazonRes] = await Promise.all([
    config.sources.ML ? runSourceWithQueryFallback('ML', query, searchML, debugState) : disabledSourceResult('ML'),
    config.sources.OLX ? runSourceWithQueryFallback('OLX', query, searchOLX, debugState) : disabledSourceResult('OLX'),
    config.sources.GOOGLE ? runSourceWithQueryFallback('GOOGLE', query, searchGoogle, debugState) : disabledSourceResult('GOOGLE'),
    config.sources.AMAZON ? runSourceWithQueryFallback('AMAZON', query, searchAmazon, debugState) : disabledSourceResult('AMAZON')
  ]);

  const sourceResults = {
    ML: mlRes,
    OLX: olxRes,
    GOOGLE: googleRes,
    AMAZON: amazonRes
  };

  const errors = Object.entries(sourceResults)
    .filter(([, res]) => !res.ok)
    .map(([source, res]) => ({
      source,
      queryUsed: res.queryUsed,
      type: res.error?.type || 'SOURCE_FAILED',
      message: res.error?.message || 'Unknown source failure'
    }));

  let merged = [
    ...mlRes.items,
    ...olxRes.items,
    ...googleRes.items,
    ...amazonRes.items
  ];

  // Apply server-side price filtering
  if (minPrice !== null || maxPrice !== null) {
    merged = merged.filter(item => {
      if (item.price <= 0) return false;
      if (minPrice !== null && item.price < minPrice) return false;
      if (maxPrice !== null && item.price > maxPrice) return false;
      return true;
    });
  }

  if (merged.length === 0) {
    try {
      const fallbackItems = await searchBingFallback(query, debugState);
      merged = [...fallbackItems];
    } catch (err) {
      errors.push({
        source: 'FALLBACK',
        queryUsed: query,
        type: err?.type || 'SOURCE_FAILED',
        message: err?.message || 'Fallback source failed'
      });
    }
  }

  merged = dedupeItems(merged).slice(0, limit);
  const hasResults = merged.length > 0;

  // Count fallback sources separately
  const fallbackSources = ['FALLBACK', 'BING_FALLBACK', 'MAGALU', 'KABUM', 'SHOPEE', 'AMERICANAS', 'CASAS_BAHIA'];
  const fallbackCount = merged.filter(x => fallbackSources.includes(x.source)).length;

  const response = {
    success: hasResults,
    partial: errors.length > 0,
    error: hasResults ? null : (errors.length ? 'BLOCKED_OR_PARSING_FAILED' : 'NO_RESULTS'),
    query,
    totals: {
      ML: mlRes.items.length,
      OLX: olxRes.items.length,
      GOOGLE: googleRes.items.length,
      AMAZON: amazonRes.items.length,
      FALLBACK: fallbackCount,
      unified: merged.length
    },
    results: merged,
    sourceMeta: {
      ML: { ok: mlRes.ok, queryUsed: mlRes.queryUsed },
      OLX: { ok: olxRes.ok, queryUsed: olxRes.queryUsed },
      GOOGLE: { ok: googleRes.ok, queryUsed: googleRes.queryUsed },
      AMAZON: { ok: amazonRes.ok, queryUsed: amazonRes.queryUsed }
    },
    errors,
    warning: errors.length > 0
      ? 'Algumas fontes falharam; exibindo resultados disponíveis.'
      : null
  };

  if (debug) response.debug = debugState;
  setInCache(cacheKey, response);
  return response;
}

module.exports = { aggregateProducts };
