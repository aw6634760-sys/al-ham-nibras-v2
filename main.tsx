import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register PWA service worker for instant offline app loading & result caching
registerSW({
  immediate: true,
  onOfflineReady() {
    // Cached silently for instant offline startup
  },
});

createRoot(document.getElementById('root')!).render(<App />);
