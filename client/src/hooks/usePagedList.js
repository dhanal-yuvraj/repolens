import { useCallback, useEffect, useState } from 'react';

/** Load a paginated list from an API function `(page) => Promise<{data:{items,pagination}}>`. */
export function usePagedList(fetchPage) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: true, error: null, items: [], pagination: null });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await fetchPage(page);
      // If the current page became empty (e.g. after deleting), step back one page.
      if (res.data.items.length === 0 && page > 1) {
        setPage(page - 1);
        return;
      }
      setState({ loading: false, error: null, items: res.data.items, pagination: res.data.pagination });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err }));
    }
  }, [fetchPage, page]);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, page, setPage, reload: load };
}
