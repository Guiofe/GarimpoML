const cheerio = require('cheerio');
const { robustFetchText } = require('../core/fetchLayer');
const { AggregatorError, ERROR_TYPES } = require('../core/errors');
const { normalizeItem } = require('../core/normalize');

function extractPrice(text) {
  const m = (text || '').match(/(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)/);
  if (!m) return 0;
  return Number(m[1].replace(/\./g, '').replace(',', '.')) || 0;
}

function validateParsing(html, parsedItems, marker) {
  if ((html || '').includes(marker) && parsedItems.length === 0) {
    throw new AggregatorError(ERROR_TYPES.PARSING_BROKEN, `ML parser broken: marker=${marker}`, { marker });
  }
}

function detectBlockedMLHtml(html) {
  const h = (html || '').toLowerCase();
  return h.includes('pardon our interruption') ||
    h.includes('verify you are a human') ||
    h.includes('access denied') ||
    h.includes('captcha');
}

async function parseMLApi(query, debugState, forceUsed = true) {
  const url = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(query)}&limit=50${forceUsed ? '&condition=used' : ''}`;
  const { text, debugEntry } = await robustFetchText({
    source: 'ML',
    method: 'api',
    url,
    headers: {
      'Accept': 'application/json',
      'Referer': 'https://www.mercadolivre.com.br/'
    },
    debug: true
  });
  const payload = JSON.parse(text);
  const items = (payload.results || []).map(item => normalizeItem('ML', {
    title: item.title,
    price: item.price,
    condition: item.condition === 'used' ? 'used' : 'unknown',
    url: item.permalink,
    image: (item.thumbnail || '').replace('http://', 'https://'),
    location: item.address ? `${item.address.city_name || ''}, ${item.address.state_name || ''}` : ''
  }));
  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);
  return items;
}

async function parseMLHtml(query, debugState) {
  const url = `https://lista.mercadolivre.com.br/${encodeURIComponent(query)}`;
  const { text, debugEntry } = await robustFetchText({
    source: 'ML',
    method: 'html',
    url,
    debug: true
  });
  const $ = cheerio.load(text);
  if (detectBlockedMLHtml(text)) {
    debugEntry.errorType = ERROR_TYPES.BLOCKED;
    debugState.push(debugEntry);
    throw new AggregatorError(ERROR_TYPES.BLOCKED, 'ML html blocked by anti-bot');
  }
  const items = [];
  $('li.ui-search-layout__item, .poly-card').each((_, el) => {
    const $el = $(el);
    const title = $el.find('h2, .poly-component__title').first().text().trim();
    const itemUrl = $el.find('a[href*="mercadolivre.com.br"]').first().attr('href') || '';
    if (!title || !itemUrl) return;
    const price = extractPrice($el.find('.andes-money-amount__fraction').first().text());
    const image = $el.find('img[data-src], img[src]').first().attr('data-src') || $el.find('img[src]').first().attr('src') || '';
    items.push(normalizeItem('ML', { title, price, url: itemUrl, image, condition: 'unknown' }));
  });
  validateParsing(text, items, 'ui-search');
  if (items.length === 0) {
    throw new AggregatorError(ERROR_TYPES.EMPTY_RESPONSE, 'ML html returned zero parsed items');
  }
  debugEntry.parsedItems = items.length;
  debugState.push(debugEntry);
  return items;
}

async function parseMLPuppeteer(query, debugState) {
  let puppeteer;
  try {
    puppeteer = require('puppeteer');
  } catch (_) {
    throw new AggregatorError(ERROR_TYPES.BLOCKED, 'ML blocked and puppeteer fallback unavailable (install puppeteer)');
  }

  const finalUrl = `https://lista.mercadolivre.com.br/${encodeURIComponent(query)}`;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto(finalUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('li.ui-search-layout__item, .poly-card', { timeout: 15000 }).catch(() => null);
    const items = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('li.ui-search-layout__item, .poly-card'));
      return nodes.map((node) => {
        const title = node.querySelector('h2, .poly-component__title')?.textContent?.trim() || '';
        const url = node.querySelector('a[href*="mercadolivre.com.br"]')?.href || '';
        const p = node.querySelector('.andes-money-amount__fraction')?.textContent || '';
        const image = node.querySelector('img')?.getAttribute('data-src') || node.querySelector('img')?.src || '';
        const price = Number((p || '').replace(/\./g, '').replace(',', '.')) || 0;
        return { title, url, image, price };
      }).filter(i => i.title && i.url);
    });
    debugState.push({
      source: 'ML',
      method: 'browser',
      finalUrl,
      status: 200,
      htmlSize: 0,
      parsedItems: items.length,
      errorType: null
    });
    return items.map(item => normalizeItem('ML', { ...item, condition: 'unknown' }));
  } finally {
    await browser.close();
  }
}

async function searchML(query, debugState) {
  let usedApiError = null;
  try {
    const usedItems = await parseMLApi(query, debugState, true);
    if (usedItems.length > 0) return usedItems;
  } catch (err) {
    usedApiError = err;
    const msg = err.message || '';
    if (!msg.includes('403') && err.type !== ERROR_TYPES.BLOCKED) throw err;
  }

  try {
    const anyConditionItems = await parseMLApi(query, debugState, false);
    if (anyConditionItems.length > 0) return anyConditionItems;
  } catch (err) {
    // if both API attempts failed with hard errors, keep the first meaningful one
    if (!usedApiError) usedApiError = err;
  }

  try {
    return await parseMLHtml(query, debugState);
  } catch (err) {
    if (err.type === ERROR_TYPES.PARSING_BROKEN) throw err;
  }
  return parseMLPuppeteer(query, debugState);
}

module.exports = { searchML };
