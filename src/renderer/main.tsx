import React from 'react';
import ReactDOM from 'react-dom/client';
import App, { applySavedTheme } from './App';
import { applySavedLayout } from './handheld';
import { NexusOverlayView } from './Overlay';
import { NexusToastView } from './NexusToast';
import { XboxVoiceHost } from './XboxVoiceHost';
import './styles.css';
import './light-theme.css';
import './panel-glass.css';
import './ambient.css';
import './handheld.css';

applySavedTheme();
const view = window.location.hash;
if (view === '#overlay') document.documentElement.dataset.view = 'overlay';
if (view === '#toast') document.documentElement.dataset.view = 'toast';
if (!view) applySavedLayout();
ReactDOM.createRoot(document.getElementById('root')!).render(
  // #xbox-media is the hidden window that owns Xbox party audio.
  view === '#xbox-media' ? <XboxVoiceHost api={window.launcher} />
    : view === '#toast' ? <NexusToastView />
    : <React.StrictMode>{view === '#overlay' ? <NexusOverlayView /> : <App />}</React.StrictMode>,
);
