const ERROR_TYPES = {
  NETWORK_ERROR: 'NETWORK_ERROR',
  BLOCKED: 'BLOCKED',
  EMPTY_RESPONSE: 'EMPTY_RESPONSE',
  PARSING_BROKEN: 'PARSING_BROKEN',
  SOURCE_FAILED: 'SOURCE_FAILED'
};

class AggregatorError extends Error {
  constructor(type, message, metadata = {}) {
    super(message);
    this.name = 'AggregatorError';
    this.type = type;
    this.metadata = metadata;
  }
}

function classifyFetchError(err, html = '') {
  const msg = `${err?.message || ''} ${html || ''}`.toLowerCase();
  if (msg.includes('captcha') || msg.includes('unusual traffic') || msg.includes('detected unusual') || msg.includes('robot')) {
    return ERROR_TYPES.BLOCKED;
  }
  if (msg.includes('timed out') || msg.includes('timeout') || msg.includes('fetch failed') || msg.includes('econnreset') || msg.includes('econnrefused')) {
    return ERROR_TYPES.NETWORK_ERROR;
  }
  if (!html || html.trim().length === 0) {
    return ERROR_TYPES.EMPTY_RESPONSE;
  }
  return ERROR_TYPES.SOURCE_FAILED;
}

module.exports = {
  ERROR_TYPES,
  AggregatorError,
  classifyFetchError
};
