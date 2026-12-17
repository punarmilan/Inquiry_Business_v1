// Read contracts: keep canvas/design data needed by native rendering and editing.
// Explicit fields prevent unrelated internal metadata from entering list responses.
const OFFER = 'business owner city subscription title description category originalPrice offerPrice discountPercentage imageUrls cardDesign startsAt expiresAt address locality addressDetails location phone whatsapp terms status isActive isFeatured featuredUntil priorityRank moderationReason createdAt updatedAt';
const BUSINESS = 'owner city name slug category description logoUrl coverImageUrl address locality addressDetails location phone whatsapp email website verificationStatus verificationNote verificationSubmittedAt verifiedAt isActive ratingAverage ratingCount createdAt updatedAt';
const PAYMENT = 'orderId type amount currency status provider createdAt verifiedAt failureReason metadata.preferredMethod plan business booking';
const BOOKING = 'bookingNumber customer city category worker address addressDetails locality location scheduleType scheduledFor problemDescription priceEstimate finalPrice status paymentStatus cancellationReason rating createdAt updatedAt';
module.exports = { OFFER, BUSINESS, PAYMENT, BOOKING };
