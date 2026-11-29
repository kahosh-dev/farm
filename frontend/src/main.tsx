import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { startSyncEngine } from './sync/engine';
import './styles/tokens.css';
import './styles/base.css';
import './styles/workflows.css';
import './styles/phase-six.css';
import './styles/phase-seven.css';
import './styles/phase-nine.css';

startSyncEngine();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
