// ═══════════════════════════════════════════
// 🛒 GarimpoML v2.1 — Frontend Logic
// ═══════════════════════════════════════════

// ── DOM Refs ──
const searchForm    = document.getElementById('search-form');
const searchInput   = document.getElementById('search-input');
const searchBtn     = document.getElementById('search-btn');
const emptyState    = document.getElementById('empty-state');
const loadingState  = document.getElementById('loading-state');
const errorState    = document.getElementById('error-state');
const errorMessage  = document.getElementById('error-message');
const retryBtn      = document.getElementById('retry-btn');
const resultsBar    = document.getElementById('results-bar');
const productsGrid  = document.getElementById('products-grid');
const columnsView   = document.getElementById('columns-view');
const noResults     = document.getElementById('no-results');
const sortSelect    = document.getElementById('sort-select');
const limitSelect   = document.getElementById('limit-select');
const priceMin      = document.getElementById('price-min');
const priceMax      = document.getElementById('price-max');
const amazonWarning = document.getElementById('amazon-warning');
const warningClose  = document.getElementById('warning-close');

// Count badges
const numML      = document.getElementById('num-ml');
const numOLX     = document.getElementById('num-olx');
const numAmazon  = document.getElementById('num-amazon');
const numGoogle  = document.getElementById('num-google');
const countTotal = document.getElementById('count-total');

// Column grids
const colGridML     = document.getElementById('col-grid-ml');
const colGridOLX    = document.getElementById('col-grid-olx');
const colGridAmazon = document.getElementById('col-grid-amazon');
const colGridGoogle = document.getElementById('col-grid-google');
const colCountML     = document.getElementById('col-count-ml');
const colCountOLX    = document.getElementById('col-count-olx');
const colCountAmazon = document.getElementById('col-count-amazon');
const colCountGoogle = document.getElementById('col-count-google');

// ── State ──
let allProducts   = [];
let ultimaBusca   = '';
let currentView   = 'unified'; // 'unified' | 'columns'
let activeSources = { mercadolivre: true, olx: true, amazon: true, google: true };

// ═══════════════════════════════════════════
// VIEW TOGGLE
// ═══════════════════════════════════════════
document.querySelectorAll('.view-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentView = btn.dataset.view;
    if (allProducts.length > 0) filtrarERenderizar();
  });
});

// ═══════════════════════════════════════════
// SOURCE TOGGLES (header checkboxes)
// ═══════════════════════════════════════════
document.querySelectorAll('.source-toggle').forEach(toggle => {
  toggle.addEventListener('click', () => {
    const cb = toggle.querySelector('input');
    cb.checked = !cb.checked;
    toggle.classList.toggle('active', cb.checked);
    activeSources[cb.dataset.source] = cb.checked;
    filtrarERenderizar();
  });
});

// Count badge clicks → quick source filter
document.querySelectorAll('.count-badge[data-source]').forEach(badge => {
  badge.addEventListener('click', () => {
    const src = badge.dataset.source;
    // Toggle solo: if already solo, re-enable all; else show only this
    const isSolo = Object.entries(activeSources).every(([k, v]) => k === src ? v : !v);
    if (isSolo) {
      Object.keys(activeSources).forEach(k => activeSources[k] = true);
      document.querySelectorAll('.source-toggle').forEach(t => {
        t.classList.add('active');
        t.querySelector('input').checked = true;
      });
    } else {
      Object.keys(activeSources).forEach(k => activeSources[k] = k === src);
      document.querySelectorAll('.source-toggle').forEach(t => {
        const active = t.querySelector('input').dataset.source === src;
        t.classList.toggle('active', active);
        t.querySelector('input').checked = active;
      });
    }
    filtrarERenderizar();
  });
});

// ═══════════════════════════════════════════
// CHIPS
// ═══════════════════════════════════════════
document.querySelectorAll('.chip').forEach(chip => {
  chip.addEventListener('click', () => {
    searchInput.value = chip.dataset.query;
    realizarBusca(chip.dataset.query);
  });
});

// ═══════════════════════════════════════════
// FORM / CONTROLS
// ═══════════════════════════════════════════
searchForm.addEventListener('submit', e => {
  e.preventDefault();
  const q = searchInput.value.trim();
  if (q.length < 2) return;
  realizarBusca(q);
});

retryBtn.addEventListener('click', () => { if (ultimaBusca) realizarBusca(ultimaBusca); });
sortSelect.addEventListener('change', () => filtrarERenderizar());
limitSelect.addEventListener('change', () => { if (ultimaBusca) realizarBusca(ultimaBusca); });

let priceTimer;
priceMin.addEventListener('input', () => { clearTimeout(priceTimer); priceTimer = setTimeout(() => filtrarERenderizar(), 400); });
priceMax.addEventListener('input', () => { clearTimeout(priceTimer); priceTimer = setTimeout(() => filtrarERenderizar(), 400); });

warningClose.addEventListener('click', () => amazonWarning.classList.add('hidden'));

// ═══════════════════════════════════════════
// MAIN SEARCH
// ═══════════════════════════════════════════
async function realizarBusca(query) {
  ultimaBusca = query;
  mostrarEstado('loading');
  searchBtn.classList.add('is-loading');
  amazonWarning.classList.add('hidden');

  const min   = priceMin.value || '';
  const max   = priceMax.value || '';
  const limit = limitSelect.value || '20';

  let url = `/api/search/all?q=${encodeURIComponent(query)}&limit=${limit}`;
  if (min) url += `&minPrice=${min}`;
  if (max) url += `&maxPrice=${max}`;

  try {
    const resp = await fetch(url);
    const dados = await resp.json();
    searchBtn.classList.remove('is-loading');

    if (dados.erro) { mostrarErro(dados.mensagem); return; }

    // Amazon warning
    if (dados.amazon?.aviso) {
      amazonWarning.querySelector('span').textContent = '⚠️ ' + dados.amazon.aviso;
      amazonWarning.classList.remove('hidden');
    }

    // Merge all products
    allProducts = [
      ...(dados.mercadolivre?.produtos || []),
      ...(dados.olx?.produtos || []),
      ...(dados.amazon?.produtos || []),
      ...(dados.google?.produtos || []),
      ...(dados.fallback?.produtos || [])
    ];

    // Update source counts
    numML.textContent     = dados.mercadolivre?.total || 0;
    numOLX.textContent    = dados.olx?.total || 0;
    numAmazon.textContent = dados.amazon?.total || 0;
    numGoogle.textContent = dados.google?.total || 0;

    if (allProducts.length === 0) { mostrarEstado('no-results'); return; }

    sortSelect.value = 'relevancia';
    mostrarEstado('results');
    filtrarERenderizar();

  } catch (err) {
    searchBtn.classList.remove('is-loading');
    console.error('Erro:', err);
    mostrarErro('Falha na conexão. Verifique sua internet.');
  }
}

// ═══════════════════════════════════════════
// STATES
// ═══════════════════════════════════════════
function mostrarEstado(estado) {
  emptyState.classList.add('hidden');
  loadingState.classList.add('hidden');
  errorState.classList.add('hidden');
  resultsBar.classList.add('hidden');
  productsGrid.innerHTML = '';
  columnsView.classList.add('hidden');
  noResults.classList.add('hidden');
  [colGridML, colGridOLX, colGridAmazon, colGridGoogle].forEach(g => { if(g) g.innerHTML = ''; });

  switch (estado) {
    case 'empty':      emptyState.classList.remove('hidden'); break;
    case 'loading':    loadingState.classList.remove('hidden'); break;
    case 'error':      errorState.classList.remove('hidden'); break;
    case 'no-results': 
      const fallbackUrl = `https://www.google.com/search?q=${encodeURIComponent(ultimaBusca)}+comprar+usado+novo+oferta`;
      noResults.innerHTML = `
        <span class="empty-emoji">😕</span>
        <h2>Nenhum resultado encontrado no garimpo</h2>
        <p>Tente termos mais simples ou remova os filtros de preço.</p>
        <div style="margin-top: 20px; padding: 16px; background: rgba(77,166,255,0.1); border: 1px solid var(--google-border); border-radius: var(--radius-sm); display: inline-block;">
          <p style="margin-bottom: 10px; font-weight: bold; color: var(--google-color);">Deseja buscar diretamente no Google?</p>
          <a href="${fallbackUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 10px 20px; background: var(--google-color); color: #000; border-radius: var(--radius-sm); font-weight: bold; text-decoration: none;">
            🔍 Ver resultados no Google
          </a>
        </div>
      `;
      noResults.classList.remove('hidden'); 
      break;
    case 'results':    resultsBar.classList.remove('hidden'); break;
  }
}
function mostrarErro(msg) { errorMessage.textContent = msg; mostrarEstado('error'); }

// ═══════════════════════════════════════════
// FILTER + SORT + RENDER
// ═══════════════════════════════════════════
function filtrarERenderizar() {
  const minVal = priceMin.value ? parseFloat(priceMin.value) : null;
  const maxVal = priceMax.value ? parseFloat(priceMax.value) : null;

  let filtered = allProducts.filter(p => {
    if (!activeSources[p.fonte]) return false;
    if (p.preco > 0) {
      if (minVal && p.preco < minVal) return false;
      if (maxVal && p.preco > maxVal) return false;
    }
    return true;
  });

  // Sort
  const sort = sortSelect.value;
  if (sort === 'menor-preco') {
    filtered.sort((a, b) => (a.preco || Infinity) - (b.preco || Infinity));
  } else if (sort === 'maior-preco') {
    filtered.sort((a, b) => (b.preco || 0) - (a.preco || 0));
  }

  // Update dim state on count badges
  document.querySelectorAll('.count-badge[data-source]').forEach(badge => {
    badge.classList.toggle('dimmed', !activeSources[badge.dataset.source]);
  });

  countTotal.textContent = `${filtered.length} resultado${filtered.length !== 1 ? 's' : ''}`;

  if (filtered.length === 0 && allProducts.length > 0) {
    productsGrid.innerHTML = '';
    columnsView.classList.add('hidden');
    noResults.classList.remove('hidden');
    return;
  }
  noResults.classList.add('hidden');

  if (currentView === 'columns') {
    renderColumnas(filtered);
  } else {
    renderUnified(filtered);
  }
}

// ═══════════════════════════════════════════
// RENDER: UNIFIED GRID
// ═══════════════════════════════════════════
function renderUnified(produtos) {
  columnsView.classList.add('hidden');
  productsGrid.innerHTML = '';
  productsGrid.style.display = '';

  produtos.forEach((p, i) => {
    const card = criarCard(p, i);
    productsGrid.appendChild(card);
  });
}

// ═══════════════════════════════════════════
// RENDER: COLUMNS VIEW
// ═══════════════════════════════════════════
function renderColumnas(produtos) {
  productsGrid.innerHTML = '';
  productsGrid.style.display = 'none';
  columnsView.classList.remove('hidden');

  const bySource = { mercadolivre: [], olx: [], amazon: [], google: [] };
  produtos.forEach(p => { if (bySource[p.fonte]) bySource[p.fonte].push(p); });

  const grids = {
    mercadolivre: colGridML,
    olx:          colGridOLX,
    amazon:       colGridAmazon,
    google:       colGridGoogle
  };
  const counts = {
    mercadolivre: colCountML,
    olx:          colCountOLX,
    amazon:       colCountAmazon,
    google:       colCountGoogle
  };

  Object.entries(bySource).forEach(([fonte, items]) => {
    const grid = grids[fonte];
    const count = counts[fonte];
    if (!grid) return;
    grid.innerHTML = '';
    if (count) count.textContent = items.length;

    // Show/hide entire column based on active sources
    const col = document.getElementById(`col-${fonte}`);
    if (col) col.style.display = activeSources[fonte] ? '' : 'none';

    items.forEach((p, i) => {
      const card = criarCard(p, i);
      grid.appendChild(card);
    });

    if (items.length === 0 && activeSources[fonte]) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:20px;text-align:center;font-size:12px;color:var(--text-muted);';
      empty.textContent = 'Nenhum resultado nesta fonte.';
      grid.appendChild(empty);
    }
  });
}

// ═══════════════════════════════════════════
// CARD FACTORY
// ═══════════════════════════════════════════
function criarCard(p, index) {
  const card = document.createElement('article');
  card.className = 'product-card';
  card.dataset.fonte = p.fonte;
  card.style.animationDelay = `${index * 30}ms`;

  const badgeClass = { mercadolivre: 'badge-ml', olx: 'badge-olx', amazon: 'badge-amazon', google: 'badge-google', fallback: 'badge-fallback' }[p.fonte] || 'badge-ml';
  const badgeLabel = { mercadolivre: 'ML', olx: 'OLX', amazon: 'Amazon', google: 'Google', fallback: 'Web' , magalu: 'Magalu', kabum: 'KaBuM', shopee: 'Shopee', americanas: 'Americanas', casas_bahia: 'Casas Bahia' }[p.fonte] || p.fonte.toUpperCase();
  const linkClass  = { mercadolivre: 'ml-link', olx: 'olx-link', amazon: 'amazon-link', google: 'google-link', fallback: 'web-link' }[p.fonte] || 'ml-link';
  const linkLabel  = { mercadolivre: 'Ver no Mercado Livre →', olx: 'Ver na OLX →', amazon: 'Ver na Amazon →', google: 'Ver oferta →', fallback: 'Abrir' }[p.fonte] || 'Ver oferta →';

  const precoHTML = p.preco > 0
    ? `<div class="product-price">${formatPrice(p.preco)}</div>`
    : `<div class="product-price no-price">Preço não informado</div>`;

  let badges = `<span class="badge ${badgeClass}">${badgeLabel}</span>`;
  // Show additional condition badge if available and not default
  if (p.condicao && typeof p.condicao === 'string') {
    const c = p.condicao.toLowerCase();
    if (c !== 'novo' && c !== 'unknown' && c !== 'nenhum') {
      badges += `<span class="badge badge-cond">${escapeHtml(p.condicao)}</span>`;
    }
  }
  if (p.freteGratis) badges += '<span class="badge badge-frete">Frete Grátis</span>';
  if (p.condicao === 'Novo') badges += '<span class="badge badge-new">Novo</span>';

  const imgHTML = p.thumbnail
    ? `<img class="product-img" src="${p.thumbnail}" alt="${escapeHtml(p.titulo)}" loading="lazy"
         onerror="this.parentElement.innerHTML='<div class=\\'product-no-img\\'>📦</div>'">`
    : '<div class="product-no-img">📦</div>';

  const snippetHTML = p.snippet ? `<div class="product-snippet">${escapeHtml(p.snippet)}</div>` : '';

  let metaHTML = '';
  if (p.localizacao) metaHTML += `<span>📍 ${escapeHtml(p.localizacao)}</span>`;
  if (p.vendedor && !['OLX','Amazon Brasil','Google Shopping','Google'].includes(p.vendedor)) {
    metaHTML += `<span>🏪 ${escapeHtml(p.vendedor)}</span>`;
  }

  card.innerHTML = `
    <div class="product-img-wrap">
      ${imgHTML}
      <div class="product-badges">${badges}</div>
    </div>
    <div class="product-body">
      <h3 class="product-title">${escapeHtml(p.titulo)}</h3>
      ${precoHTML}
      ${snippetHTML}
      <div class="product-meta">${metaHTML}</div>
      <a href="${p.link}" target="_blank" rel="noopener noreferrer" class="product-link ${linkClass}">
        ${linkLabel}
      </a>
    </div>
  `;

  return card;
}

// ═══════════════════════════════════════════
// UTILS
// ═══════════════════════════════════════════
function formatPrice(val) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
}
function escapeHtml(text) {
  const d = document.createElement('div');
  d.textContent = text || '';
  return d.innerHTML;
}

// Focus on load
searchInput.focus();
