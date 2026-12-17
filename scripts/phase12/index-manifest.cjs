// Authoritative additive index manifest. Never syncs or drops indexes.
module.exports = [
  // Step 4B: equality-selective geo discovery and public-business ranking.
  // Retain the original geo index; callers name the location field explicitly.
  { collection: 'offers', key: { city: 1, status: 1, isActive: 1, location: '2dsphere' }, options: { '2dsphereIndexVersion': 3 }, name: 'p12b_city_offer_geo' },
  { collection: 'offers', key: { business: 1, status: 1, isActive: 1, isFeatured: -1, priorityRank: -1, createdAt: -1, _id: -1 }, name: 'p12b_business_offer_rank' },
  // Cover exact revenue reads; no estimated counts or stale financial rollups.
  { collection: 'payments', key: { status: 1, type: 1, verifiedAt: 1, createdAt: 1, amount: 1 }, name: 'p12b_payment_revenue_cover' },
  { collection: 'transactions', key: { status: 1, date: 1, platformCommission: 1 }, name: 'p12b_transaction_revenue_cover' },
  { collection: 'offers', key: { status: 1, isActive: 1, moderatedAt: 1, startsAt: 1, expiresAt: 1 }, name: 'p12b_offer_dashboard_cover' },
  { collection: 'workers', key: { isActive: 1, createdAt: 1 }, name: 'p12b_worker_dashboard_cover' },
  { collection: 'offers', key: { moderatedAt: 1, createdAt: 1, status: 1 }, name: 'p12b_offer_moderation_history' },
  { collection: 'offers', key: { owner: 1, isActive: 1, createdAt: -1, _id: -1 }, name: 'p12_owner_offer_history' },
  { collection: 'messages', key: { chat: 1, createdAt: -1, _id: -1 }, name: 'p12_chat_history' },
  { collection: 'payments', key: { user: 1, createdAt: -1, _id: -1 }, name: 'p12_user_payments' },
  { collection: 'servicebookings', key: { customer: 1, createdAt: -1, _id: -1 }, name: 'p12_customer_bookings' },
  { collection: 'notifications', key: { user: 1, createdAt: -1, _id: -1 }, name: 'p12_user_notifications' },
  { collection: 'wallettransactions', key: { user: 1, createdAt: -1, _id: -1 }, name: 'p12_user_wallet' },
  { collection: 'workers', key: { city: 1, isActive: 1, verificationStatus: 1, categories: 1, availability: 1, ratingAverage: -1, completedBookings: -1, name: 1, _id: 1 }, name: 'p12_provider_discovery' },
  { collection: 'businesses', key: { owner: 1, createdAt: -1, _id: -1 }, name: 'p12_owner_businesses' },
  { collection: 'subscriptions', key: { owner: 1, createdAt: -1, _id: -1 }, name: 'p12_owner_subscriptions' },
  { collection: 'chats', key: { poster: 1, lastMessageAt: -1, _id: -1 }, name: 'p12_poster_threads' },
  { collection: 'chats', key: { applicant: 1, lastMessageAt: -1, _id: -1 }, name: 'p12_applicant_threads' },
  { collection: 'users', key: { createdAt: -1, _id: -1 }, name: 'p12_admin_users' },
  { collection: 'businesses', key: { createdAt: -1, _id: -1 }, name: 'p12_admin_businesses' },
  { collection: 'offers', key: { createdAt: -1, _id: -1 }, name: 'p12_admin_offers' },
  { collection: 'servicebookings', key: { createdAt: -1, _id: -1 }, name: 'p12_admin_bookings' },
  { collection: 'transactions', key: { date: -1, _id: -1 }, name: 'p12_admin_transactions' },
];
