import { wordmark } from './brand.js';

// Document head close, then the three panels: sidebar, main (left open) and the right panel below.
export function markupHead(version: string, projectName: string, projectHidden: string): string {
  return String.raw`</head>
<body>
<div class="toast-host" id="toasts" role="status" aria-live="polite"></div>
<p class="sr-only" id="live-status" role="status" aria-live="polite"></p>

<div class="app-root">
<div class="bento-app">
<aside class="side bento-side" aria-label="Studio navigation">
  <div class="brand">${wordmark()}${wordmark({ rail: true })}<b>Studio</b></div>
  <div id="side-nav"></div>
  <div class="side-foot">
    <span class="foot-project" id="project-name"${projectHidden}>${projectName}</span>
    <div id="side-foot"></div>
    <span class="ver">v${version}</span>
  </div>
</aside>

<main class="page bento-main" id="main" tabindex="-1">
<p class="banner" id="banner" role="alert" hidden>Studio lost contact with nativ. Retrying. <button class="btn small" id="banner-retry" type="button">Retry</button></p>
<p class="banner" id="queue-banner" role="status" hidden><span id="queue-banner-text"></span></p>
`;
}

// The right panel, placed after the closing main tag. Its cards arrive with their own screens.
export const markupRight = String.raw`<aside id="bento-right-panel" aria-label="Decisions and messages"></aside>
`;
