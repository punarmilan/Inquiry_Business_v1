import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { historyPage } from '../services/api';

export function useCursorList<T extends { _id: string }>(path: string, accessToken?: string | null, filters: object = {}, enabled = true) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const cursor = useRef<string | undefined>(undefined);
  const current = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const filterKey = JSON.stringify(filters);
  const fetchPage = useCallback(async (reset: boolean) => {
    if (!enabled || (!reset && (current.current || !cursor.current))) return;
    if (reset) { current.current?.abort(); generation.current++; cursor.current = undefined; setHasMore(false); }
    const ticket = generation.current; const controller = new AbortController();
    current.current = controller; setLoading(true); setError(''); setErrorCode('');
    try {
      const response = await historyPage<T>(path, accessToken || undefined, reset ? undefined : cursor.current, controller.signal, JSON.parse(filterKey));
      if (controller.signal.aborted || ticket !== generation.current) return;
      cursor.current = response.pagination.nextCursor || undefined; setHasMore(response.pagination.hasMore);
      setItems(old => { const rows = reset ? [] : old; const ids = new Set(rows.map(row => row._id)); return [...rows, ...response.data.filter(row => { if (ids.has(row._id)) return false; ids.add(row._id); return true; })]; });
    } catch (e) { if (!controller.signal.aborted && ticket === generation.current) { setError(e instanceof Error ? e.message : 'Could not load. Try again.'); setErrorCode((e as { code?: string }).code || ''); } }
    finally { if (current.current === controller) { current.current = null; setLoading(false); } }
  }, [path, accessToken, filterKey, enabled]);
  const refresh = useCallback(() => { void fetchPage(true); }, [fetchPage]);
  const loadMore = useCallback(() => { void fetchPage(false); }, [fetchPage]);
  useFocusEffect(useCallback(() => {
    setItems([]); setHasMore(false); setLoading(false); setError(''); setErrorCode(''); refresh();
    return () => { generation.current++; current.current?.abort(); current.current = null; };
  }, [refresh]));
  const onScroll = useCallback(({ nativeEvent: e }: any) => {
    if (e.layoutMeasurement.height + e.contentOffset.y >= e.contentSize.height - 300) loadMore();
  }, [loadMore]);
  return { items, setItems, loading, error, errorCode, hasMore, refresh, loadMore, onScroll };
}
