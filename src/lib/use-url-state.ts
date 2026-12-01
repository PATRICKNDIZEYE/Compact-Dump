import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

/** List state lives in the URL so views can be bookmarked, shared with a teammate and survive a reload. */
export function useUrlState(resetPageOn: string[] = []) {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const set = useCallback((patch: Record<string, string | null>, opts?: { replace?: boolean }) => {
    // Built from the live URL, not from a render-time snapshot: delayed callers (debounced typing) must not overwrite newer changes.
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === '') next.delete(k); else next.set(k, v); }
    if (Object.keys(patch).some((k) => resetPageOn.includes(k)) && !('page' in patch)) next.delete('page');
    setParams(next, { replace: opts?.replace ?? true });
  }, [setParams, resetPageOn]);
  return { params, get, set };
}

/**
 * A text box bound to a URL param, pushed after a short pause. External changes (Clear, a saved view, back/forward)
 * update the box; the app's own pushes never overwrite what the operator is still typing.
 */
export function useDebouncedParam(value: string, push: (v: string) => void, delay = 250) {
  const [text, setText] = useState(value);
  const pushed = useRef(value);
  const live = useRef(value); live.current = value;
  useEffect(() => { if (value !== pushed.current) { pushed.current = value; setText(value); } }, [value]);
  useEffect(() => {
    if (text === pushed.current) return;
    const t = setTimeout(() => { pushed.current = text; if (text !== live.current) push(text); }, delay);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return [text, setText] as const;
}
