const cheerio = require('cheerio');
const { robustFetchText } = require('../core/fetchLayer');
const { normalizeItem } = require('../core/normalize');

const SHOP_DOMAINS = [
  'mercadolivre.com.br',
  'olx.com.br',
  'amazon.com.br',
  'magazineluiza.com.br',
  'magalu.com',
  'kabum.com.br',
  'shopee.com.br',
  'americanas.com.br',
  'casasbahia.com.br',
  'pontofrio.com.br'
];

function isShopDomain(url) {
  return SHOP_DOMAINS.some(domain => url.includes(domain));
}

function resolveBingRedirect(url) {
  try {
    const u = new URL(url);
    const encoded = u.searchParams.get('u');
    if (!encoded) return url;
    if (encoded.startsWith('a1')) {
      const decoded = Buffer.from(encoded.slice(2), 'base64').toString('utf8');
      if (decoded.startsWith('http')) return decoded;
    }
    return url;
  } catch (_) {
    return url;
  }
}

async function searchSerpApiFallback(query, debugState) {
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) return [];
  const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(query + ' comprar brasil')}&google_domain=google.com.br&gl=br&hl=pt-br&api_key=${apiKey}`;
  const { text, debugEntry } = await robustFetchText({
    source: 'BING_FALLBACK',
    method: 'serpapi_fallback',
    url,
    debug: true
  });

  const payload = JSON.parse(text);
  const organic = payload.organic_results || [];
  const base = organic
    .map((r) => ({
      title: r.title || '',
      url: r.link || '',
      snippet: r.snippet || ''
    }));

  const filtered = base.filter(r => r.title && r.url && isShopDomain(r.url));
  const selected = filtered.length > 0 ? filtered : base.filter(r => r.title && r.url).slice(0, 10);
  const items = selected.map((r) => {
      let source = 'GOOGLE';
      if (r.url.includes('mercadolivre')) source = 'ML';
      else if (r.url.includes('olx')) source = 'OLX';
      else if (r.url.includes('amazon')) source = 'AMAZON';
      return normalizeItem(source, {
        title: r.title,
        price: 0,
        condition: 'unknown',
        url: r.url,
        image: '',
        location: '',
        snippet: r.snippet
      });
    });

  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);
  return items;
}

async function searchBingFallback(query, debugState) {
  try {
    const serpItems = await searchSerpApiFallback(query, debugState);
    if (serpItems.length > 0) return serpItems;
  } catch (_) {
    // keep running with Bing HTML fallback
  }

  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}+comprar+brasil`;
  const { text, debugEntry } = await robustFetchText({
    source: 'BING_FALLBACK',
    method: 'bing_fallback',
    url,
    debug: true
  });

  const $ = cheerio.load(text);
  const items = [];
  $('li.b_algo').each((_, el) => {
    const $el = $(el);
    const title = $el.find('h2').first().text().trim();
    const rawUrl = $el.find('h2 a[href]').first().attr('href') || '';
    const itemUrl = resolveBingRedirect(rawUrl);
    if (!title || !itemUrl) return;
    if (!isShopDomain(itemUrl)) return;

    const snippet = $el.find('.b_caption p').first().text().trim();
    let source = 'FALLBACK';
    if (itemUrl.includes('mercadolivre')) source = 'ML';
    else if (itemUrl.includes('olx')) source = 'OLX';
    else if (itemUrl.includes('amazon')) source = 'AMAZON';
    else if (itemUrl.includes('magazineluiza') || itemUrl.includes('magalu')) source = 'MAGALU';
    else if (itemUrl.includes('kabum')) source = 'KABUM';
    else if (itemUrl.includes('shopee')) source = 'SHOPEE';
    else if (itemUrl.includes('americanas')) source = 'AMERICANAS';
    else if (itemUrl.includes('casasbahia') || itemUrl.includes('pontofrio')) source = 'CASAS_BAHIA';

    items.push(normalizeItem(source, {
      title,
      price: 0,
      condition: 'unknown',
      url: itemUrl,
      image: '',
      location: '',
      snippet
    }));
  });

  if (items.length === 0) {
    $('li.b_algo').slice(0, 10).each((_, el) => {
      const $el = $(el);
      const title = $el.find('h2').first().text().trim();
      const rawUrl = $el.find('h2 a[href]').first().attr('href') || '';
      const itemUrl = resolveBingRedirect(rawUrl);
      if (!title || !itemUrl) return;
      let source = 'FALLBACK';
      if (itemUrl.includes('mercadolivre')) source = 'ML';
      else if (itemUrl.includes('olx')) source = 'OLX';
      else if (itemUrl.includes('amazon')) source = 'AMAZON';
      else if (itemUrl.includes('magazineluiza') || itemUrl.includes('magalu')) source = 'MAGALU';
      else if (itemUrl.includes('kabum')) source = 'KABUM';
      else if (itemUrl.includes('shopee')) source = 'SHOPEE';
      else if (itemUrl.includes('americanas')) source = 'AMERICANAS';
      else if (itemUrl.includes('casasbahia') || itemUrl.includes('pontofrio')) source = 'CASAS_BAHIA';
      items.push(normalizeItem(source, {
        title,
        price: 0,
        condition: 'unknown',
        url: itemUrl,
        image: '',
        location: ''
      }));
    });
  }

  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);
  return items;
}

module.exports = { searchBingFallback };
