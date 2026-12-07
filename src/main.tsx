import React from 'react';
import { createRoot } from 'react-dom/client';
import { installTauriKronoBridge } from './bridge/tauri-krono';
import { App } from './app/App';
import '@fontsource/jersey-15/400.css';
import '@fontsource-variable/jetbrains-mono';
import './study/interface.css';

installTauriKronoBridge();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
