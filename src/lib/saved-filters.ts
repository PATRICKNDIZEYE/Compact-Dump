// Saved filters live in this browser only (localStorage), per list. They are conveniences, not shared team state.
export type SavedFilter = { name: string; params: Record<string, string> };
const key = (scope: string) => `fllare-admin.saved-filters.${scope}`;

export function loadSavedFilters(scope: string): SavedFilter[] {
  try {
    const v = JSON.parse(localStorage.getItem(key(scope)) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((f): f is SavedFilter => !!f && typeof (f as SavedFilter).name === 'string' && typeof (f as SavedFilter).params === 'object') : [];
  } catch { return []; }
}
export function saveFilter(scope: string, name: string, params: Record<string, string>): SavedFilter[] {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== ''));
  const next = [...loadSavedFilters(scope).filter((f) => f.name !== name.trim()), { name: name.trim(), params: clean }];
  localStorage.setItem(key(scope), JSON.stringify(next)); return next;
}
export function deleteFilter(scope: string, name: string): SavedFilter[] {
  const next = loadSavedFilters(scope).filter((f) => f.name !== name);
  localStorage.setItem(key(scope), JSON.stringify(next)); return next;
}
