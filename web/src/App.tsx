import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { type Config, createApi, loadConfig, saveConfig } from './api/client';
import { AppContext, snapshotKey } from './api/hooks';
import { applyOp, createOutbox } from './api/outbox';
import type { Bootstrap } from './api/types';
import { SyncBadge } from './components/SyncBadge';
import { hasDraft } from './features/workout/draftStore';
import { WorkoutScreen } from './features/workout/WorkoutScreen';
import { HomeScreen } from './features/home/HomeScreen';
import { ProgressScreen } from './features/progress/ProgressScreen';
import { SetupScreen } from './features/setup/SetupScreen';
import { WeightScreen } from './features/weight/WeightScreen';

export type Tab = 'home' | 'workout' | 'progress' | 'weight';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'Головна', icon: '⌂' },
  { id: 'workout', label: 'Тренування', icon: '🏋' },
  { id: 'progress', label: 'Прогрес', icon: '📈' },
  { id: 'weight', label: 'Вага', icon: '⚖' }
];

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
  const [tab, setTab] = useState<Tab>(() => (hasDraft(cfg.userId!) ? 'workout' : 'home'));
  // відкрита вправа у «Прогресі»; ключ скидає екран при переході з вкладки
  const [openExercise, setOpenExercise] = useState<string | null>(null);
  const [progressKey, setProgressKey] = useState(0);
  const goTab = (t: Tab, exerciseId: string | null = null) => {
    if (t === 'progress') {
      setOpenExercise(exerciseId);
      setProgressKey((k) => k + 1);
    }
    setTab(t);
    window.scrollTo(0, 0);
  };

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
        {tab === 'home' && <HomeScreen go={goTab} />}
        {tab === 'weight' && <WeightScreen />}
        {tab === 'workout' && <WorkoutScreen />}
        {tab === 'progress' && <ProgressScreen key={progressKey} initialExercise={openExercise} />}
      </main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => goTab(t.id)}>
            <span className="tab-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </AppContext.Provider>
  );
}

