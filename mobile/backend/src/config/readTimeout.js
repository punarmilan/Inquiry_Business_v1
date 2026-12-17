const mongoose = require('mongoose');
const value = Number(process.env.DB_MAX_TIME_MS);
const maxTimeMS = Number.isFinite(value) && value >= 1000 && value <= 60000 ? value : 15000;
// Bound server-side operations, including aggregation and population queries.
mongoose.set('maxTimeMS', maxTimeMS);
module.exports = { maxTimeMS };
