function tokenizeQuery(query) {
  return query.split(/\s+/).filter(Boolean);
}

function buildQueryVariants(query) {
  const clean = query.trim();
  const tokens = tokenizeQuery(clean);
  const firstToken = tokens[0] || clean;
  const variants = [clean];

  if (!clean.toLowerCase().includes('usado')) variants.push(`${clean} usado`);
  if (tokens.length > 1) variants.push(tokens.slice(0, -1).join(' '));
  variants.push(firstToken);

  return [...new Set(variants.filter(q => q && q.length >= 2))];
}

module.exports = { buildQueryVariants };
