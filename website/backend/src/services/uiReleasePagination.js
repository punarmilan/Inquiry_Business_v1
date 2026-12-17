const crypto = require('crypto');
const env = require('../config/env');
const UIRelease = require('../models/UIRelease');
const ApiError = require('../utils/ApiError');
const { getPagination } = require('../utils/pagination');
const sign = (body) => crypto.createHmac('sha256', env.jwtAccessSecret).update('ui-release-history:' + body).digest('base64url');
const encode = (id) => { const body = Buffer.from(String(id)).toString('base64url'); return body + '.' + sign(body); };
const decode = (token) => {
  try {
    if (typeof token !== 'string' || token.length > 256) throw Error();
    const parts = token.split('.');
    if (parts.length !== 2) throw Error();
    const [body, signature] = parts;
    const expected = sign(body);
    if (signature?.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw Error();
    const id = Buffer.from(body, 'base64url').toString();
    if (!/^[a-f\d]{24}$/i.test(id)) throw Error();
    return id;
  } catch { throw new ApiError(422, 'Invalid release cursor', 'INVALID_CURSOR'); }
};
module.exports = async (head, query) => {
  const { page, limit, skip } = getPagination(query);
  if (!query.cursor && skip > 10000) throw new ApiError(422, 'Use a continuation cursor for deep release history', 'CURSOR_REQUIRED');
  let id = query.cursor ? decode(query.cursor) : head.releaseId;
  let remainingSkip = query.cursor ? 0 : skip;
  const data = [];
  const visited = new Set();
  while (id && (remainingSkip > 0 || data.length < limit)) {
    const batch = Math.min(100, remainingSkip + limit - data.length);
    const pipeline = [{ $match: { _id: new (require('mongoose').Types.ObjectId)(id) } }];
    if (batch > 1) pipeline.push({ $graphLookup: { from: UIRelease.collection.name,
      startWith: '$previousReleaseId', connectFromField: 'previousReleaseId', connectToField: '_id', as: 'ancestors', maxDepth: batch - 2 } });
    const [root] = await UIRelease.aggregate(pipeline);
    if (!root) throw new ApiError(409, 'Release history is incomplete', 'UI_RELEASE_CHAIN_INVALID');
    const rows = new Map([root, ...(root.ancestors || [])].map(row => [String(row._id), row]));
    for (let i = 0; i < batch && id; i++) {
      if (visited.has(String(id))) throw new ApiError(500, 'Invalid release chain', 'UI_RELEASE_CHAIN_INVALID');
      visited.add(String(id));
      const release = rows.get(String(id));
      if (!release) throw new ApiError(409, 'Release history is incomplete', 'UI_RELEASE_CHAIN_INVALID');
      const { ancestors, __v, ...safe } = release;
      if (remainingSkip > 0) remainingSkip--; else data.push(safe);
      id = release.previousReleaseId;
    }
  }
  // Follow only published ancestry. Orphan CAS candidates never enter this path.
  return { data, pagination: { page, limit, total: head.generation, pages: Math.ceil(head.generation / limit), hasMore: !!id, nextCursor: id ? encode(id) : null } };
};
