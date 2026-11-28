import type { ReportData } from './data.js';
import { STYLES } from './styles.js';

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** JSON that is safe inside a <script> element: no "</script>", no HTML comments, no line separators. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Script bodies must not contain "</script" either. */
function safeScript(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script');
}

export function renderHtml(data: ReportData, appJs: string): string {
  const title = `stuckmap · ${data.repoName}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="generator" content="stuckmap ${escapeHtml(data.version)}">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div class="brand"><span class="logo">stuck<span>map</span></span><h1 id="repo-name"></h1></div>
    <button class="icon-btn" id="theme" type="button" aria-label="Color theme">Theme: auto</button>
  </header>
  <p class="sub" id="subtitle"></p>
  <section class="kpis" aria-label="Summary">
    <div class="kpi"><div class="label">Repo Friction Index</div><div class="value" id="kpi-rfi">–</div><div class="hint">friction per episode</div></div>
    <div class="kpi"><div class="label">Episodes</div><div class="value" id="kpi-episodes">–</div><div class="hint" id="kpi-agents"></div></div>
    <div class="kpi"><div class="label">Files with friction</div><div class="value" id="kpi-files">–</div><div class="hint" id="kpi-files-hint"></div></div>
    <div class="kpi"><div class="label">Most stuck</div><div class="value mono" id="kpi-top" style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">–</div><div class="hint" id="kpi-top-hint"></div></div>
  </section>
  <section class="controls" aria-label="Filters">
    <label>Agent <select id="f-agent"></select></label>
    <label>Window <select id="f-window"></select></label>
    <label>Area <select id="f-area"><option value="loc">Lines of code</option><option value="exposure">Episodes</option></select></label>
    <label>Find <input id="f-find" type="search" placeholder="Filter files…" autocomplete="off"></label>
  </section>
  <main class="grid">
    <section class="card" aria-label="Heatmap">
      <div class="card-head"><nav class="crumbs" id="crumbs" aria-label="Directory"></nav></div>
      <div id="treemap"></div>
      <div class="legend" id="legend"></div>
    </section>
    <aside class="card ranking" aria-label="Ranking">
      <h2>Most stuck files</h2>
      <ol id="ranking"></ol>
      <p class="note" id="ranking-note"></p>
    </aside>
  </main>
  <section class="card trend" aria-label="Trend">
    <div class="card-head"><h2>Friction over time</h2>
      <div class="trend-legend"><span><i style="background:var(--line)"></i>RFI per week</span><span><i style="background:var(--bar);height:8px"></i>episodes</span></div>
    </div>
    <div id="trend"></div>
  </section>
  <footer id="footer"></footer>
</div>
<div class="scrim" id="scrim" hidden></div>
<aside class="drawer" id="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" hidden>
  <div class="drawer-head"><h2 id="drawer-title" class="mono"></h2><button class="icon-btn" id="drawer-close" type="button" aria-label="Close">✕</button></div>
  <div class="drawer-body" id="drawer-body"></div>
</aside>
<script type="application/json" id="stuckmap-data">${safeJson(data)}</script>
<script>${safeScript(appJs)}</script>
</body>
</html>
`;
}
