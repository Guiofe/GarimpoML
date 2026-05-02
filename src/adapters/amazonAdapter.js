const { robustFetchText } = require('../core/fetchLayer');
const { AggregatorError, ERROR_TYPES } = require('../core/errors');
const { normalizeItem } = require('../core/normalize');

function parsePrice(text) {
  const m = (text || '').match(/R\$\s*([\d.,]+)/);
  if (!m) {
    const m2 = (text || '').match(/(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)/);
    if (!m2) return 0;
    return Number(m2[1].replace(/\./g, '').replace(',', '.')) || 0;
  }
  return Number(m[1].replace(/\./g, '').replace(',', '.')) || 0;
}

async function searchAmazonViaSerpApi(query, debugState) {
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) throw new AggregatorError(ERROR_TYPES.BLOCKED, 'Amazon requires SERPAPI_KEY for Google search fallback');

  const searchQuery = `site:amazon.com.br "${query}"`;
  const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(searchQuery)}&google_domain=google.com.br&gl=br&hl=pt-br&num=20&api_key=${apiKey}`;
  const { text, debugEntry } = await robustFetchText({ source: 'AMAZON', method: 'serpapi', url, debug: true });

  const payload = JSON.parse(text);
  const organic = payload.organic_results || [];
  const items = [];

  for (const r of organic) {
    const link = r.link || '';
    // Must be an Amazon product page (not search/category pages)
    if (!link.includes('amazon.com.br')) continue;
    if (link.includes('/s?') || link.includes('/s/') || link.includes('google.com')) continue;

    const title = (r.title || '').replace(/ - Amazon.*$/i, '').replace(/ \| Amazon.*$/i, '').trim();
    if (!title) continue;

    const snippet = r.snippet || '';
    const price = parsePrice(title + ' ' + snippet);

    // Detect product condition
    const textContent = (title + ' ' + snippet).toLowerCase();
    let condition = 'new';
    if (textContent.includes('usado') || textContent.includes('recondicionado')) condition = 'used';
    else if (textContent.includes('seminovo') || textContent.includes('semi novo')) condition = 'used';

    items.push(normalizeItem('AMAZON', {
      title,
      price,
      condition,
      url: link,
      image: '',
      location: '',
      snippet: snippet.slice(0, 150)
    }));
  }

  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);

  if (items.length === 0) {
    // Fallback: broader search without quotes
    const fallbackUrl = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent('site:amazon.com.br ' + query)}&google_domain=google.com.br&gl=br&hl=pt-br&num=20&api_key=${apiKey}`;
    const { text: text2, debugEntry: debugEntry2 } = await robustFetchText({ source: 'AMAZON', method: 'serpapi_fallback', url: fallbackUrl, debug: true });
    const payload2 = JSON.parse(text2);
    const organic2 = payload2.organic_results || [];

    for (const r of organic2) {
      const link = r.link || '';
      if (!link.includes('amazon.com.br')) continue;
      if (link.includes('/s?') || link.includes('/s/') || link.includes('google.com')) continue;

      const title = (r.title || '').replace(/ - Amazon.*$/i, '').replace(/ \| Amazon.*$/i, '').trim();
      if (!title) continue;

      const snippet = r.snippet || '';
      const price = parsePrice(title + ' ' + snippet);

      const textContent = (title + ' ' + snippet).toLowerCase();
      let condition = 'new';
      if (textContent.includes('usado') || textContent.includes('recondicionado')) condition = 'used';

      items.push(normalizeItem('AMAZON', {
        title,
        price,
        condition,
        url: link,
        image: '',
        location: '',
        snippet: snippet.slice(0, 150)
      }));
    }

    debugEntry2.parsedItems = items.length;
    debugState.push(debugEntry2);
  }

  if (items.length === 0) {
    throw new AggregatorError(ERROR_TYPES.EMPTY_RESPONSE, 'Amazon returned zero results via SerpAPI');
  }

  return items;
}

async function searchAmazon(query, debugState) {
  return searchAmazonViaSerpApi(query, debugState);
}

module.exports = { searchAmazon };
