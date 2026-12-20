/**
 * Assistant conversation history, kept ONLY on this phone.
 *
 * Root cause of Bahman's bug (1.0.1676): the chat lived in a useState
 * inside AssistantView, and App renders that view only while the
 * assistant tab is active. Running a typed command navigated to another
 * tab (e.g. reminders), unmounting AssistantView; coming back re-created
 * it with just the welcome message, so the conversation from moments
 * earlier was gone. Persisting the last messages here means tab switches
 * — and even an app restart — restore the same conversation.
 */
export const ASSISTANT_CHAT_KEY = 'refigho_assistant_chat_v1';
export const ASSISTANT_CHAT_MAX = 40;

export interface StoredChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  action?: string;
  downloadUrl?: string;
  downloadTitle?: string;
  links?: {title: string; url: string}[];
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function isStoredMessage(value: unknown): value is StoredChatMessage {
  if (!value || typeof value !== 'object') return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === 'string' &&
    (m.sender === 'user' || m.sender === 'assistant') &&
    typeof m.text === 'string' &&
    m.text.trim().length > 0 &&
    typeof m.timestamp === 'string'
  );
}

export function loadAssistantChat(storage: StorageLike | null = defaultStorage()): StoredChatMessage[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(ASSISTANT_CHAT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredMessage).slice(-ASSISTANT_CHAT_MAX);
  } catch {
    return [];
  }
}

export function saveAssistantChat(
  messages: StoredChatMessage[],
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const clean = messages.filter(isStoredMessage).slice(-ASSISTANT_CHAT_MAX);
    storage.setItem(ASSISTANT_CHAT_KEY, JSON.stringify(clean));
  } catch {
    /* quota / private mode: chat still works for this session */
  }
}
