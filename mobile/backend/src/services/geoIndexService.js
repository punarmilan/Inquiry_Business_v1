const Offer = require('../models/Offer');
const Business = require('../models/Business');
const City = require('../models/City');
const ServiceBooking = require('../models/ServiceBooking');

// Local databases start empty and autoIndex is disabled. Geo queries require
// these indexes even when the collections have no documents yet.
const ensureGeoIndexes = async () => {
  for (const model of [Offer, Business, City, ServiceBooking]) {
    for (const [keys, options] of model.schema.indexes()) {
      if (Object.values(keys).includes('2dsphere')) {
        await model.collection.createIndex(keys, options);
      }
    }
  }
};

module.exports = { ensureGeoIndexes };
