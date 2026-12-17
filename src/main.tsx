import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Ignore benign Chromium ResizeObserver loop notifications triggered during rapid layout transitions
window.addEventListener('error', (event) => {
  if (
    typeof event.message === 'string' &&
    event.message.includes('ResizeObserver loop')
  ) {
    event.stopImmediatePropagation();
  }
});

createRoot(document.getElementById('root')!).render(<App />);
