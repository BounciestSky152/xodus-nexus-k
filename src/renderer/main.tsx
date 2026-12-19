import React from 'react';
import ReactDOM from 'react-dom/client';
import App, { applySavedTheme } from './App';
import { NexusOverlayView, NexusNoticeView } from './Overlay';
import { XboxVoiceHost } from './XboxVoiceHost';
import './styles.css';
import './light-theme.css';
import './panel-glass.css';
import './ambient.css';

applySavedTheme();
const view = window.location.hash;
if (view === '#overlay' || view === '#notice') document.documentElement.dataset.view = 'overlay';
ReactDOM.createRoot(document.getElementById('root')!).render(
  // #xbox-media is the hidden window that owns Xbox party audio.
  view === '#xbox-media' ? <XboxVoiceHost api={window.launcher} />
    : <React.StrictMode>{view === '#overlay' ? <NexusOverlayView /> : view === '#notice' ? <NexusNoticeView /> : <App />}</React.StrictMode>,
);
