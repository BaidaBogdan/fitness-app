import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { type Config, createApi, loadConfig, saveConfig } from './api/client';
import { AppContext } from './api/hooks';
import { HomeScreen } from './features/home/HomeScreen';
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
  const [tab, setTab] = useState<Tab>('home');

  return (
    <AppContext.Provider value={{ cfg, api, logout, switchUser }}>
      <main className="content">
        {tab === 'home' && <HomeScreen go={setTab} />}
        {tab === 'weight' && <WeightScreen />}
        {tab === 'workout' && <Placeholder title="Тренування" text="Запис тренувань — наступний етап." />}
        {tab === 'progress' && <Placeholder title="Прогрес" text="Графіки прогресії вправ — етап 4." />}
      </main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <span className="tab-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </AppContext.Provider>
  );
}

function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="screen">
      <header className="screen-header">
        <h1>{title}</h1>
      </header>
      <p className="muted center pad">{text}</p>
    </div>
  );
}
