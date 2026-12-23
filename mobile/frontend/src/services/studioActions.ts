import { Alert } from 'react-native';
import type { HomeFeed, UILocale } from '../types/dynamicUI';
import type { StudioAction } from '../types/uiStudio';
import { validStudioAction } from '../utils/uiStudioValidator';
import { openHomeLink } from './homeLinks';

export type StudioActionHandlers = {
  openOffer: (offerId: string) => void;
  openBusiness?: (businessId: string) => void;
  openService: (categoryId?: string, categoryName?: string) => void;
  openCategory: (category: string) => void;
  openSearch: (query?: string) => void;
  openTab: (tab: Extract<StudioAction, { type: 'openTab' }>['tab']) => void;
  openSavedOffers: () => void;
  openWallet: () => void;
  openProfile: () => void;
  applyFilter: (opts: { quickFilter?: 'all' | 'deals' | 'budget'; category?: string; radiusKm?: number }) => void;
  applyCoupon: (code: string) => void;
  openCreatePost: () => void;
  openEvents: () => void;
  openAllOffers: () => void;
  openCampaign?: (identifier: string) => void;
  onFeedChange?: (feed: HomeFeed) => void;
};

/** Typed, validated click-action dispatcher. Never executes remote code or arbitrary routes. */
export async function executeStudioAction(
  action: StudioAction | undefined,
  handlers: StudioActionHandlers,
  locale: UILocale = 'en',
): Promise<boolean> {
  if (!action || action.type === 'none') return false;
  if (!validStudioAction(action)) return false;
  try {
    switch (action.type) {
      case 'openOffer': handlers.openOffer(action.offerId); return true;
      case 'openBusiness':
        if (handlers.openBusiness) handlers.openBusiness(action.businessId);
        else handlers.openAllOffers();
        return true;
      case 'openService': handlers.openService(action.categoryId, action.categoryName); return true;
      case 'openCategory': handlers.openCategory(action.category); return true;
      case 'openSearch': handlers.openSearch(action.query); return true;
      case 'openTab': handlers.openTab(action.tab); return true;
      case 'openSavedOffers': handlers.openSavedOffers(); return true;
      case 'openWallet': handlers.openWallet(); return true;
      case 'openProfile': handlers.openProfile(); return true;
      case 'applyFilter': handlers.applyFilter({ quickFilter: action.quickFilter, category: action.category, radiusKm: action.radiusKm }); return true;
      case 'applyCoupon':
        handlers.applyCoupon(action.code);
        Alert.alert(
          locale === 'hi' ? 'कूपन लागू हुआ' : 'Coupon Applied',
          locale === 'hi' ? `कोड ${action.code} आपके लिए सेव हो गया है।` : `Code ${action.code} has been applied to your browsing session.`,
        );
        return true;
      case 'openUrl': return openHomeLink(action.url, locale);
      case 'openCampaign':
        if (handlers.openCampaign) handlers.openCampaign(action.campaignIdentifier);
        else handlers.openAllOffers();
        return true;
      case 'openCreatePost': handlers.openCreatePost(); return true;
      case 'openEvents': handlers.openEvents(); return true;
      case 'openAllOffers': handlers.openAllOffers(); return true;
      default: return false;
    }
  } catch {
    return false;
  }
}
