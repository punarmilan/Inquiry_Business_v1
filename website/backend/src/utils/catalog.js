const ApiError = require('./ApiError');
module.exports = async (query, maximum = 500) => {
  const rows = await query.limit(maximum + 1);
  if (rows.length > maximum) throw new ApiError(503, 'Catalog exceeds supported size; use a paginated catalog before adding more entries', 'CATALOG_LIMIT_EXCEEDED');
  return rows;
};
