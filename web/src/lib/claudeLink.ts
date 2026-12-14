// Посилання на Claude Project «Їжа»: зберігається на пристрої (у репо його немає).
const KEY = 'fitness.claudeProjectUrl';
const FALLBACK = 'https://claude.ai/projects';

export function loadClaudeUrl(): string {
  return localStorage.getItem(KEY) || '';
}

export function saveClaudeUrl(url: string) {
  if (url) localStorage.setItem(KEY, url);
  else localStorage.removeItem(KEY);
}

/** Куди веде кнопка: збережений проджект або список проджектів. */
export function claudeHref(): string {
  return loadClaudeUrl() || FALLBACK;
}

export function isClaudeUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'claude.ai' || u.hostname.endsWith('.claude.ai'));
  } catch {
    return false;
  }
}
