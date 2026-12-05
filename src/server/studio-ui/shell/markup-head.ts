import { ICON_PATHS } from './icons.js';
import { wordmark } from './brand.js';

const svg = (name: string): string =>
  `<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${ICON_PATHS[name]}</svg>`;

// Document head close, sidebar frame and top bar (needs version and project name).
export function markupHead(version: string, projectName: string, projectHidden: string): string {
  return String.raw`</head>
<body>
<div class="toast-host" id="toasts" role="status" aria-live="polite"></div>

<div class="app">
<aside class="side" aria-label="Studio navigation">
  <div class="brand">${wordmark()}${wordmark({ rail: true })}<b>Studio</b></div>
  <div id="side-nav"></div>
  <div class="side-foot">
    <span class="foot-project" id="project-name"${projectHidden}>${projectName}</span>
    <div id="side-foot"></div>
    <span class="ver">v${version}</span>
  </div>
</aside>

<div class="main">
<header class="top">
  <span class="crumb">Studio / <b id="crumb-view">Home</b></span>
  <span class="spacer" aria-hidden="true"></span>
  <div class="top-right">
    <button class="btn" id="btn-find" type="button" aria-keyshortcuts="Control+K Meta+K">${svg('search')}<span>Find task</span><span class="kbd">Ctrl+K</span></button>
    <button class="btn ghost" id="btn-theme" type="button" title="Switch light or dark" aria-label="Switch light or dark"><span class="ic-sun">${svg('sun')}</span><span class="ic-moon">${svg('moon')}</span></button>
    <span class="live" id="live" data-state="connecting" role="status" aria-live="polite"><i class="live-dot" id="live-dot" aria-hidden="true"></i><span id="live-label">Connecting</span></span>
  </div>
</header>
<div id="pulse" class="pulse-strip" aria-live="polite"></div>
<p class="banner" id="banner" role="alert" hidden>Studio lost contact with nativ. Retrying. <button class="btn small" id="banner-retry" type="button">Retry</button></p>

<p class="banner" id="queue-banner" role="status" hidden><span id="queue-banner-text"></span></p>

<main class="page" id="main" tabindex="-1">
`;
}
