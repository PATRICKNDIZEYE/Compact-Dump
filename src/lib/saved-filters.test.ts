import { beforeEach, describe, expect, it } from 'vitest';
import { deleteFilter, loadSavedFilters, saveFilter } from './saved-filters';

beforeEach(() => localStorage.clear());

describe('saved filters', () => {
  it('starts empty and survives garbage in storage', () => {
    expect(loadSavedFilters('signups')).toEqual([]);
    localStorage.setItem('fllare-admin.saved-filters.signups', '{oops');
    expect(loadSavedFilters('signups')).toEqual([]);
    localStorage.setItem('fllare-admin.saved-filters.signups', '[1,{"name":"ok","params":{}}]');
    expect(loadSavedFilters('signups')).toEqual([{ name: 'ok', params: {} }]);
  });
  it('saves, trims, overwrites by name and drops empty params', () => {
    saveFilter('signups', ' Net ', { q: '.net', status: '', from: '' });
    saveFilter('signups', 'Net', { q: '.example.net' });
    expect(loadSavedFilters('signups')).toEqual([{ name: 'Net', params: { q: '.example.net' } }]);
  });
  it('keeps scopes apart and deletes by name', () => {
    saveFilter('signups', 'a', { q: '1' }); saveFilter('audit', 'a', { q: '2' });
    expect(deleteFilter('signups', 'a')).toEqual([]);
    expect(loadSavedFilters('audit')).toHaveLength(1);
  });
});
