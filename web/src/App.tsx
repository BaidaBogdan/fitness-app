import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { type Config, createApi, loadConfig, saveConfig } from './api/client';
import { AppContext, snapshotKey } from './api/hooks';
import { applyOp, createOutbox } from './api/outbox';
import type { Bootstrap } from './api/types';
import { ChartIcon, DumbbellIcon, FoodIcon, HomeIcon, ScaleIcon } from './components/Icons';
import { SyncBadge } from './components/SyncBadge';
import { ToastHost } from './components/Toast';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { hasDraft } from './features/workout/draftStore';
import { WorkoutScreen } from './features/workout/WorkoutScreen';
import { FoodScreen } from './features/food/FoodScreen';
import { HomeScreen } from './features/home/HomeScreen';
import { ProgressScreen } from './features/progress/ProgressScreen';
import { SetupScreen } from './features/setup/SetupScreen';
import { WeightScreen } from './features/weight/WeightScreen';

export type Tab = 'home' | 'workout' | 'food' | 'progress' | 'weight';

const TABS: { id: Tab; label: string; Icon: () => React.JSX.Element }[] = [
  { id: 'home', label: 'Головна', Icon: HomeIcon },
  { id: 'workout', label: 'Тренування', Icon: DumbbellIcon },
  { id: 'food', label: 'Їжа', Icon: FoodIcon },
  { id: 'progress', label: 'Прогрес', Icon: ChartIcon },
  { id: 'weight', label: 'Вага', Icon: ScaleIcon }
];

const TAB_IDS = TABS.map((t) => t.id) as string[];

/**
 * Вкладка з посилання: ?open=weight (пуш-нагадування), ?open=food&date=2026-12-14 (з Claude Project).
 * Параметри прибираємо з адреси. Читаємо один раз при старті.
 */
const LINK = (() => {
  const url = new URL(location.href);
  const open = url.searchParams.get('open');
  const date = url.searchParams.get('date');
  if (!open && !date) return { tab: null, date: null };
  url.searchParams.delete('open');
  url.searchParams.delete('date');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
  return {
    tab: open && TAB_IDS.includes(open) ? (open as Tab) : null,
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
  };
})();

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } }
});

export default function App() {
  const [cfg, setCfg] = useState<Config | null>(() => loadConfig());
  const [picking, setPicking] = useState(false);

  if (!cfg || !cfg.userId || picking) {
    return (
      <SetupScreen
        initial={cfg}
        onDone={(c) => {
          setCfg(c);
          setPicking(false);
        }}
      />
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <Main
        key={cfg.userId}
        cfg={cfg}
        switchUser={() => setPicking(true)}
        logout={() => {
          saveConfig(null);
          setCfg(null);
        }}
      />
    </QueryClientProvider>
  );
}

function Main({ cfg, switchUser, logout }: { cfg: Config; switchUser: () => void; logout: () => void }) {
  const api = useMemo(() => createApi(cfg), [cfg]);
  const qc = useQueryClient();
  const outbox = useMemo(() => {
    const key = ['bootstrap', cfg.userId];
    return createOutbox(cfg, {
      onItemSynced: (op) => {
        const prev = qc.getQueryData<Bootstrap>(key);
        if (!prev) return;
        const next = applyOp(prev, op, cfg.userId!);
        qc.setQueryData(key, next);
        localStorage.setItem(snapshotKey(cfg.userId!), JSON.stringify(next));
      },
      onSynced: () => void qc.invalidateQueries({ queryKey: key })
    });
  }, [cfg, qc]);
  const [tab, setTab] = useState<Tab>(() => LINK.tab ?? (hasDraft(cfg.userId!) ? 'workout' : 'home'));
  const [settings, setSettings] = useState(false);
  // відкрита вправа у «Прогресі»; ключ скидає екран при переході з вкладки
  const [openExercise, setOpenExercise] = useState<string | null>(null);
  const [progressKey, setProgressKey] = useState(0);
  // день з посилання (?date=) — лише для першого відкриття «Їжі»; будь-яка навігація його скидає
  const [foodDate, setFoodDate] = useState<string | null>(LINK.date);
  const goTab = (t: Tab, exerciseId: string | null = null) => {
    setFoodDate(null);
    if (t === 'progress') {
      setOpenExercise(exerciseId);
      setProgressKey((k) => k + 1);
    }
    setTab(t);
    setSettings(false);
    window.scrollTo(0, 0);
  };

  // тап по сповіщенню, коли апка вже відкрита
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'open' && TAB_IDS.includes(e.data.tab)) goTab(e.data.tab);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  });

  // досилаємо чергу: при старті, при появі мережі, при поверненні в апку
  useEffect(() => {
    const flush = () => void outbox.flush();
    const onVisible = () => document.visibilityState === 'visible' && flush();
    flush();
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [outbox]);

  return (
    <AppContext.Provider value={{ cfg, api, outbox, logout, switchUser }}>
      <main className="content">
        <SyncBadge />
        {settings ? (
          <SettingsScreen onClose={() => setSettings(false)} />
        ) : (
          <>
            {tab === 'home' && (
              <HomeScreen
                go={goTab}
                openSettings={() => {
                  setSettings(true);
                  window.scrollTo(0, 0);
                }}
              />
            )}
            {tab === 'weight' && <WeightScreen />}
            {tab === 'workout' && <WorkoutScreen />}
            {tab === 'food' && <FoodScreen initialDate={foodDate} />}
            {tab === 'progress' && <ProgressScreen key={progressKey} initialExercise={openExercise} />}
          </>
        )}
      </main>
      <ToastHost />
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id && !settings ? 'active' : ''} onClick={() => goTab(t.id)}>
            <span className="tab-icon">
              <t.Icon />
            </span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </AppContext.Provider>
  );
}

