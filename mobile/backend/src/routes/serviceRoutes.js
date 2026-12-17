const express = require('express');
const controller = require('../controllers/serviceController');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { publicReadLimiter, searchLimiter, createPostLimiter } = require('../middleware/rateLimiters');
const {
  listServiceCategoriesSchema, listProvidersSchema, createBookingSchema, listBookingsSchema, bookingIdSchema, cancelBookingSchema, rateBookingSchema,
} = require('../validators/hyperlocal.validator');

const router = express.Router();
router.get('/categories', publicReadLimiter, validate(listServiceCategoriesSchema), controller.listCategories);
router.get('/providers', publicReadLimiter, searchLimiter, validate(listProvidersSchema), controller.listProviders);
router.get('/bookings', publicReadLimiter, requireAuth, validate(listBookingsSchema), controller.listBookings);
router.post('/bookings', requireAuth, createPostLimiter, validate(createBookingSchema), controller.createBooking);
router.get('/bookings/:id', requireAuth, validate(bookingIdSchema), controller.getBooking);
router.post('/bookings/:id/chat', requireAuth, validate(bookingIdSchema), controller.openBookingChat);
router.get('/bookings/:id/location', requireAuth, validate(bookingIdSchema), controller.getBookingLocations);
router.post('/bookings/:id/cancel', requireAuth, validate(cancelBookingSchema), controller.cancelBooking);
router.post('/bookings/:id/rating', requireAuth, validate(rateBookingSchema), controller.rateBooking);
module.exports = router;
