const mongoose = require('mongoose');
const cache = require('../config/redis');
const { createCatalogFence } = require('@inquiryexperts/cache-core');
const catalogs = createCatalogFence({ connection: () => mongoose.connection.db, cache });
module.exports = { cache, catalogs };
