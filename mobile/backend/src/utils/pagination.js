const getPagination = (query) => {
  const page = Math.min(Math.max(Math.floor(Number(query.page)) || 1, 1), 1000000);
  const limit = Math.min(Math.max(Math.floor(Number(query.limit)) || 20, 1), 100);
  const skip = (page - 1) * limit;
  return { page, limit, skip };
};

const paginatedResponse = ({ data, total, page, limit }) => ({
  data,
  pagination: {
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
  },
});

module.exports = { getPagination, paginatedResponse };
