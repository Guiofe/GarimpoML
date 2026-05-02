function normalizeTitle(title) {
  return (title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(str) {
  return new Set(normalizeTitle(str).split(' ').filter(Boolean));
}

function jaccard(a, b) {
  const sa = tokenSet(a);
  const sb = tokenSet(b);
  if (!sa.size || !sb.size) return 0;
  let intersection = 0;
  for (const t of sa) if (sb.has(t)) intersection++;
  const union = new Set([...sa, ...sb]).size;
  return intersection / union;
}

function dedupeItems(items, threshold = 0.82) {
  const unique = [];
  for (const item of items) {
    const isDup = unique.some(existing =>
      item.url === existing.url ||
      (jaccard(item.title, existing.title) >= threshold && (
        Math.abs((item.price || 0) - (existing.price || 0)) <= 30 ||
        !item.price || !existing.price
      ))
    );
    if (!isDup) unique.push(item);
  }
  return unique;
}

module.exports = { dedupeItems };
