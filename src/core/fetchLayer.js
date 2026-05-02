const { AggregatorError, ERROR_TYPES, classifyFetchError } = require('./errors');
const { config } = require('./config');

let ProxyAgent;
try {
  ({ ProxyAgent } = require('undici'));
} catch (_) {
  ProxyAgent = null;
}

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
];

function pickUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function makeHeaders(extraHeaders = {}) {
  return {
    'User-Agent': pickUserAgent(),
    'Accept': 'text/html,application/json,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache',
    ...extraHeaders
  };
}

function createDebugEntry(base) {
  return {
    source: base.source,
    method: base.method,
    finalUrl: base.finalUrl,
    status: base.status || null,
    htmlSize: base.htmlSize || 0,
    parsedItems: base.parsedItems || 0,
    errorType: base.errorType || null
  };
}

function pickProxyUrl() {
  if (!config.proxyUrls.length) return null;
  return config.proxyUrls[Math.floor(Math.random() * config.proxyUrls.length)];
}

async function robustFetchText({
  source,
  method,
  url,
  timeoutMs = 12000,
  retries = 2,
  backoffBaseMs = 500,
  headers = {},
  debug = false,
  useProxy = false
}) {
  let lastErr;
  let debugEntry = createDebugEntry({ source, method, finalUrl: url });
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const proxyUrl = useProxy ? pickProxyUrl() : null;
      const dispatcher = proxyUrl && ProxyAgent ? new ProxyAgent(proxyUrl) : undefined;
      const resp = await fetch(url, {
        headers: makeHeaders(headers),
        signal: AbortSignal.timeout(timeoutMs || config.fetchTimeoutMs),
        dispatcher
      });
      const text = await resp.text();
      debugEntry.status = resp.status;
      debugEntry.htmlSize = text.length;
      if (proxyUrl) debugEntry.proxyUrl = proxyUrl;

      if (!resp.ok) {
        const eType = resp.status === 403 || resp.status === 429 ? ERROR_TYPES.BLOCKED : ERROR_TYPES.NETWORK_ERROR;
        throw new AggregatorError(eType, `${source} HTTP ${resp.status}`, { url, status: resp.status, bodySample: text.slice(0, 500) });
      }

      if (!text || text.trim().length === 0) {
        throw new AggregatorError(ERROR_TYPES.EMPTY_RESPONSE, `${source} empty response`, { url });
      }

      if (debug) {
        return { text, debugEntry };
      }
      return { text, debugEntry: null };
    } catch (err) {
      lastErr = err instanceof AggregatorError ? err : new AggregatorError(classifyFetchError(err), err.message, { url });
      debugEntry.errorType = lastErr.type;
      if (attempt < retries) {
        await sleep(backoffBaseMs * (2 ** attempt));
      }
    }
  }
  throw Object.assign(lastErr, { debugEntry });
}

module.exports = {
  robustFetchText,
  createDebugEntry
};
