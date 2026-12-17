const { config, createCache } = require('@inquiryexperts/cache-core');
const { createClient } = require('redis');
// env.js loads the existing environment files first. No credential values are logged.
require('./env');
module.exports = createCache({ createClient, configuration: config(process.env) });
