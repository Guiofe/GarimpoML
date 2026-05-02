require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const cheerio = require('cheerio');
const { aggregateProducts } = require('./src/aggregator');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

// ── Cache simples em memória (TTL 5min) ──
const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000;

function getCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL) { cache.delete(key); return null; }
  return entry.data;
}
function setCache(key, data) {
  cache.set(key, { data, ts: Date.now() });
  if (cache.size > 200) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

// ── Palavras de filtro ──
const PALAVRAS_EXCLUIR = [
  'defeito','quebrado','quebrada','peças','pecas','sucata',
  'não liga','nao liga','para conserto','reparar','reparo',
  'avaria','avariado','avariada','não funciona','nao funciona',
  'com problema','leia a descrição','leia descricao','no estado',
  'retirada de peças','retirada de pecas','tela trincada',
  'tela quebrada','display quebrado','sem tela','sem funcionar',
  'travado','travada','bloqueado','bloqueada','icloud bloqueado'
];

const PALAVRAS_PRIORIDADE = [
  'funcionando','funciona perfeitamente','testado','testada',
  'perfeito estado','perfeito','sem detalhes','impecável','impecavel',
  'zero defeito','conservado','conservada','excelente estado',
  'ótimo estado','otimo estado','original','completo','completa',
  'revisado','revisada','seminovo','seminova','semi novo','semi nova',
  'bem cuidado','bem cuidada','pouco uso','pouco usado','pouco usada'
];

const CATEGORIAS_ELETRONICOS = ['MLB1051','MLB1648','MLB1000','MLB1574','MLB1499','MLB1144'];
const PRECO_MINIMO_ELETRONICOS = 50;

function contemPalavra(texto, lista) {
  const t = ' ' + texto.toLowerCase() + ' ';
  return lista.some(p => t.includes(' ' + p + ' '));
}

function formatErr(err) {
  if (!err) return 'erro desconhecido';
  if (err.name === 'TimeoutError') return 'timeout';
  if (err.cause?.code) return `${err.message} (${err.cause.code})`;
  return err.message || String(err);
}

async function fetchComRetry(url, options = {}, retries = 1) {
  let lastErr;
  for (let tentativa = 0; tentativa <= retries; tentativa++) {
    try {
      const resp = await fetch(url, options);
      return resp;
    } catch (err) {
      lastErr = err;
      if (tentativa === retries) break;
      await new Promise(r => setTimeout(r, 350 * (tentativa + 1)));
    }
  }
  throw lastErr;
}

function extrairPreco(texto) {
  if (!texto) return 0;
  // Tenta extrair com R$
  const matchesRS = [...texto.matchAll(/R\$\s*([\d.,]+)/g)];
  if (matchesRS.length > 0) {
    const prices = matchesRS.map(m => parseFloat(m[1].replace(/\./g, '').replace(',', '.'))).filter(v => v > 0 && !isNaN(v));
    if (prices.length > 0) return Math.min(...prices);
  }
  // Tenta achar número que pareça preço isolado (maior que 50)
  const matchesNum = [...texto.matchAll(/\b(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)\b/g)];
  const prices2 = matchesNum.map(m => parseFloat(m[1].replace(/\./g, '').replace(',', '.'))).filter(v => v > 50 && !isNaN(v));
  if (prices2.length > 0) return Math.min(...prices2);
  
  return 0;
}

function calcularPontuacao(item) {
  let pts = 0;
  const titulo = (item.title || '').toLowerCase();
  PALAVRAS_PRIORIDADE.forEach(p => { if (titulo.includes(p)) pts += 2; });
  if (item.shipping?.free_shipping) pts += 1;
  if (item.accepts_mercadopago) pts += 1;
  if (item.seller?.seller_reputation) {
    const lvl = item.seller.seller_reputation.level_id;
    if (lvl === '5_green' || lvl === '4_light_green') pts += 2;
  }
  return pts;
}

// ── Headers realistas para Google ──
const GOOGLE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Accept-Encoding': 'gzip, deflate',
  'DNT': '1',
  'Connection': 'keep-alive',
  'Upgrade-Insecure-Requests': '1'
};

const ML_API_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Origin': 'https://www.mercadolivre.com.br',
  'Referer': 'https://www.mercadolivre.com.br/'
};

async function buscarMLScraping(query, minPrice, maxPrice) {
  const params = new URLSearchParams({ as_word: query });
  if (minPrice) params.set('price', `${minPrice}-*`);
  if (maxPrice) params.set('price', `${minPrice || '*'}-${maxPrice}`);
  const url = `https://lista.mercadolivre.com.br/${encodeURIComponent(query)}?${params.toString()}`;

  const resp = await fetchComRetry(url, { headers: GOOGLE_HEADERS, signal: AbortSignal.timeout(15000) }, 1);
  if (!resp.ok) throw new Error(`ML WEB ${resp.status}`);
  const html = await resp.text();
  const $ = cheerio.load(html);

  const results = [];
  let idx = 0;
  $('li.ui-search-layout__item, .poly-card').each((_, el) => {
    const $el = $(el);
    const link = $el.find('a[href*="mercadolivre.com.br"]').first().attr('href') || '';
    if (!link) return;

    const titulo = $el.find('h2, .poly-component__title').first().text().trim();
    if (!titulo) return;
    if (contemPalavra(titulo, PALAVRAS_EXCLUIR)) return;

    const precoText = $el.find('.andes-money-amount__fraction, .poly-price__current .andes-money-amount__fraction').first().text().trim();
    const preco = extrairPreco(precoText);
    if (minPrice && preco > 0 && preco < minPrice) return;
    if (maxPrice && preco > maxPrice) return;

    const thumb = $el.find('img[src], img[data-src]').first().attr('data-src') || $el.find('img[src]').first().attr('src') || '';
    const localizacao = $el.find('.ui-search-item__location, .poly-component__location').first().text().trim();

    results.push({
      id: `mlw-${idx++}`,
      fonte: 'mercadolivre',
      titulo,
      preco,
      link,
      thumbnail: thumb,
      condicao: 'Não informado',
      freteGratis: $el.text().toLowerCase().includes('frete grátis'),
      localizacao,
      vendedor: '',
      pontuacao: 0,
      snippet: ''
    });
  });

  return results.slice(0, 30);
}

// ══════════════════════════════════════
// ROTA: Busca no Mercado Livre
// ══════════════════════════════════════
async function buscarML(query, minPrice, maxPrice) {
  const cacheKey = `ml:${query}:${minPrice}:${maxPrice}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const baseUrl = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(query)}&limit=50`;
  const buildUrl = (forcarUsado) => {
    let url = baseUrl;
    if (forcarUsado) url += '&condition=used';
    if (minPrice) url += `&price=${minPrice}-*`;
    if (maxPrice) url += (minPrice ? '' : '&price=*') + `-${maxPrice}`;
    if (minPrice && maxPrice) url = `${baseUrl}${forcarUsado ? '&condition=used' : ''}&price=${minPrice}-${maxPrice}`;
    return url;
  };

  const buscarDadosML = async (forcarUsado) => {
    const url = buildUrl(forcarUsado);
    const resp = await fetchComRetry(url, {
      headers: ML_API_HEADERS,
      signal: AbortSignal.timeout(15000)
    }, 1);

    if (!resp.ok) throw new Error(`ML API ${resp.status}`);
    const dados = await resp.json();
    return dados.results || [];
  };

  let mlItems = [];
  try {
    mlItems = await buscarDadosML(true);
    // Fallback: se usado vier vazio, tenta sem filtro de condição.
    if (mlItems.length === 0) {
      mlItems = await buscarDadosML(false);
    }
  } catch (err) {
    const msg = formatErr(err);
    console.error(`❌ Erro ML (${query}): ${msg}`);
    if (msg.includes('ML API 403')) {
      console.log(`↪️ ML API bloqueou (${query}), tentando fallback via web...`);
      mlItems = await buscarMLScraping(query, minPrice, maxPrice);
    } else {
      throw err;
    }
  }

  const aprovados = [];
  for (const item of mlItems) {
    const titulo = item.title || '';
    if (contemPalavra(titulo, PALAVRAS_EXCLUIR)) {
      console.log(`ML Filtrado por palavra: ${titulo}`);
      continue;
    }
    const catId = item.category_id || '';
    const preco = item.price || 0;
    const ehEletronico = CATEGORIAS_ELETRONICOS.some(c => catId.startsWith(c));
    // Removida restrição de preço para testes
    // if (ehEletronico && preco < PRECO_MINIMO_ELETRONICOS) continue;

    let thumb = item.thumbnail || '';
    if (thumb) { thumb = thumb.replace('http://', 'https://').replace('-I.jpg', '-O.jpg'); }

    aprovados.push({
      id: `ml-${item.id}`,
      fonte: 'mercadolivre',
      titulo,
      preco,
      link: item.permalink,
      thumbnail: thumb,
      condicao: item.condition === 'used' ? 'Usado' : item.condition,
      freteGratis: item.shipping?.free_shipping || false,
      localizacao: item.address ? `${item.address.city_name || ''}, ${item.address.state_name || ''}` : '',
      vendedor: item.seller?.nickname || '',
      pontuacao: calcularPontuacao(item),
      snippet: ''
    });
  }

  aprovados.sort((a, b) => b.pontuacao !== a.pontuacao ? b.pontuacao - a.pontuacao : a.preco - b.preco);
  const result = aprovados.slice(0, 30);
  setCache(cacheKey, result);
  return result;
}

// ══════════════════════════════════════
// ROTA: Busca OLX via Google scraping
// ══════════════════════════════════════
async function buscarOLX(query) {
  const cacheKey = `olx:${query}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const excludeTerms = '-defeito -quebrado -sucata -pecas -"não funciona" -"para conserto"';
  const googleUrl = `https://www.google.com/search?q=site:olx.com.br+"${encodeURIComponent(query)}"+usado+${excludeTerms}&num=20&hl=pt-BR`;

  console.log(`📡 OLX Request: ${googleUrl}`);
  try {
    const resp = await fetch(googleUrl, { headers: GOOGLE_HEADERS, signal: AbortSignal.timeout(10000) });
    console.log(`📡 OLX Status: ${resp.status}`);
    if (!resp.ok) return [];
    const html = await resp.text();
    const $ = cheerio.load(html);
    const results = [];
    let idx = 0;

    $('div.g, div[data-hveid]').each((_, el) => {
      const $el = $(el);
      const linkEl = $el.find('a[href^="http"]').first();
      const link = linkEl.attr('href') || '';
      if (!link.includes('olx.com.br')) return;
      if (link.includes('google.com')) return;

      const titulo = $el.find('h3').first().text().trim() || linkEl.text().trim();
      if (!titulo) return;

      const snippet = $el.find('div[data-sncf], div.VwiC3b, span.st').first().text().trim();

      let preco = extrairPreco(titulo + ' ' + snippet);

      results.push({
        id: `olx-${idx++}`,
        fonte: 'olx',
        titulo: titulo.replace(' - OLX', '').replace(' | OLX', '').trim(),
        preco,
        link,
        thumbnail: '',
        condicao: 'Usado',
        freteGratis: false,
        localizacao: '',
        vendedor: 'OLX',
        pontuacao: 0,
        snippet: snippet.slice(0, 150)
      });
    });

    setCache(cacheKey, results);
    return results;
  } catch (err) {
    console.error('❌ Erro OLX scraping:', err.message);
    return [];
  }
}

// ══════════════════════════════════════
// ROTA: Busca Google promoções
// ══════════════════════════════════════
async function buscarGoogle(query) {
  const cacheKey = `google:${query}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}+promoção+oferta+desconto+-defeito+-quebrado&num=15&hl=pt-BR&tbm=shop`;

  console.log(`📡 Google Request: ${googleUrl}`);
  try {
    const resp = await fetch(googleUrl, { headers: GOOGLE_HEADERS, signal: AbortSignal.timeout(10000) });
    console.log(`📡 Google Status: ${resp.status}`);
    if (!resp.ok) {
      // Fallback: busca web normal
      return await buscarGoogleWeb(query);
    }
    const html = await resp.text();
    const $ = cheerio.load(html);
    const results = [];
    let idx = 0;

    // Google Shopping results
    $('div.sh-dgr__grid-result, div.sh-dlr__list-result, div[data-docid]').each((_, el) => {
      const $el = $(el);
      const linkEl = $el.find('a[href]').first();
      let link = linkEl.attr('href') || '';
      if (link.startsWith('/')) link = 'https://www.google.com' + link;

      const titulo = $el.find('h3, h4, [aria-level]').first().text().trim() || linkEl.text().trim();
      if (!titulo) return;

      const precoText = $el.find('span.a8Pemb, span[aria-label*="R$"], b').text();
      let preco = extrairPreco(precoText || $el.text());

      const imgEl = $el.find('img[src]').first();
      const thumb = imgEl.attr('src') || '';

      results.push({
        id: `google-${idx++}`,
        fonte: 'google',
        titulo,
        preco,
        link,
        thumbnail: thumb.startsWith('data:') ? '' : thumb,
        condicao: 'Promoção',
        freteGratis: false,
        localizacao: '',
        vendedor: 'Google Shopping',
        pontuacao: 0,
        snippet: ''
      });
    });

    if (results.length === 0) {
      return await buscarGoogleWeb(query);
    }

    setCache(cacheKey, results);
    return results;
  } catch (err) {
    console.error('❌ Erro Google Shopping:', err.message);
    return await buscarGoogleWeb(query);
  }
}

async function buscarGoogleWeb(query) {
  const cacheKey = `gweb:${query}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}+promoção+oferta+comprar+-defeito&num=15&hl=pt-BR`;

  try {
    const resp = await fetch(googleUrl, { headers: GOOGLE_HEADERS, signal: AbortSignal.timeout(10000) });
    if (!resp.ok) return [];
    const html = await resp.text();
    const $ = cheerio.load(html);
    const results = [];
    let idx = 0;

    $('div.g').each((_, el) => {
      const $el = $(el);
      const linkEl = $el.find('a[href^="http"]').first();
      const link = linkEl.attr('href') || '';
      if (!link || link.includes('google.com')) return;

      const titulo = $el.find('h3').first().text().trim();
      if (!titulo) return;

      const snippet = $el.find('div.VwiC3b, span.st').first().text().trim();

      let preco = 0;
      const precoMatch = (titulo + ' ' + snippet).match(/R\$\s*([\d.,]+)/);
      if (precoMatch) {
        preco = parseFloat(precoMatch[1].replace(/\./g, '').replace(',', '.'));
      }

      results.push({
        id: `google-${idx++}`,
        fonte: 'google',
        titulo,
        preco,
        link,
        thumbnail: '',
        condicao: 'Oferta',
        freteGratis: false,
        localizacao: '',
        vendedor: 'Google',
        pontuacao: 0,
        snippet: snippet.slice(0, 150)
      });
    });

    setCache(cacheKey, results);
    return results;
  } catch (err) {
    console.error('❌ Erro Google Web:', err.message);
    return [];
  }
}

// ══════════════════════════════════════
// FUNÇÃO: Busca Amazon Brasil via Google Bridge
// ══════════════════════════════════════
async function buscarAmazon(query) {
  const cacheKey = `amazon:${query}`;
  const cached = getCache(cacheKey);
  if (cached) return { produtos: cached, erro: false };

  const googleUrl = `https://www.google.com/search?q=site:amazon.com.br+${encodeURIComponent(query)}&num=20&hl=pt-BR`;

  try {
    const resp = await fetch(googleUrl, { headers: GOOGLE_HEADERS, signal: AbortSignal.timeout(10000) });
    if (!resp.ok) return { produtos: [], erro: true, mensagem: 'Amazon indisponível no momento.' };

    const html = await resp.text();
    const $ = cheerio.load(html);
    const results = [];
    let idx = 0;

    $('div.g').each((_, el) => {
      const $el = $(el);
      const linkEl = $el.find('a[href^="http"]').first();
      const link = linkEl.attr('href') || '';
      if (!link.includes('amazon.com.br')) return;
      if (link.includes('google.com') || link.includes('/s?') || link.includes('/s/')) return;

      const titulo = $el.find('h3').first().text().trim();
      if (!titulo) return;

      const fullText = $el.text();
      const snippet = $el.find('div.VwiC3b, span.st').first().text().trim();

      let preco = extrairPreco(fullText);

      // Detecta condição do produto
      let condicao = 'Novo';
      const tituloLower = titulo.toLowerCase();
      if (tituloLower.includes('usado') || tituloLower.includes('recondicionado')) condicao = 'Usado';
      else if (tituloLower.includes('seminovo') || tituloLower.includes('semi novo')) condicao = 'Seminovo';
      else if (snippet.toLowerCase().includes('usado') || snippet.toLowerCase().includes('recondicionado')) condicao = 'Usado';

      results.push({
        id: `amazon-${idx++}`,
        fonte: 'amazon',
        titulo: titulo.replace(/ - Amazon.*$/i, '').replace(/ \| Amazon.*$/i, '').trim(),
        preco,
        link,
        thumbnail: '',
        condicao,
        freteGratis: snippet.toLowerCase().includes('frete grátis') || snippet.toLowerCase().includes('entrega grátis'),
        localizacao: '',
        vendedor: 'Amazon Brasil',
        pontuacao: 0,
        snippet: snippet.slice(0, 150)
      });
    });

    console.log(`📦 Amazon: ${results.length} resultados`);
    setCache(cacheKey, results);
    return { produtos: results, erro: false };

  } catch (err) {
    console.error('❌ Erro Amazon scraping:', err.message);
    return { produtos: [], erro: true, mensagem: 'Amazon indisponível no momento.' };
  }
}

// ══════════════════════════════════════
// ROTA API: Busca unificada
// ══════════════════════════════════════
app.get('/api/search/all', async (req, res) => {
  try {
    const query = (req.query.q || '').trim();
    if (!query) {
      return res.status(400).json({ erro: true, mensagem: 'Digite o que você quer buscar.' });
    }
    const limit = Number(req.query.limit || 50);
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
    const debug = req.query.debug === '1' || req.query.debug === 'true';
    const data = await aggregateProducts(query, { limit, debug, minPrice, maxPrice });

    const bySource = {
      ML: data.results.filter(x => x.source === 'ML'),
      OLX: data.results.filter(x => x.source === 'OLX'),
      AMAZON: data.results.filter(x => x.source === 'AMAZON'),
      GOOGLE: data.results.filter(x => x.source === 'GOOGLE'),
      FALLBACK: data.results.filter(x => ['FALLBACK', 'BING_FALLBACK', 'MAGALU', 'KABUM', 'SHOPEE', 'AMERICANAS', 'CASAS_BAHIA'].includes(x.source))
    };

    const compatPayload = {
      erro: false,
      success: data.success,
      partial: data.partial,
      warning: data.warning,
      error: data.error,
      errors: data.errors,
      debug: data.debug || [],
      mercadolivre: {
        total: bySource.ML.length,
        produtos: bySource.ML.map(i => ({ fonte: 'mercadolivre', titulo: i.title, preco: i.price, link: i.url, thumbnail: i.image, condicao: i.condition, localizacao: i.location || '' }))
      },
      olx: {
        total: bySource.OLX.length,
        produtos: bySource.OLX.map(i => ({ fonte: 'olx', titulo: i.title, preco: i.price, link: i.url, thumbnail: i.image, condicao: i.condition, localizacao: i.location || '' }))
      },
      google: {
        total: bySource.GOOGLE.length,
        produtos: bySource.GOOGLE.map(i => ({ fonte: 'google', titulo: i.title, preco: i.price, link: i.url, thumbnail: i.image, condicao: i.condition, localizacao: i.location || '' }))
      },
      amazon: {
        total: bySource.AMAZON.length,
        produtos: bySource.AMAZON.map(i => ({ fonte: 'amazon', titulo: i.title, preco: i.price, link: i.url, thumbnail: i.image, condicao: i.condition, localizacao: i.location || '' })),
        aviso: data.errors.find(e => e.source === 'AMAZON')?.message || null
      },
      fallback: {
        total: bySource.FALLBACK.length,
        produtos: bySource.FALLBACK.map(i => ({ fonte: i.source.toLowerCase(), titulo: i.title, preco: i.price, link: i.url, thumbnail: i.image, condicao: i.condition, localizacao: i.location || '' }))
      },
      normalized: data.results,
      sourceMeta: data.sourceMeta
    };

    return res.status(200).json(compatPayload);

  } catch (erro) {
    console.error('❌ Erro:', erro.message);
    return res.status(500).json({ erro: true, mensagem: 'Erro inesperado. Tente novamente.' });
  }
});

// Rota individual ML (mantida para compatibilidade)
app.get('/api/search', async (req, res) => {
  try {
    const query = (req.query.q || '').trim();
    if (!query) {
      return res.status(400).json({ erro: true, mensagem: 'Digite o que você quer buscar.' });
    }
    const data = await aggregateProducts(query, { limit: Number(req.query.limit || 30) });
    const results = data.results.filter(x => x.source === 'ML').map(i => ({
      fonte: 'mercadolivre',
      titulo: i.title,
      preco: i.price,
      link: i.url,
      thumbnail: i.image,
      condicao: i.condition
    }));
    return res.status(200).json({
      erro: false,
      success: data.success,
      partial: data.partial,
      warning: data.warning,
      total: results.length,
      produtos: results,
      errors: data.errors
    });
  } catch (err) {
    console.error('❌ Erro ML:', err.message);
    return res.status(500).json({ erro: true, mensagem: 'Erro na busca. Tente novamente.' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════╗');
  console.log('║  🛒 GarimpoML — Buscador Unificado v2.1          ║');
  console.log(`║  🌐 http://localhost:${PORT}                          ║`);
  console.log('║  📡 /api/search/all?q=produto&limit=20            ║');
  console.log('║  🟡 ML  🟠 OLX  🔵 Google  🟤 Amazon            ║');
  console.log('╚═══════════════════════════════════════════════════╝');
  console.log('');
});
