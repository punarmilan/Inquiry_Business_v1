const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const User = require('../src/models/User');
const Worker = require('../src/models/Worker');
const Business = require('../src/models/Business');
const Offer = require('../src/models/Offer');
const Notification = require('../src/models/Notification');
const RefreshToken = require('../src/models/RefreshToken');
const OtpVerification = require('../src/models/OtpVerification');
const userController = require('../src/controllers/userController');

test('DELETE /users/profile route is registered with requireAuth', () => {
  const routesSource = fs.readFileSync(path.resolve(__dirname, '../src/routes/userRoutes.js'), 'utf8');
  assert.match(routesSource, /router\.delete\(['"]\/profile['"],\s*requireAuth,\s*userController\.deleteAccount\)/);
});

test('deleteAccount anonymizes user PII, releases phone/email, revokes tokens, and deactivates linked listings', async (t) => {
  const userId = '507f1f77bcf86cd799439011';
  const calls = {
    userUpdate: null,
    refreshUpdate: null,
    otpDelete: null,
    workerUpdate: null,
    businessUpdate: null,
    offerUpdate: null,
    notificationDelete: null,
  };

  const orig = {
    userUpdateOne: User.updateOne,
    refreshUpdateMany: RefreshToken.updateMany,
    otpDeleteMany: OtpVerification.deleteMany,
    workerUpdateMany: Worker.updateMany,
    businessUpdateMany: Business.updateMany,
    offerUpdateMany: Offer.updateMany,
    notificationDeleteMany: Notification.deleteMany,
  };

  t.after(() => {
    User.updateOne = orig.userUpdateOne;
    RefreshToken.updateMany = orig.refreshUpdateMany;
    OtpVerification.deleteMany = orig.otpDeleteMany;
    Worker.updateMany = orig.workerUpdateMany;
    Business.updateMany = orig.businessUpdateMany;
    Offer.updateMany = orig.offerUpdateMany;
    Notification.deleteMany = orig.notificationDeleteMany;
  });

  User.updateOne = async (filter, update) => {
    calls.userUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  RefreshToken.updateMany = async (filter, update) => {
    calls.refreshUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  OtpVerification.deleteMany = async (filter) => {
    calls.otpDelete = filter;
    return { deletedCount: 1 };
  };
  Worker.updateMany = async (filter, update) => {
    calls.workerUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  Business.updateMany = async (filter, update) => {
    calls.businessUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  Offer.updateMany = async (filter, update) => {
    calls.offerUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  Notification.deleteMany = async (filter) => {
    calls.notificationDelete = filter;
    return { deletedCount: 2 };
  };

  const req = {
    user: {
      _id: userId,
      phone: '+919876543210',
      email: 'alice@example.com',
      name: 'Alice',
    },
  };
  let statusCode = 200;
  let jsonBody = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      jsonBody = payload;
      return this;
    },
  };

  await new Promise((resolve, reject) => {
    userController.deleteAccount(req, res, (err) => {
      if (err) reject(err);
      else resolve();
    });
    setImmediate(resolve);
  });

  assert.equal(statusCode, 200);
  assert.deepEqual(jsonBody, { success: true, message: 'Account deleted successfully' });

  assert.deepEqual(calls.userUpdate.filter, { _id: userId });
  assert.equal(calls.userUpdate.update.$set.isActive, false);
  assert.equal(calls.userUpdate.update.$set.name, 'Deleted User');
  assert.equal(calls.userUpdate.update.$set.email, '');
  assert.match(calls.userUpdate.update.$set.phone, new RegExp(`^deleted_${userId}_\\d+$`));
  assert.deepEqual(calls.userUpdate.update.$set.savedOffers, []);
  assert.deepEqual(calls.userUpdate.update.$set.savedProviders, []);
  assert.equal(calls.userUpdate.update.$set['kyc.status'], 'not_started');
  assert.equal(calls.userUpdate.update.$set['wallet.upiId'], '');
  assert.ok('location' in calls.userUpdate.update.$unset);

  assert.deepEqual(calls.refreshUpdate.filter, { user: userId, revokedAt: null });
  assert.ok(calls.refreshUpdate.update.$set.revokedAt instanceof Date);
  assert.deepEqual(calls.otpDelete, { identifier: { $in: ['+919876543210', 'alice@example.com'] } });
  assert.deepEqual(calls.workerUpdate, { filter: { user: userId }, update: { $set: { isActive: false, availability: 'offline' } } });
  assert.deepEqual(calls.businessUpdate, { filter: { owner: userId }, update: { $set: { isActive: false } } });
  assert.deepEqual(calls.offerUpdate, { filter: { owner: userId }, update: { $set: { isActive: false } } });
  assert.deepEqual(calls.notificationDelete, { user: userId });
});
