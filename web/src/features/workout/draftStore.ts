import { useEffect, useState } from 'react';
import type { Draft } from '../../lib/workout';

// Незавершене тренування живе в localStorage: можна закрити апку посеред тренування і продовжити.
const key = (userId: string) => `fitness.draft.${userId}`;

export function loadDraft(userId: string): Draft | null {
  try {
    return JSON.parse(localStorage.getItem(key(userId)) || 'null');
  } catch {
    return null;
  }
}

export function hasDraft(userId: string) {
  return !!loadDraft(userId);
}

export function useDraft(userId: string) {
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft(userId));
  useEffect(() => {
    if (draft) localStorage.setItem(key(userId), JSON.stringify(draft));
    else localStorage.removeItem(key(userId));
  }, [draft, userId]);
  return [draft, setDraft] as const;
}
