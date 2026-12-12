import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Loads now, then again every `intervalMs` (and when `deps` change). Keeps the last good data on errors. */
export function usePoll<T>(load: () => Promise<T>, deps: unknown[], intervalMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const run = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
  }, []);
  useEffect(() => {
    setData(null);
    void run();
    if (!intervalMs) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void run();
    }, intervalMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, reload: run };
}

export type Route = { page: 'campaign'; id: string | null } | { page: 'drivers' } | { page: 'case'; id: string | null };

function parse(hash: string): Route {
  const [, page, id] = hash.replace(/^#/, '').split('/');
  if (page === 'drivers') return { page: 'drivers' };
  if (page === 'case') return { page: 'case', id: id ? decodeURIComponent(id) : null };
  return { page: 'campaign', id: id ? decodeURIComponent(id) : null };
}

export function href(r: Route): string {
  if (r.page === 'drivers') return '#/drivers';
  if (r.page === 'case') return `#/case${r.id ? `/${encodeURIComponent(r.id)}` : ''}`;
  return `#/c${r.id ? `/${encodeURIComponent(r.id)}` : ''}`;
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    (cb) => {
      window.addEventListener('hashchange', cb);
      return () => window.removeEventListener('hashchange', cb);
    },
    () => location.hash,
  );
  return parse(hash);
}

/** Re-renders every `ms` so "12s ago" labels stay true. */
export function useNow(ms = 5000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
