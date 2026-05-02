const { robustFetchText } = require('../core/fetchLayer');
const { AggregatorError, ERROR_TYPES } = require('../core/errors');
const { normalizeItem } = require('../core/normalize');

function parsePrice(text) {
  const m = (text || '').match(/R\$\s*([\d.,]+)/);
  if (!m) return 0;
  return Number(m[1].replace(/\./g, '').replace(',', '.')) || 0;
}

async function searchGoogleSerpApi(query, debugState) {
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) throw new AggregatorError(ERROR_TYPES.BLOCKED, 'Google requires SERPAPI_KEY');

  const url = `https://serpapi.com/search.json?engine=google_shopping&q=${encodeURIComponent(query)}&google_domain=google.com.br&gl=br&hl=pt-br&num=30&api_key=${apiKey}`;
  const { text, debugEntry } = await robustFetchText({ source: 'GOOGLE', method: 'serpapi_shopping', url, debug: true });

  const payload = JSON.parse(text);
  const shoppingResults = payload.shopping_results || [];

  // SerpAPI may return shopping_results with inline products or a list
  const items = [];
  for (const r of shoppingResults) {
    const title = r.title || '';
    const link = r.link || '';
    if (!title) continue;

    items.push(normalizeItem('GOOGLE', {
      title,
      price: parsePrice(r.price || ''),
      url: link,
      image: r.thumbnail || r.image || '',
      condition: 'new',
      source_detail: r.source?.name || '',
      rating: r.rating || null,
      reviews: r.reviews || null
    }));
  }

  // If shopping_results is flat with nested structure, try alternative paths
  if (items.length === 0 && payload.organic_results) {
    for (const r of payload.organic_results) {
      const title = r.title || '';
      const link = r.link || '';
      if (!title || !link) continue;

      const snippet = r.snippet || '';
      const price = parsePrice(snippet);

      items.push(normalizeItem('GOOGLE', {
        title,
        price,
        url: link,
        image: '',
        condition: 'new',
        snippet: snippet.slice(0, 150)
      }));
    }
  }

  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);

  if (items.length === 0) {
    throw new AggregatorError(ERROR_TYPES.EMPTY_RESPONSE, 'Google SerpAPI returned zero results');
  }

  return items;
}

async function searchGoogleZenRows(query, debugState) {
  const apiKey = process.env.ZENROWS_API_KEY;
  if (!apiKey) throw new AggregatorError(ERROR_TYPES.BLOCKED, 'Google blocked and ZENROWS_API_KEY missing');

  const target = `https://www.google.com/search?q=${encodeURIComponent(query)}&tbm=shop&hl=pt-BR&gl=br&num=20`;
  const url = `https://api.zenrows.com/v1/?apikey=${apiKey}&url=${encodeURIComponent(target)}&js_render=true&premium_proxy=true`;
  const { text, debugEntry } = await robustFetchText({ source: 'GOOGLE', method: 'zenrows', url, debug: true });

  // ZenRows returns rendered HTML; parse it
  const cheerio = require('cheerio');
  const $ = cheerio.load(text);
  const items = [];
  $('div.sh-dgr__grid-result, div.sh-dlr__list-result, div[data-docid], a.shntl').each((_, el) => {
    const $el = $(el);
    const title = $el.find('h3, h4').first().text().trim() || $el.text().trim().slice(0, 80);
    const link = $el.find('a[href]').first().attr('href') || $el.attr('href') || '';
    if (!title || !link) return;
    items.push(normalizeItem('GOOGLE', {
      title,
      price: parsePrice($el.text()),
      url: link.startsWith('http') ? link : `https://www.google.com${link}`,
      image: $el.find('img[src]').first().attr('src') || '',
      condition: 'new'
    }));
  });

  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);

  if (items.length === 0) {
    throw new AggregatorError(ERROR_TYPES.PARSING_BROKEN, 'ZenRows returned zero parsable items');
  }

  return items;
}

async function searchGoogle(query, debugState) {
  // Primary: SerpAPI Shopping
  try {
    return await searchGoogleSerpApi(query, debugState);
  } catch (err) {
    // Fallback: ZenRows
    try {
      return await searchGoogleZenRows(query, debugState);
    } catch (_) {
      throw err; // rethrow original error
    }
  }
}

module.exports = { searchGoogle };
