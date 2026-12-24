import client from './client';
import type { Paginated } from '@/types';

export interface CityRecord { _id: string; name: string; state: string; slug: string; center: { coordinates: [number, number] }; serviceRadiusKm: number; localities: string[]; localityImages?: { name: string; imageUrl: string }[]; isActive: boolean; offersEnabled: boolean; servicesEnabled: boolean; dependentCount?: number; }
export interface BusinessRecord { _id: string; name: string; category: string; description?: string; logoUrl?: string; coverImageUrl?: string; phone: string; whatsapp?: string; email?: string; website?: string; address: string; locality?: string; addressDetails?: { houseNo?: string; streetAddress?: string; area?: string; city?: string }; verificationStatus: string; verificationSubmittedAt?: string; verifiedAt?: string | null; verificationNote?: string; isActive: boolean; owner?: { name?: string; phone: string }; city?: CityRecord; }
export interface OfferRecord { _id: string; title: string; description?: string; category?: string; discountPercentage?: number; startsAt?: string; status: string; isActive?: boolean; offerPrice: number; originalPrice: number; isFeatured: boolean; expiresAt: string; moderationReason?: string; imageUrls?: string[]; cardDesign?: { templateId?: string; previewUrl?: string; canvas?: TemplateCanvasRecord; dynamicFields?: Record<string, unknown>; avatarId?: string; customizations?: Record<string, string | number | boolean> }; business?: BusinessRecord; city?: CityRecord; }
export interface HomeShowcase { banner: { imageUrl: string; title: string; subtitle: string; buttonText: string }; trendingOfferIds: string[]; }
export const getHomeShowcase = () => client.get<{ showcase: HomeShowcase; selectedOffers: OfferRecord[] }>('/hyperlocal/home-showcase').then((r) => r.data);
export const listShowcasePosters = (params: { page: number; limit: number; search?: string }) => client.get<Paginated<OfferRecord>>('/hyperlocal/home-showcase/posters', { params }).then((r) => r.data);
export const updateHomeShowcase = (showcase: HomeShowcase) => client.put('/hyperlocal/home-showcase', showcase).then((r) => r.data.showcase as HomeShowcase);
export interface PlanRecord { _id: string; name: string; code: string; description: string; price: number; billingPeriod: string; durationDays: number; offerPostingLimit: number; maximumActiveOffers: number; featuredOfferAllowance: number; imagesPerOffer: number; analyticsAccess: boolean; priorityRanking: number; verificationBenefit: boolean; isActive: boolean; sortOrder: number; }
export interface CategoryRecord { _id: string; name: string; slug: string; description: string; icon: string; imageUrl: string; basePrice: number; priceUnit: string; cityAvailability: CityRecord[]; isActive: boolean; sortOrder: number; }
export interface WorkerRecord { _id: string; name: string; phone: string; whatsapp?: string; categories: CategoryRecord[]; city: CityRecord; serviceAreas?: string[]; availability: string; isActive: boolean; verificationStatus: string; ratingAverage: number; completedBookings: number; user?: { _id: string; name?: string; phone: string }; }
export interface ProviderApplicationRecord { _id: string; name: string; phone: string; email?: string; city?: CityRecord; categories?: CategoryRecord[]; experienceYears: number; serviceAreas?: string[]; message?: string; status: 'pending' | 'approved' | 'rejected'; rejectionReason?: string; createdAt: string; reviewedAt?: string; approvedWorker?: WorkerRecord; }
export interface BookingRecord { _id: string; bookingNumber: string; customer?: { name?: string; phone: string }; city?: CityRecord; category?: CategoryRecord; worker?: WorkerRecord; dispatchedProviders?: { provider: string | WorkerRecord; status: string }[]; status: string; paymentStatus: string; scheduledFor: string; priceEstimate: number; finalPrice?: number; address?: string; locality?: string; }
export interface PaymentRecord { _id: string; orderId: string; type: string; amount: number; status: string; providerPaymentId?: string; failureReason?: string; user?: { name?: string; phone: string }; business?: BusinessRecord; booking?: BookingRecord; createdAt: string; }
export type InquiryType = 'subscription_plan' | 'offer_posting' | 'featured_offer';
export type InquiryStatus = 'new' | 'contacted' | 'payment_pending' | 'payment_verified' | 'activated' | 'rejected';
export type OfflinePaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other';
export interface InquiryAuditEntry {
  action: string;
  fromStatus: string;
  toStatus: string;
  actorId?: string | null;
  actorRole?: string;
  note?: string;
  meta?: Record<string, unknown>;
  at: string;
}
export interface PlanOfferInquiryRecord {
  _id: string;
  inquiryCode: string;
  inquiryType: InquiryType;
  business?: BusinessRecord;
  owner?: { _id: string; name?: string; phone?: string; email?: string };
  contactSnapshot: { name: string; phone: string; email?: string; whatsapp?: string; note?: string };
  plan?: PlanRecord | null;
  planSnapshot?: { name?: string; code?: string; price?: number; durationDays?: number; billingPeriod?: string } | null;
  offer?: OfferRecord | null;
  offerSnapshot?: { title?: string; category?: string; originalPrice?: number; offerPrice?: number } | null;
  requestedAmount: number;
  currency: string;
  status: InquiryStatus;
  adminNotes: string;
  offlinePayment?: {
    method?: string;
    reference?: string;
    verifiedAmount?: number | null;
    verifiedBy?: { _id: string; name?: string; email?: string; role?: string } | null;
    verifiedAt?: string | null;
    verificationNote?: string;
    amountOverrideReason?: string;
  };
  activation?: {
    subscription?: string | null;
    payment?: string | null;
    offer?: string | null;
    activatedBy?: { _id: string; name?: string; email?: string; role?: string } | null;
    activatedAt?: string | null;
    startsAt?: string | null;
    endsAt?: string | null;
  };
  rejectionReason?: string;
  auditLog?: InquiryAuditEntry[];
  createdAt: string;
  updatedAt: string;
}
export interface InquirySummary {
  new: number;
  contacted: number;
  payment_pending: number;
  payment_verified: number;
  activated: number;
  rejected: number;
  openTotal: number;
}
export type TemplateFieldRecord = { key: string; label: string; type: 'text' | 'image' | 'number' | 'color' | 'date' | 'select'; editable: boolean; required: boolean; optional: boolean; maxLength: number; options?: string[]; defaultValue?: string };
export type TemplateElementType = 'text' | 'image' | 'shape' | 'rectangle' | 'circle' | 'line' | 'button' | 'badge' | 'icon' | 'divider' | 'group';
export type TemplateElementRecord = { id: string; type: TemplateElementType; key?: string; field?: string; text?: string; content?: string; imageUrl?: string; src?: string; avatarId?: string; position?: { x: number; y: number }; size?: { width: number; height: number }; x: number; y: number; width: number; height: number; zIndex?: number; visible?: boolean; locked?: boolean; color?: string; backgroundColor?: string; fontSize?: number; fontWeight?: string; fontFamily?: string; fontStyle?: 'normal' | 'italic'; letterSpacing?: number; lineHeight?: number; numberOfLines?: number; textAlign?: 'left' | 'center' | 'right'; textAlignVertical?: 'top' | 'center' | 'bottom'; textDecorationLine?: 'none' | 'underline' | 'line-through' | 'underline line-through'; textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize'; borderRadius?: number; borderWidth?: number; borderColor?: string; borderStyle?: 'solid' | 'dotted' | 'dashed'; rotation?: number; opacity?: number; resizeMode?: 'cover' | 'contain' | 'stretch'; editable?: boolean; style?: Record<string, unknown> };
export type TemplateCanvasBackground = { type?: 'solid' | 'gradient' | 'linear-gradient' | 'image' | 'texture'; color?: string; from?: string; to?: string; direction?: string; angle?: number; colors?: string[]; imageUrl?: string; opacity?: number; overlayColor?: string; overlayOpacity?: number };
export type TemplateCanvasRecord = { width: number; height: number; backgroundColor?: string; backgroundImageUrl?: string; background?: TemplateCanvasBackground; overlay?: { color?: string; opacity?: number }; elements: TemplateElementRecord[] };
export interface OfferTemplateRecord {
  _id: string; name: string; slug: string; category: string; description?: string; previewUrl?: string; metadata?: unknown;
  canvas?: TemplateCanvasRecord;
  dynamicFields?: Record<string, unknown>;
  primaryColor: string; secondaryColor: string; layout: 'right' | 'left' | 'bottom' | 'center'; avatarId: string;
  editableFields: TemplateFieldRecord[]; allowColorChange: boolean; allowLayoutChange: boolean; allowAvatarChange: boolean;
  version: number; isActive: boolean; sortOrder: number; createdAt?: string; updatedAt?: string;
}
export interface TemplateStickerRecord {
  _id: string; name: string; slug: string; kind: 'image' | 'emoji'; imageUrl?: string; emoji?: string;
  sortOrder: number; isActive: boolean; createdAt?: string; updatedAt?: string;
}
export interface TemplateAssetRecord { _id: string; name: string; mimeType: string; size: number; url: string; storage?: 'cloudinary'; }

const base = '/hyperlocal';
export const listCities = () => client.get<{ data: CityRecord[] }>(`${base}/cities`).then((r) => r.data.data);
export const createCity = (payload: unknown) => client.post(`${base}/cities`, payload).then((r) => r.data.city);
export const updateCity = (id: string, payload: unknown) => client.put(`${base}/cities/${id}`, payload).then((r) => r.data.city);
export const deleteCity = (id: string, options?: { force?: boolean }) => client.delete(`${base}/cities/${id}`, { params: options?.force ? { force: 'true' } : undefined }).then((r) => r.data.city);
export const listCategories = () => client.get<{ data: CategoryRecord[] }>(`${base}/service-categories`).then((r) => r.data.data);
export const createCategory = (payload: unknown) => client.post(`${base}/service-categories`, payload).then((r) => r.data.category);
export const updateCategory = (id: string, payload: unknown) => client.put(`${base}/service-categories/${id}`, payload).then((r) => r.data.category);
export const deleteCategory = (id: string) => client.delete(`${base}/service-categories/${id}`).then((r) => r.data.category);
export const listPlans = () => client.get<{ data: PlanRecord[] }>(`${base}/plans`).then((r) => r.data.data);
export const createPlan = (payload: unknown) => client.post(`${base}/plans`, payload).then((r) => r.data.plan);
export const updatePlan = (id: string, payload: unknown) => client.put(`${base}/plans/${id}`, payload).then((r) => r.data.plan);
export const deletePlan = (id: string) => client.delete(`${base}/plans/${id}`).then((r) => r.data.plan);
export const listWorkers = (params: object = {}) => client.get<Paginated<WorkerRecord>>(`${base}/workers`, { params }).then((r) => r.data);
export const listProviderApplications = (params: object = {}) => client.get<Paginated<ProviderApplicationRecord>>(`${base}/provider-applications`, { params }).then((r) => r.data);
export const approveProviderApplication = (id: string, password: string) => client.post(`${base}/provider-applications/${id}/approve`, { password }).then((r) => r.data.application as ProviderApplicationRecord);
export const rejectProviderApplication = (id: string, reason: string) => client.post(`${base}/provider-applications/${id}/reject`, { reason }).then((r) => r.data.application as ProviderApplicationRecord);
export const createWorker = (payload: unknown) => client.post(`${base}/workers`, payload).then((r) => r.data.worker);
export interface ProviderImportResult {
  total: number;
  created: number;
  skipped: number;
  failed: number;
  citiesCreated: number;
  areasCreated: number;
  rows: { rowNumber: number; name: string; phone: string; status: 'created' | 'skipped' | 'error'; message: string }[];
}
export const importWorkers = (file: File) => {
  const body = new FormData();
  body.append('file', file);
  return client.post<ProviderImportResult>(`${base}/workers/import`, body).then((response) => response.data);
};
export const downloadProviderImportTemplate = () => client.get<Blob>(`${base}/workers/import-template`, { responseType: 'blob' }).then((response) => response.data);
export const updateWorker = (id: string, payload: unknown) => client.put(`${base}/workers/${id}`, payload).then((r) => r.data.worker);
export const deleteWorker = (id: string) => client.delete(`${base}/workers/${id}`).then((r) => r.data.worker);
export const hardDeleteWorker = (id: string) => client.delete(`${base}/workers/${id}/permanent`).then((r) => r.data.deletedId as string);
export const listBusinesses = (params: object = {}) => client.get<Paginated<BusinessRecord>>(`${base}/businesses`, { params }).then((r) => r.data);
export const moderateBusiness = (id: string, payload: unknown) => client.patch(`${base}/businesses/${id}/moderation`, payload).then((r) => r.data.business);
export const hardDeleteBusiness = (id: string) => client.delete(`${base}/businesses/${id}`).then((r) => r.data.deletedId as string);
export const listOffers = (params: object = {}) => client.get<Paginated<OfferRecord>>(`${base}/offers`, { params }).then((r) => r.data);
export const moderateOffer = (id: string, payload: unknown) => client.patch(`${base}/offers/${id}/moderation`, payload).then((r) => r.data.offer);
export const hardDeleteOffer = (id: string) => client.delete(`${base}/offers/${id}`).then((r) => r.data.deletedId as string);
export const listOfferTemplates = () => client.get<{ data: OfferTemplateRecord[] }>(`${base}/offer-templates`).then((r) => r.data.data);
export const createOfferTemplate = (payload: unknown) => client.post(`${base}/offer-templates`, payload).then((r) => r.data.template);
export const updateOfferTemplate = (id: string, payload: unknown) => client.put(`${base}/offer-templates/${id}`, payload).then((r) => r.data.template);
export const deleteOfferTemplate = (id: string) => client.delete(`${base}/offer-templates/${id}`).then((r) => r.data.template);
export const listTemplateStickers = () => client.get<{ data: TemplateStickerRecord[] }>(`${base}/stickers`).then((r) => r.data.data);
export const createTemplateSticker = (payload: unknown) => client.post(`${base}/stickers`, payload).then((r) => r.data.sticker as TemplateStickerRecord);
export const updateTemplateSticker = (id: string, payload: unknown) => client.put(`${base}/stickers/${id}`, payload).then((r) => r.data.sticker as TemplateStickerRecord);
export const deleteTemplateSticker = (id: string) => client.delete(`${base}/stickers/${id}`).then((r) => r.data.sticker as TemplateStickerRecord);
export const uploadTemplateAsset = (dataUrl: string, name?: string) => client.post(`${base}/template-assets`, { dataUrl, name }).then((r) => r.data.asset as TemplateAssetRecord);
export const deleteTemplateAsset = (id: string) => client.delete(`${base}/template-assets/${encodeURIComponent(id)}`).then((r) => r.data.asset as { _id: string });
export const listBookings = (params: object = {}) => client.get<Paginated<BookingRecord>>(`${base}/bookings`, { params }).then((r) => r.data);
export const assignWorker = (id: string, workerId: string) => client.patch(`${base}/bookings/${id}/assign`, { workerId }).then((r) => r.data.booking);
export const forwardBooking = (id: string, workerIds: string[]) => client.patch(`${base}/bookings/${id}/forward`, { workerIds }).then((r) => r.data.booking);
export const updateBookingStatus = (id: string, status: string, finalPrice?: number) => client.patch(`${base}/bookings/${id}/status`, { status, finalPrice }).then((r) => r.data.booking);
export const listPayments = (params: object = {}) => client.get<Paginated<PaymentRecord>>(`${base}/commerce-payments`, { params }).then((r) => r.data);
export const verifyPayment = (id: string, providerPaymentId: string) => client.post(`${base}/commerce-payments/${id}/verify`, { providerPaymentId }).then((r) => r.data.payment);
export const refundPayment = (id: string, reason: string) => client.post(`${base}/commerce-payments/${id}/refund`, { reason }).then((r) => r.data.payment);
export const declinePayment = (id: string, reason: string) => client.post(`${base}/commerce-payments/${id}/decline`, { reason }).then((r) => r.data.payment);
export const deletePayment = (id: string) => client.delete(`${base}/commerce-payments/${id}`).then((r) => r.data.payment);
export const getInquirySummary = () => client.get<{ summary: InquirySummary }>(`${base}/inquiries/summary`).then((r) => r.data.summary);
export const listInquiries = (params: object = {}) => client.get<Paginated<PlanOfferInquiryRecord>>(`${base}/inquiries`, { params }).then((r) => r.data);
export const getInquiry = (id: string) => client.get<{ inquiry: PlanOfferInquiryRecord }>(`${base}/inquiries/${id}`).then((r) => r.data.inquiry);
export const updateInquiryStatus = (id: string, payload: { status?: 'new' | 'contacted' | 'payment_pending'; adminNotes?: string }) =>
  client.patch<{ inquiry: PlanOfferInquiryRecord }>(`${base}/inquiries/${id}/status`, payload).then((r) => r.data.inquiry);
export const verifyInquiryPayment = (id: string, payload: { method: OfflinePaymentMethod; reference: string; verifiedAmount: number; note?: string; amountOverrideReason?: string }) =>
  client.post<{ inquiry: PlanOfferInquiryRecord }>(`${base}/inquiries/${id}/verify-payment`, payload).then((r) => r.data.inquiry);
export const activateInquiry = (id: string, payload: { note?: string; featuredDays?: number } = {}) =>
  client.post<{ inquiry: PlanOfferInquiryRecord; payment?: unknown; subscription?: unknown; offer?: unknown }>(`${base}/inquiries/${id}/activate`, payload).then((r) => r.data);
export const rejectInquiry = (id: string, reason: string) =>
  client.post<{ inquiry: PlanOfferInquiryRecord }>(`${base}/inquiries/${id}/reject`, { reason }).then((r) => r.data.inquiry);
