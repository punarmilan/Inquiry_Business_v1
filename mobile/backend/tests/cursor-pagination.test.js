const test = require('node:test');
const assert = require('node:assert/strict');
const { read, result } = require('../src/utils/cursorPagination');
const { getPagination } = require('../src/utils/pagination');
test('cursor rejects malformed input and bounds page sizes', () => {
  for (const cursor of ['bad', 'a'.repeat(300)]) assert.throws(() => read({ cursor }), e => e.statusCode === 422);
  assert.equal(read({ limit: 500 }).limit, 100);
  assert.equal(getPagination({ limit: 2.9 }).limit, 2);
  assert.equal(getPagination({ page: Infinity }).page, 1000000);
});
test('cursor round trip preserves equal-date id tie breaker', () => {
  const row = { _id: '507f1f77bcf86cd799439011', createdAt: new Date('2026-01-01') };
  const page = result([row, row], 1);
  assert.equal(page.data.length, 1);
  assert.equal(String(read({ cursor: page.pagination.nextCursor }).filter.$or[1]._id.$lt), row._id);
  assert.equal(result([], 20).pagination.nextCursor, null);
});
