const { Parser } = require('json2csv');
const Transaction = require('../models/Transaction');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, paginatedResponse } = require('../utils/pagination');

const buildFilter = (query) => {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.dateFrom || query.dateTo) {
    filter.date = {};
    if (query.dateFrom) filter.date.$gte = new Date(query.dateFrom);
    if (query.dateTo) filter.date.$lte = new Date(query.dateTo);
  }
  return filter;
};

const listTransactions = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = buildFilter(req.query);

  if (req.query.paginationMode === 'cursor' || req.query.cursor) return res.json({ success: true, ...await require('../utils/historyPagination').findPage(Transaction, filter, req.query, [{ path: 'payer', select: 'name phone' }, { path: 'payee', select: 'name phone' }, { path: 'job', select: 'title' }], { date: -1, _id: -1 }) });
  const [transactions, total] = await Promise.all([
    Transaction.find(filter)
      .sort({ date: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('payer', 'name phone')
      .populate('payee', 'name phone')
      .populate('job', 'title'),
    Transaction.countDocuments(filter),
  ]);

  res.json({ success: true, ...paginatedResponse({ data: transactions, total, page, limit }) });
});

const exportTransactionsCsv = asyncHandler(async (req, res) => {
  const filter = buildFilter(req.query);
  const fields = ['transactionId', 'jobId', 'jobTitle', 'payerName', 'payerPhone', 'payeeName', 'payeePhone', 'amount', 'platformCommission', 'status', 'date'];
  const cursor = Transaction.find(filter).sort({ date: -1, _id: -1 })
    .populate('payer', 'name phone').populate('payee', 'name phone').populate('job', 'title').cursor({ batchSize: 100 });
  const parser = new Parser({ fields, header: false });
  res.header('Content-Type', 'text/csv');
  res.attachment('transactions-' + Date.now() + '.csv');
  res.write(new Parser({ fields }).parse([]));
  try {
    for await (const t of cursor) {
      if (res.destroyed) break;
      const row = { transactionId: String(t._id), jobId: t.job?._id?.toString() || '', jobTitle: t.job?.title || '',
        payerName: t.payer?.name || '', payerPhone: t.payer?.phone || '', payeeName: t.payee?.name || '', payeePhone: t.payee?.phone || '',
        amount: t.amount, platformCommission: t.platformCommission, status: t.status, date: t.date.toISOString() };
      if (!res.write('\n' + parser.parse(row))) {
        await new Promise(resolve => { const done = () => { res.off('drain', done); res.off('close', done); resolve(); }; res.once('drain', done); res.once('close', done); });
      }
    }
    res.end();
  } catch (error) { res.destroy(error); }
  finally { await cursor.close(); }
});

module.exports = { listTransactions, exportTransactionsCsv };
