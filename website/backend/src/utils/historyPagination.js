const mongoose = require('mongoose');
const ApiError = require('./ApiError');
const { getPagination } = require('./pagination');

// Typed, lexicographic keyset cursor. Authorization/filtering stays outside token.
const read = (query = {}, base = {}, sort = { createdAt: -1, _id: -1 }) => {
  const { limit } = getPagination(query);
  const keys = Object.keys(sort);
  let boundary = {};
  if (query.cursor) {
    try {
      if (typeof query.cursor !== 'string' || query.cursor.length > 2048) throw Error();
      const token = JSON.parse(Buffer.from(query.cursor, 'base64url').toString());
      if (JSON.stringify(token.keys) !== JSON.stringify(keys) || !Array.isArray(token.values) || token.values.length !== keys.length) throw Error();
      const values = token.values.map(([type, value], i) => {
        if (keys[i] === '_id') {
          if (type !== 'id' || !/^[a-f\d]{24}$/i.test(value)) throw Error();
          return new mongoose.Types.ObjectId(value);
        }
        if (type === 'date' && Number.isFinite(Date.parse(value))) return new Date(value);
        if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) return value;
        if (type === 'string' && typeof value === 'string' && value.length <= 300) return value;
        if (type === 'boolean' && typeof value === 'boolean') return value;
        if (type === 'null' && value === null) return null;
        throw Error();
      });
      boundary = { $or: keys.map((key, i) => Object.fromEntries([
        ...keys.slice(0, i).map((k, j) => [k, values[j]]),
        [key, { [sort[key] === -1 ? '$lt' : '$gt']: values[i] }],
      ])) };
    } catch { throw new ApiError(422, 'Invalid pagination cursor', 'INVALID_CURSOR'); }
  }
  return { limit, sort, filter: { $and: [base, boundary] } };
};
const result = (rows, paging) => {
  const data = rows.slice(0, paging.limit);
  const hasMore = rows.length > paging.limit;
  const keys = Object.keys(paging.sort);
  const last = data[data.length - 1];
  const nextCursor = hasMore ? Buffer.from(JSON.stringify({ keys, values: keys.map(key => {
    const value = last[key];
    if (key === '_id') return ['id', String(value)];
    if (value instanceof Date) return ['date', value.toISOString()];
    return value == null ? ['null', null] : [typeof value, value];
  }) })).toString('base64url') : null;
  return { data, pagination: { limit: paging.limit, hasMore, nextCursor } };
};
const findPage = async (model, base, query, populate = [], sort, options = {}) => {
  const paging = read(query, base, sort);
  let request = model.find(paging.filter).sort(paging.sort).limit(paging.limit + 1);
  if (options.select) request = request.select(options.select);
  if (options.lean) request = request.lean();
  for (const item of populate) request = request.populate(item);
  return result(await request, paging);
};
module.exports = { read, result, findPage };
