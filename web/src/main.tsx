import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { CrashGuard, installGlobalErrorLog, logError } from './components/CrashGuard';
import './styles.css';

installGlobalErrorLog();
registerSW({ immediate: true });

createRoot(document.getElementById('root')!, {
  // помилки поза CrashGuard — теж у журнал
  onUncaughtError: (e) => {
    console.error(e);
    logError(e);
  }
}).render(
  <StrictMode>
    <CrashGuard>
      <App />
    </CrashGuard>
  </StrictMode>
);
