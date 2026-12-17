const mongoose = require('mongoose');
const ApiError = require('./ApiError');
const { getPagination } = require('./pagination');
const encode = (row) => Buffer.from(JSON.stringify([new Date(row.createdAt).toISOString(), String(row._id)])).toString('base64url');
const read = (query = {}) => {
  const { limit } = getPagination(query);
  if (!query.cursor) return { limit, filter: {} };
  try {
    if (typeof query.cursor !== 'string' || query.cursor.length > 256) throw Error();
    const [date, id] = JSON.parse(Buffer.from(query.cursor, 'base64url').toString());
    if (!date || !Number.isFinite(Date.parse(date)) || !/^[a-f0-9]{24}$/i.test(id)) throw Error();
    return { limit, filter: { $or: [{ createdAt: { $lt: new Date(date) } }, { createdAt: new Date(date), _id: { $lt: new mongoose.Types.ObjectId(id) } }] } };
  } catch { throw new ApiError(422, 'Invalid pagination cursor', 'INVALID_CURSOR'); }
};
const result = (rows, limit) => ({ data: rows.slice(0, limit), pagination: { limit, hasMore: rows.length > limit, nextCursor: rows.length > limit ? encode(rows[limit - 1]) : null } });
module.exports = { read, result, encode };
