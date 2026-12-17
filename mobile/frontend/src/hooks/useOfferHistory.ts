import { useCursorList } from './useCursorList';
import type { Offer } from '../types/hyperlocal';
export function useOfferHistory(accessToken: string | null | undefined) {
  const page = useCursorList<Offer>('/offers/mine', accessToken, {}, !!accessToken);
  return { ...page, offers: page.items, setOffers: page.setItems, load: page.refresh };
}
