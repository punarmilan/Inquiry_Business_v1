export interface City {
  _id: string;
  name: string;
  state: string;
  slug: string;
  center: { type: 'Point'; coordinates: [number, number] };
  serviceRadiusKm: number;
  localities: string[];
  localityImages?: { name: string; imageUrl: string }[];
  offersEnabled: boolean;
  servicesEnabled: boolean;
}

export interface Business {
  _id: string;
  name: string;
  category: string;
  description?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  address: string;
  addressDetails?: AddressDetails;
  locality?: string;
  location: { type: 'Point'; coordinates: [number, number] };
  city: City | string;
  phone: string;
  whatsapp?: string;
  email?: string;
  website?: string;
  verificationStatus: 'pending' | 'verified' | 'rejected' | 'suspended';
  verificationNote?: string;
  verificationSubmittedAt?: string;
  verifiedAt?: string | null;
  moderatedAt?: string | null;
  isActive: boolean;
  activeSubscription?: Subscription | null;
}

export interface Offer {
  _id: string;
  business: Business | string;
  businessDocument?: Business;
  city: City | string;
  title: string;
  description: string;
  category: string;
  originalPrice: number;
  offerPrice: number;
  discountPercentage: number;
  imageUrls: string[];
  cardDesign?: {
    templateId: string;
    templateVersion?: number;
    templateSource?: 'admin' | 'system' | 'custom';
    previewUrl?: string;
    canvas?: OfferTemplateCanvas;
    avatarId: string;
    primaryColor: string;
    secondaryColor: string;
    layout?: 'right' | 'left' | 'bottom' | 'center';
    customizations?: Record<string, string | number | boolean>;
    dynamicFields?: Record<string, unknown>;
    titleFontSize?: number;
    descriptionFontSize?: number;
    fontWeight?: '500' | '600' | '700' | '800' | '900';
    fontStyle?: 'normal' | 'italic';
    textAlign?: 'left' | 'center' | 'right';
  };
  startsAt: string;
  expiresAt: string;
  address: string;
  addressDetails?: AddressDetails;
  locality?: string;
  location: { type: 'Point'; coordinates: [number, number] };
  phone?: string;
  whatsapp?: string;
  terms?: string;
  status: 'pending_review' | 'approved' | 'rejected' | 'suspended';
  moderationReason?: string;
  isFeatured: boolean;
  distanceKm?: number | null;
}

export interface AddressDetails {
  houseNo?: string;
  streetAddress?: string;
  area?: string;
  city?: string;
}

export type OfferTemplateField = {
  key: string;
  label: string;
  type: 'text' | 'image' | 'number' | 'color' | 'date' | 'select';
  editable: boolean;
  required: boolean;
  optional: boolean;
  maxLength: number;
  options?: string[];
  defaultValue?: string;
};

export type OfferTemplateElement = {
  id: string;
  type: 'text' | 'image' | 'shape' | 'rectangle' | 'circle' | 'line' | 'button' | 'badge' | 'icon' | 'divider' | 'group';
  key?: string;
  field?: string;
  text?: string;
  content?: string;
  imageUrl?: string;
  src?: string;
  avatarId?: string;
  position?: { x: number; y: number };
  size?: { width: number; height: number };
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  visible?: boolean;
  locked?: boolean;
  color?: string;
  backgroundColor?: string;
  fontSize?: number;
  fontWeight?: string;
  fontFamily?: string;
  fontStyle?: 'normal' | 'italic';
  letterSpacing?: number;
  lineHeight?: number;
  numberOfLines?: number;
  textAlign?: 'left' | 'center' | 'right';
  textAlignVertical?: 'top' | 'center' | 'bottom';
  textDecorationLine?: 'none' | 'underline' | 'line-through' | 'underline line-through';
  textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  borderRadius?: number;
  borderWidth?: number;
  borderColor?: string;
  borderStyle?: 'solid' | 'dotted' | 'dashed';
  rotation?: number;
  opacity?: number;
  resizeMode?: 'cover' | 'contain' | 'stretch';
  editable?: boolean;
  style?: Record<string, unknown>;
};

export type OfferTemplateCanvas = {
  width: number;
  height: number;
  backgroundColor?: string;
  backgroundImageUrl?: string;
  background?: { type?: 'solid' | 'gradient' | 'linear-gradient' | 'image' | 'texture'; color?: string; from?: string; to?: string; direction?: string; angle?: number; colors?: string[]; imageUrl?: string; opacity?: number; overlayColor?: string; overlayOpacity?: number };
  overlay?: { color?: string; opacity?: number };
  elements: OfferTemplateElement[];
};

export interface OfferTemplate {
  _id: string;
  name: string;
  slug: string;
  category: string;
  description?: string;
  previewUrl?: string;
  canvas?: OfferTemplateCanvas;
  dynamicFields?: Record<string, unknown>;
  primaryColor: string;
  secondaryColor: string;
  layout: 'right' | 'left' | 'bottom' | 'center';
  avatarId: string;
  editableFields: OfferTemplateField[];
  allowColorChange: boolean;
  allowLayoutChange: boolean;
  allowAvatarChange: boolean;
  version: number;
  isActive: boolean;
  sortOrder: number;
}

export interface Plan {
  _id: string;
  name: string;
  code: string;
  description: string;
  price: number;
  billingPeriod: string;
  durationDays: number;
  offerPostingLimit: number;
  maximumActiveOffers: number;
  featuredOfferAllowance: number;
  imagesPerOffer: number;
  analyticsAccess: boolean;
}

export interface Subscription {
  _id: string;
  business: Business | string;
  plan: Plan | string;
  status: 'active' | 'expired' | 'cancelled';
  startsAt: string;
  endsAt: string;
  quota: { offerPostingLimit: number; maximumActiveOffers: number; featuredOfferAllowance: number; imagesPerOffer: number };
  usage: { offersPosted: number; featuredOffersUsed: number };
}

export interface ServiceCategory {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  icon?: string;
  imageUrl?: string;
  basePrice: number;
  priceUnit: 'fixed' | 'hourly' | 'inspection';
}

export interface ServiceProvider {
  _id: string;
  name: string;
  photoUrl?: string;
  phone?: string;
  whatsapp?: string;
  experienceYears?: number;
  serviceAreas: string[];
  ratingAverage: number;
  ratingCount: number;
  completedBookings: number;
  availability: 'available' | 'busy' | 'offline';
  verificationStatus: 'verified';
  city?: { _id: string; name: string; state?: string; slug?: string; localities?: string[]; localityImages?: { name: string; imageUrl: string }[] };
  categories?: { _id: string; name: string; icon?: string; basePrice?: number; priceUnit?: string }[];
}

export interface WorkerSummary {
  _id: string;
  name: string;
  photoUrl?: string;
  phone: string;
  ratingAverage: number;
  availability: string;
}

export interface ServiceBooking {
  _id: string;
  bookingNumber: string;
  city: City;
  category: ServiceCategory;
  worker?: WorkerSummary | null;
  address: string;
  addressDetails?: AddressDetails;
  locality?: string;
  scheduleType: 'now' | 'later';
  scheduledFor: string;
  problemDescription?: string;
  priceEstimate: number;
  finalPrice?: number | null;
  status: 'requested' | 'confirmed' | 'assigned' | 'in_progress' | 'completed' | 'cancelled';
  paymentStatus: 'unpaid' | 'pending' | 'paid' | 'refunded';
  rating?: { stars?: number; review?: string; ratedAt?: string };
  createdAt?: string;
  updatedAt?: string;
  statusHistory?: { status: string; at?: string; note?: string }[];
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: { total: number; page: number; limit: number; pages: number; hasMore?: boolean; nextCursor?: string | null };
}

export type InquiryType = 'subscription_plan' | 'offer_posting' | 'featured_offer';
export type InquiryStatus = 'new' | 'contacted' | 'payment_pending' | 'payment_verified' | 'activated' | 'rejected';

export interface PlanOfferInquiry {
  _id: string;
  inquiryCode: string;
  inquiryType: InquiryType;
  business: { _id: string; name?: string; logoUrl?: string; verificationStatus?: string } | string;
  plan?: { _id: string; name?: string; code?: string; price?: number; durationDays?: number; billingPeriod?: string } | string | null;
  planSnapshot?: { name?: string; code?: string; price?: number; durationDays?: number; billingPeriod?: string } | null;
  offer?: { _id: string; title?: string; status?: string; category?: string } | string | null;
  offerSnapshot?: { title?: string; category?: string; originalPrice?: number; offerPrice?: number } | null;
  contactSnapshot: { name: string; phone: string; email?: string; whatsapp?: string; note?: string };
  requestedAmount: number;
  currency: 'INR';
  status: InquiryStatus;
  offlinePayment?: {
    method?: string;
    reference?: string;
    verifiedAmount?: number | null;
    verifiedAt?: string | null;
  };
  activation?: {
    subscription?: string | null;
    payment?: string | null;
    offer?: string | null;
    activatedAt?: string | null;
    startsAt?: string | null;
    endsAt?: string | null;
  };
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}
