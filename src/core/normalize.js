function normalizeItem(source, raw) {
  return {
    source,
    title: raw.title || '',
    price: Number(raw.price || 0),
    currency: 'BRL',
    condition: raw.condition || 'unknown',
    url: raw.url || '',
    image: raw.image || '',
    location: raw.location || ''
  };
}

module.exports = { normalizeItem };
