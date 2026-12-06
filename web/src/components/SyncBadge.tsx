import { useApp, useOutboxState } from '../api/hooks';

/** Показує, що є не відправлені на сервер зміни (офлайн) або помилку синхронізації. */
export function SyncBadge() {
  const { outbox } = useApp();
  const { items, syncing, lastError } = useOutboxState();
  if (!items.length && !lastError) return null;
  return (
    <button className={`sync-badge ${lastError && !items.length ? 'err' : ''}`} onClick={() => void outbox.flush()}>
      {items.length
        ? `${syncing ? '⟳ Синхронізую' : '⏳ Не відправлено'}: ${items.length}${!syncing && lastError ? ' · торкнись, щоб повторити' : ''}`
        : lastError}
    </button>
  );
}
