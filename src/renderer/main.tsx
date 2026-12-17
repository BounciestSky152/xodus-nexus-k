import React from 'react';
import ReactDOM from 'react-dom/client';
import App, { applySavedTheme } from './App';
import { NexusOverlayView } from './Overlay';
import './styles.css';
import './light-theme.css';
import './ambient.css';

applySavedTheme();
const overlay = window.location.hash === '#overlay';
if (overlay) document.documentElement.dataset.view = 'overlay';
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{overlay ? <NexusOverlayView /> : <App />}</React.StrictMode>,
);
