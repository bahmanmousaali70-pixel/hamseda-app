export type RefighoMemoryCategory = 'preference' | 'personal' | 'routine' | 'important';

export interface RefighoMemory {
  id: string;
  category: RefighoMemoryCategory;
  content: string;
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'refigho_personal_memory_v1';
const MAX_ITEMS = 300;
const MAX_LENGTH = 600;

function readAll(): RefighoMemory[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is RefighoMemory =>
      item && typeof item.id === 'string' &&
      typeof item.content === 'string' &&
      typeof item.createdAt === 'number' &&
      ['preference', 'personal', 'routine', 'important'].includes(item.category)
    ).slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

/** Local-first personal memory. It is deliberately not synced to the cloud by default. */
export function listRefighoMemories(): RefighoMemory[] {
  return readAll().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveRefighoMemory(
  content: string,
  category: RefighoMemoryCategory = 'personal'
): RefighoMemory | null {
  const clean = content.trim().replace(/\s+/g, ' ').slice(0, MAX_LENGTH);
  if (!clean) return null;
  const items = readAll();
  const existing = items.find(item => item.content.toLocaleLowerCase('fa') === clean.toLocaleLowerCase('fa'));
  const now = Date.now();
  const next: RefighoMemory = existing
    ? {...existing, category, updatedAt: now}
    : {id: `mem_${now}_${Math.random().toString(36).slice(2, 8)}`, category, content: clean, createdAt: now, updatedAt: now};
  const merged = [next, ...items.filter(item => item.id !== next.id)].slice(0, MAX_ITEMS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    return next;
  } catch {
    return null;
  }
}

export function deleteRefighoMemory(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readAll().filter(item => item.id !== id)));
  } catch {
    // Keep the app usable when local storage is unavailable.
  }
}

export function clearRefighoMemories(): void {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}

export function findRelevantRefighoMemories(query: string, limit = 8): RefighoMemory[] {
  const terms = query.toLocaleLowerCase('fa').split(/\s+/).filter(word => word.length > 2);
  if (!terms.length) return [];
  return readAll()
    .map(item => ({item, score: terms.reduce((n, term) => n + (item.content.toLocaleLowerCase('fa').includes(term) ? 1 : 0), 0)}))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt)
    .slice(0, limit)
    .map(entry => entry.item);
}
