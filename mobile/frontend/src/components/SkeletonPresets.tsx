import React from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Skeleton, SkeletonGroup } from './Skeleton';
import { createThemedStyles } from '../theme';

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

/** 2-column offer card grid matching OfferCard variant="stitch". */
export const OfferGridSkeleton: React.FC<{ count?: number; gap?: number; horizontalPadding?: number }> = ({
  count = 4,
  gap = 10,
  horizontalPadding = 0,
}) => {
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(130, (width - 28 - horizontalPadding * 2 - gap) / 2);
  return (
    <SkeletonGroup label="Loading offers" style={[s.gridRow, { gap, paddingHorizontal: horizontalPadding }]}>
      {range(count).map((i) => (
        <View key={i} style={[s.card, { width: cardWidth }]}>
          <Skeleton height={112} borderRadius={0} />
          <View style={s.cardBody}>
            <Skeleton width="78%" height={13} />
            <Skeleton width="56%" height={10} />
            <View style={s.cardFooter}>
              <Skeleton width="38%" height={11} />
              <Skeleton width="26%" height={10} />
            </View>
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
};

/** 2-column tall poster grid matching AllOffersScreen OfferPosterCard. */
export const OfferPosterGridSkeleton: React.FC<{ count?: number; posterWidth: number }> = ({
  count = 6,
  posterWidth,
}) => (
  <SkeletonGroup label="Loading offers" style={[s.gridRow, { gap: 12 }]}>
    {range(count).map((i) => (
      <View key={i} style={[s.card, { width: posterWidth }]}>
        <Skeleton height={Math.round(posterWidth * 1.15)} borderRadius={0} />
        <View style={s.cardBody}>
          <Skeleton width="82%" height={12} />
          <Skeleton width="52%" height={10} />
          <View style={s.cardFooter}>
            <Skeleton width="35%" height={12} />
            <Skeleton width="28%" height={10} />
          </View>
        </View>
      </View>
    ))}
  </SkeletonGroup>
);

/** Full OfferDetailsScreen content skeleton. */
export const OfferDetailSkeleton: React.FC = () => (
  <SkeletonGroup label="Loading offer details" style={s.detailWrap}>
    <Skeleton width="100%" height={210} borderRadius={18} />
    <View style={[s.surfaceCard, s.row]}>
      <Skeleton height={48} circle />
      <View style={s.flexGap}>
        <Skeleton width="64%" height={15} />
        <Skeleton width="42%" height={11} />
      </View>
      <Skeleton width={76} height={30} borderRadius={99} />
    </View>
    <View style={[s.row, { justifyContent: 'space-between' }]}>
      <View style={{ gap: 6, flex: 1 }}>
        <Skeleton width={90} height={12} />
        <Skeleton width={130} height={22} />
      </View>
      <Skeleton width={128} height={44} borderRadius={22} />
    </View>
    {range(3).map((i) => (
      <View key={i} style={[s.surfaceCard, { gap: 8 }]}>
        <Skeleton width="40%" height={13} />
        <Skeleton width="92%" height={11} />
        <Skeleton width="72%" height={11} />
      </View>
    ))}
  </SkeletonGroup>
);

/** Full BusinessDetailsScreen content skeleton. */
export const BusinessDetailSkeleton: React.FC = () => (
  <SkeletonGroup label="Loading business details" style={{ gap: 14 }}>
    <Skeleton width="100%" height={230} borderRadius={0} />
    <View style={{ paddingHorizontal: 16, gap: 14 }}>
      <View style={[s.surfaceCard, s.row]}>
        <Skeleton height={40} circle />
        <View style={s.flexGap}>
          <Skeleton width="88%" height={12} />
          <Skeleton width="60%" height={11} />
        </View>
      </View>
      <View style={[s.row, { gap: 12 }]}>
        <Skeleton width="48%" height={48} borderRadius={24} />
        <Skeleton width="48%" height={48} borderRadius={24} />
      </View>
      <Skeleton width="48%" height={16} />
      <View style={[s.row, { gap: 10 }]}>
        <Skeleton width="52%" height={180} borderRadius={16} />
        <Skeleton width="45%" height={180} borderRadius={16} />
      </View>
    </View>
  </SkeletonGroup>
);

/** Area photo banners matching ServicesHomeScreen. */
export const AreaListSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <SkeletonGroup label="Loading service areas" style={{ paddingHorizontal: 20, paddingTop: 6, gap: 18 }}>
    {range(count).map((i) => (
      <Skeleton key={i} width="100%" height={138} borderRadius={20} />
    ))}
  </SkeletonGroup>
);

/** Grouped service category rows matching ServiceCategoriesScreen. */
export const CategoryListSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <SkeletonGroup label="Loading service categories" style={s.groupedBox}>
    {range(count).map((i) => (
      <View key={i} style={[s.groupedRow, i > 0 && s.rowDivider]}>
        <Skeleton width={28} height={28} borderRadius={8} />
        <Skeleton width={i % 2 === 0 ? '58%' : '46%'} height={14} style={{ flex: 1 }} />
        <Skeleton width={16} height={16} borderRadius={4} />
      </View>
    ))}
  </SkeletonGroup>
);

/** Provider cards matching ServiceProvidersScreen. */
export const ProviderListSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <SkeletonGroup label="Loading service providers" style={{ gap: 12, paddingTop: 4 }}>
    {range(count).map((i) => (
      <View key={i} style={[s.surfaceCard, { gap: 12, borderRadius: 20 }]}>
        <View style={s.row}>
          <Skeleton height={58} circle />
          <View style={s.flexGap}>
            <Skeleton width="66%" height={15} />
            <Skeleton width="42%" height={11} />
            <Skeleton width="78%" height={11} />
          </View>
        </View>
        <Skeleton width="90%" height={11} />
        <View style={[s.row, { gap: 8 }]}>
          <Skeleton width="31%" height={36} borderRadius={18} />
          <Skeleton width="31%" height={36} borderRadius={18} />
          <Skeleton width="31%" height={36} borderRadius={18} />
        </View>
      </View>
    ))}
  </SkeletonGroup>
);

/** Generic card list rows matching Payments, Wallet, SavedLocations. */
export const ListRowSkeleton: React.FC<{ count?: number; showTrailing?: boolean; padded?: boolean }> = ({
  count = 5,
  showTrailing = true,
  padded = true,
}) => (
  <SkeletonGroup label="Loading items" style={[padded && { padding: 16 }, { gap: 11 }]}>
    {range(count).map((i) => (
      <View key={i} style={[s.surfaceCard, s.row]}>
        <Skeleton width={42} height={42} borderRadius={12} />
        <View style={s.flexGap}>
          <Skeleton width={i % 2 === 0 ? '68%' : '54%'} height={13} />
          <Skeleton width={i % 2 === 0 ? '42%' : '50%'} height={10} />
        </View>
        {showTrailing ? (
          <View style={{ alignItems: 'flex-end', gap: 5 }}>
            <Skeleton width={56} height={13} />
            <Skeleton width={40} height={10} />
          </View>
        ) : null}
      </View>
    ))}
  </SkeletonGroup>
);

/** Booking list cards matching MyBookingsScreen. */
export const BookingListSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <SkeletonGroup label="Loading bookings" style={{ gap: 12 }}>
    {range(count).map((i) => (
      <View key={i} style={[s.surfaceCard, { gap: 12, borderRadius: 18 }]}>
        <View style={s.row}>
          <Skeleton width={46} height={46} borderRadius={14} />
          <View style={s.flexGap}>
            <Skeleton width="62%" height={14} />
            <Skeleton width="38%" height={10} />
          </View>
          <Skeleton width={68} height={24} borderRadius={99} />
        </View>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Skeleton width="52%" height={11} />
          <Skeleton width="22%" height={12} />
        </View>
        <Skeleton width="46%" height={10} />
      </View>
    ))}
  </SkeletonGroup>
);

/** Full BookingDetailsScreen skeleton. */
export const BookingDetailSkeleton: React.FC = () => (
  <SkeletonGroup label="Loading booking details" style={s.detailWrap}>
    <View style={[s.surfaceCard, { gap: 10 }]}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Skeleton width="52%" height={18} />
        <Skeleton width={76} height={24} borderRadius={99} />
      </View>
      <Skeleton width="36%" height={11} />
      <Skeleton width="68%" height={11} />
    </View>
    <View style={[s.surfaceCard, { gap: 12 }]}>
      <Skeleton width="42%" height={14} />
      {range(4).map((i) => (
        <View key={i} style={s.row}>
          <Skeleton height={16} circle />
          <Skeleton width="56%" height={12} />
        </View>
      ))}
    </View>
    <View style={[s.surfaceCard, { gap: 10 }]}>
      <Skeleton width="45%" height={14} />
      <Skeleton width="84%" height={12} />
      <Skeleton width="62%" height={12} />
    </View>
  </SkeletonGroup>
);

/** Business cards matching MyBusinessScreen & PostEntryScreen. */
export const BusinessListSkeleton: React.FC<{ count?: number; padded?: boolean }> = ({ count = 2, padded = false }) => (
  <SkeletonGroup label="Loading businesses" style={[padded && { padding: 18 }, { gap: 14 }]}>
    {range(count).map((i) => (
      <View key={i} style={[s.surfaceCard, { gap: 12, borderRadius: 20 }]}>
        <View style={s.row}>
          <Skeleton width={52} height={52} borderRadius={14} />
          <View style={s.flexGap}>
            <Skeleton width="66%" height={15} />
            <Skeleton width="42%" height={11} />
          </View>
          <Skeleton width={68} height={22} borderRadius={99} />
        </View>
        <Skeleton width="88%" height={11} />
        <View style={[s.row, { gap: 10 }]}>
          <Skeleton width="48%" height={40} borderRadius={20} />
          <Skeleton width="48%" height={40} borderRadius={20} />
        </View>
      </View>
    ))}
  </SkeletonGroup>
);

/** Horizontal offer card stack matching MyOffersScreen & SavedOffersScreen. */
export const OfferStackSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <SkeletonGroup label="Loading offers" style={{ gap: 14, width: '100%' }}>
    {range(count).map((i) => (
      <View key={i} style={[s.surfaceCard, { padding: 0, overflow: 'hidden', borderRadius: 18 }]}>
        <Skeleton height={132} borderRadius={0} />
        <View style={{ padding: 14, gap: 8 }}>
          <Skeleton width="76%" height={14} />
          <Skeleton width="48%" height={11} />
          <View style={[s.row, { justifyContent: 'space-between', marginTop: 4 }]}>
            <Skeleton width={80} height={16} />
            <Skeleton width={64} height={24} borderRadius={99} />
          </View>
        </View>
      </View>
    ))}
  </SkeletonGroup>
);

/** Subscription plan cards matching PlansScreen. */
export const PlansSkeleton: React.FC<{ count?: number }> = ({ count = 2 }) => (
  <SkeletonGroup label="Loading plans" style={{ gap: 14 }}>
    {range(count).map((i) => (
      <View key={i} style={[s.surfaceCard, { gap: 12, borderRadius: 22, padding: 18 }]}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Skeleton width="44%" height={18} />
          <Skeleton width={76} height={24} borderRadius={99} />
        </View>
        <Skeleton width="34%" height={28} />
        <Skeleton width="86%" height={11} />
        <Skeleton width="72%" height={11} />
        <Skeleton width="66%" height={11} />
        <Skeleton width="100%" height={46} borderRadius={23} style={{ marginTop: 4 }} />
      </View>
    ))}
  </SkeletonGroup>
);

/** 2-column template cards matching TemplateLibraryScreen. */
export const TemplateGridSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => {
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(130, (width - 36 - 12) / 2);
  return (
    <SkeletonGroup label="Loading templates" style={{ padding: 18, gap: 14 }}>
      <Skeleton width="38%" height={16} />
      <View style={[s.gridRow, { gap: 12 }]}>
        {range(count).map((i) => (
          <View key={i} style={[s.card, { width: cardWidth }]}>
            <Skeleton height={138} borderRadius={0} />
            <View style={{ padding: 10, gap: 6 }}>
              <Skeleton width="74%" height={12} />
              <Skeleton width="45%" height={10} />
            </View>
          </View>
        ))}
      </View>
    </SkeletonGroup>
  );
};

/** Chat thread rows matching ChatListScreen. */
export const ChatListSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <SkeletonGroup label="Loading conversations" style={{ paddingHorizontal: 16, paddingTop: 6 }}>
    {range(count).map((i) => (
      <View key={i} style={[s.row, { paddingVertical: 14 }, i > 0 && s.rowDivider]}>
        <Skeleton height={50} circle />
        <View style={s.flexGap}>
          <Skeleton width={i % 2 === 0 ? '54%' : '42%'} height={14} />
          <Skeleton width={i % 2 === 0 ? '82%' : '68%'} height={11} />
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Skeleton width={38} height={10} />
          {i < 2 ? <Skeleton height={18} circle /> : null}
        </View>
      </View>
    ))}
  </SkeletonGroup>
);

/** Alternating chat bubbles matching ChatThreadScreen. */
export const ChatThreadSkeleton: React.FC = () => (
  <SkeletonGroup label="Loading messages" style={{ padding: 16, gap: 12 }}>
    <Skeleton width="62%" height={40} borderRadius={16} />
    <Skeleton width="52%" height={36} borderRadius={16} style={{ alignSelf: 'flex-end' }} />
    <Skeleton width="74%" height={52} borderRadius={16} />
    <Skeleton width="46%" height={36} borderRadius={16} style={{ alignSelf: 'flex-end' }} />
    <Skeleton width="68%" height={40} borderRadius={16} />
  </SkeletonGroup>
);

/** Public profile card skeleton matching ViewProfileScreen. */
export const ProfileSkeleton: React.FC = () => (
  <SkeletonGroup label="Loading profile" style={s.detailWrap}>
    <View style={[s.surfaceCard, { alignItems: 'center', gap: 10, paddingVertical: 22 }]}>
      <Skeleton height={84} circle />
      <Skeleton width="48%" height={18} />
      <Skeleton width="62%" height={12} />
      <View style={[s.row, { gap: 8, marginTop: 4 }]}>
        <Skeleton width={76} height={26} borderRadius={99} />
        <Skeleton width={88} height={26} borderRadius={99} />
        <Skeleton width={70} height={26} borderRadius={99} />
      </View>
    </View>
    <View style={[s.surfaceCard, { gap: 10 }]}>
      <Skeleton width="34%" height={14} />
      <Skeleton width="92%" height={11} />
      <Skeleton width="78%" height={11} />
    </View>
    <View style={[s.surfaceCard, { gap: 10 }]}>
      <Skeleton width="40%" height={14} />
      <Skeleton width="88%" height={11} />
    </View>
  </SkeletonGroup>
);

const s = createThemedStyles((c) => ({
  gridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    overflow: 'hidden',
  },
  cardBody: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 6,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  detailWrap: {
    padding: 16,
    gap: 14,
    width: '100%',
  },
  surfaceCard: {
    backgroundColor: c.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    padding: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  flexGap: {
    flex: 1,
    gap: 6,
  },
  groupedBox: {
    backgroundColor: c.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: c.border,
    overflow: 'hidden',
  },
  groupedRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingHorizontal: 17,
    paddingVertical: 12,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: c.divider,
  },
}));
