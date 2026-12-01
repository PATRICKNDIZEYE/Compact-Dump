import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import { loadRuntimeConfig } from '@/lib/config';
import { setNonce } from 'get-nonce';
import { cspNonce } from '@/lib/csp-nonce';
import { App } from '@/App';

// Radix injects one <style> for scroll locking; the server stamps a per-request nonce into this meta tag so the CSP can allow exactly that.
const nonce = cspNonce();
if (nonce) setNonce(nonce);

await loadRuntimeConfig();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
