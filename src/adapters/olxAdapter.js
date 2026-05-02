const cheerio = require('cheerio');
const { robustFetchText } = require('../core/fetchLayer');
const { AggregatorError, ERROR_TYPES } = require('../core/errors');
const { normalizeItem } = require('../core/normalize');

function parseBRL(text) {
  const m = (text || '').match(/(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)/);
  if (!m) return 0;
  return Number(m[1].replace(/\./g, '').replace(',', '.')) || 0;
}

async function searchOLXviaSerpApi(query, debugState) {
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) throw new AggregatorError(ERROR_TYPES.BLOCKED, 'OLX requires SERPAPI_KEY for Google search fallback');

  const excludeTerms = '-defeito -quebrado -sucata -pecas -"não funciona" -"para conserto"';
  const searchQuery = `site:olx.com.br "${query}" usado ${excludeTerms}`;
  const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(searchQuery)}&google_domain=google.com.br&gl=br&hl=pt-br&num=20&api_key=${apiKey}`;
  const { text, debugEntry } = await robustFetchText({ source: 'OLX', method: 'serpapi', url, debug: true });

  const payload = JSON.parse(text);
  const organic = payload.organic_results || [];
  const items = [];

  for (const r of organic) {
    const link = r.link || '';
    if (!link.includes('olx.com.br')) continue;
    if (link.includes('google.com')) continue;
    // Skip category/listing pages, keep only product pages
    if (link.includes('/brasil') || link.includes('/ brasil')) continue;

    const title = (r.title || '').replace(' - OLX', '').replace(' | OLX', '').trim();
    if (!title) continue;

    const snippet = r.snippet || '';
    const price = parseBRL(title + ' ' + snippet);

    items.push(normalizeItem('OLX', {
      title,
      price,
      condition: 'used',
      url: link,
      image: '',
      location: '',
      snippet: snippet.slice(0, 150)
    }));
  }

  if (items.length === 0) {
    // Fallback: broader search without exclude terms
    const fallbackUrl = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent('site:olx.com.br ' + query)}&google_domain=google.com.br&gl=br&hl=pt-br&num=20&api_key=${apiKey}`;
    const { text: text2, debugEntry: debugEntry2 } = await robustFetchText({ source: 'OLX', method: 'serpapi_fallback', url: fallbackUrl, debug: true });
    const payload2 = JSON.parse(text2);
    const organic2 = payload2.organic_results || [];

    for (const r of organic2) {
      const link = r.link || '';
      if (!link.includes('olx.com.br')) continue;
      if (link.includes('google.com')) continue;
      if (link.includes('/brasil') || link.includes('/ brasil')) continue;

      const title = (r.title || '').replace(' - OLX', '').replace(' | OLX', '').trim();
      if (!title) continue;

      const snippet = r.snippet || '';
      const price = parseBRL(title + ' ' + snippet);

      items.push(normalizeItem('OLX', {
        title,
        price,
        condition: 'used',
        url: link,
        image: '',
        location: '',
        snippet: snippet.slice(0, 150)
      }));
    }
  }

  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);

  if (items.length === 0) {
    throw new AggregatorError(ERROR_TYPES.EMPTY_RESPONSE, 'OLX returned zero results via SerpAPI');
  }

  return items;
}

async function searchOLX(query, debugState) {
  return searchOLXviaSerpApi(query, debugState);
}

module.exports = { searchOLX };
