import { useState } from 'react';
import { type Config, fetchUsers, saveConfig } from '../../api/client';
import type { User } from '../../api/types';

export function SetupScreen({ initial, onDone }: { initial: Config | null; onDone: (c: Config) => void }) {
  const [apiUrl, setApiUrl] = useState(initial?.apiUrl ?? '');
  const [token, setToken] = useState(initial?.token ?? '');
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // якщо вже підключені — одразу показуємо вибір юзера
  const [autoLoaded, setAutoLoaded] = useState(false);
  if (initial && !autoLoaded) {
    setAutoLoaded(true);
    void connect(initial.apiUrl, initial.token);
  }

  async function connect(url = apiUrl, tok = token) {
    setError('');
    setBusy(true);
    try {
      const cfg = { apiUrl: url.trim(), token: tok.trim() };
      const list = await fetchUsers(cfg);
      saveConfig(cfg);
      setUsers(list);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function pick(u: User) {
    const cfg: Config = { apiUrl: apiUrl.trim(), token: token.trim(), userId: u.user_id };
    saveConfig(cfg);
    onDone(cfg);
  }

  return (
    <div className="setup">
      <h1>💪 Fitness</h1>
      {!users ? (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <label className="field">
            <span>URL Apps Script (…/exec)</span>
            <input
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/…/exec"
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              required
            />
          </label>
          <label className="field">
            <span>Токен</span>
            <input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              type="password"
              autoCapitalize="off"
              autoCorrect="off"
              required
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary" disabled={busy}>
            {busy ? 'Підключаюсь…' : 'Підключитись'}
          </button>
        </form>
      ) : (
        <div className="stack">
          <p className="muted center">Хто ти?</p>
          {users.map((u) => (
            <button key={u.user_id} className="btn big" onClick={() => pick(u)}>
              {u.name}
            </button>
          ))}
          <button className="btn link" onClick={() => setUsers(null)}>
            Змінити підключення
          </button>
        </div>
      )}
    </div>
  );
}
