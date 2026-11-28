/** Report stylesheet. Colors are tokens on :root, redefined for dark mode. */
export const STYLES = String.raw`
:root {
  color-scheme: light;
  --bg: #f6f8fa;
  --surface: #ffffff;
  --surface-2: #f0f3f6;
  --border: #d8dee4;
  --text: #1f2328;
  --muted: #59636e;
  --accent: #0969da;
  --accent-soft: #ddf4ff;
  --focus: #0969da;
  --dir-bg: #eef1f4;
  --dir-label: #59636e;
  --cell-stroke: #ffffff;
  --heat-0: #e3e8ee;
  --heat-1: #fdeccb;
  --heat-2: #fbcf87;
  --heat-3: #f5a05c;
  --heat-4: #e96c43;
  --heat-5: #cf3d2c;
  --heat-6: #9f1d17;
  --line: #cf3d2c;
  --bar: #c8d1da;
  --shadow: 0 8px 24px rgba(31, 35, 40, 0.12);
  --scrim: rgba(31, 35, 40, 0.35);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #0d1117;
    --surface: #151b23;
    --surface-2: #1c232c;
    --border: #30363d;
    --text: #e6edf3;
    --muted: #9198a1;
    --accent: #4493f8;
    --accent-soft: #12263f;
    --focus: #4493f8;
    --dir-bg: #1b222b;
    --dir-label: #9198a1;
    --cell-stroke: #0d1117;
    --heat-0: #2a313b;
    --heat-1: #5c4a24;
    --heat-2: #86602a;
    --heat-3: #a9612a;
    --heat-4: #cc5430;
    --heat-5: #e5483a;
    --heat-6: #ff6b5c;
    --line: #ff6b5c;
    --bar: #3a434e;
    --shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    --scrim: rgba(0, 0, 0, 0.55);
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0d1117;
  --surface: #151b23;
  --surface-2: #1c232c;
  --border: #30363d;
  --text: #e6edf3;
  --muted: #9198a1;
  --accent: #4493f8;
  --accent-soft: #12263f;
  --focus: #4493f8;
  --dir-bg: #1b222b;
  --dir-label: #9198a1;
  --cell-stroke: #0d1117;
  --heat-0: #2a313b;
  --heat-1: #5c4a24;
  --heat-2: #86602a;
  --heat-3: #a9612a;
  --heat-4: #cc5430;
  --heat-5: #e5483a;
  --heat-6: #ff6b5c;
  --line: #ff6b5c;
  --bar: #3a434e;
  --shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  --scrim: rgba(0, 0, 0, 0.55);
}

* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  background: var(--bg);
  color: var(--text);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
code, .mono { font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace; font-size: 12.5px; }
button, select, input { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.wrap { max-width: 1280px; margin: 0 auto; padding: 0 24px; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 20px 0 8px; }
.brand { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.brand .logo { font-weight: 700; letter-spacing: -0.01em; }
.brand .logo span { color: var(--line); }
.brand h1 { margin: 0; font-size: 20px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { color: var(--muted); font-size: 13px; margin: 0 0 16px; overflow-wrap: anywhere; }
.icon-btn {
  border: 1px solid var(--border); background: var(--surface); border-radius: 8px;
  padding: 6px 10px; cursor: pointer; white-space: nowrap;
}
.icon-btn:hover { background: var(--surface-2); }

.kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px; }
.kpi .label { color: var(--muted); font-size: 12px; }
.kpi .value { font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; }
.kpi .hint { color: var(--muted); font-size: 12px; }

.controls { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 16px; }
.controls label { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
.controls select, .controls input {
  background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 5px 8px; color: var(--text);
}
.controls input { min-width: 200px; }

.grid { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; align-items: start; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; min-width: 0; }
.card h2 { font-size: 14px; margin: 0 0 12px; font-weight: 600; }
.card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; }
.card-head h2 { margin: 0; }

.crumbs { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; font-size: 13px; min-width: 0; }
.crumbs button { border: 0; background: none; padding: 2px 4px; border-radius: 6px; cursor: pointer; color: var(--accent); }
.crumbs button:hover { background: var(--accent-soft); }
.crumbs .sep { color: var(--muted); }
.crumbs .here { padding: 2px 4px; font-weight: 600; }

#treemap { position: relative; width: 100%; min-height: 320px; }
#treemap svg { display: block; width: 100%; height: auto; }
#treemap .dir rect { fill: var(--dir-bg); }
#treemap .dir text { fill: var(--dir-label); font-size: 11px; pointer-events: none; }
#treemap .dir .hit { fill: transparent; cursor: zoom-in; }
#treemap .cell rect { stroke: var(--cell-stroke); stroke-width: 1; cursor: pointer; }
#treemap .cell.low rect { opacity: 0.5; }
#treemap .cell:hover rect, #treemap .cell:focus rect { stroke: var(--text); stroke-width: 2; }
#treemap .cell.selected rect { stroke: var(--accent); stroke-width: 3; }
#treemap .cell text { font-size: 11px; pointer-events: none; }
#treemap .cell:focus { outline: none; }
.empty { color: var(--muted); padding: 48px 16px; text-align: center; }

.legend { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-top: 12px; color: var(--muted); font-size: 12px; }
.legend .scale { display: inline-flex; align-items: center; gap: 6px; }
.legend .swatches { display: inline-flex; }
.legend .swatches i { width: 18px; height: 10px; display: block; }
.legend .swatches i:first-child { border-radius: 3px 0 0 3px; }
.legend .swatches i:last-child { border-radius: 0 3px 3px 0; }
.legend .low-swatch { width: 18px; height: 10px; border-radius: 3px; background: var(--heat-4); opacity: 0.5; display: inline-block; }

.ranking ol { list-style: none; margin: 0; padding: 0; }
.ranking li + li { border-top: 1px solid var(--border); }
.rank-btn {
  display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; gap: 2px 8px; width: 100%;
  border: 0; background: none; text-align: left; padding: 8px 6px; border-radius: 8px; cursor: pointer;
}
.rank-btn:hover { background: var(--surface-2); }
.rank-btn.selected { background: var(--accent-soft); }
.rank-btn .n { color: var(--muted); font-variant-numeric: tabular-nums; }
.rank-btn .f { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
.rank-btn .f bdi { direction: ltr; }
.rank-btn .s { font-weight: 600; font-variant-numeric: tabular-nums; }
.rank-btn .why { grid-column: 2 / 4; color: var(--muted); font-size: 12px; }
.rank-btn .bar { grid-column: 2 / 4; height: 4px; border-radius: 2px; background: var(--surface-2); overflow: hidden; }
.rank-btn .bar i { display: block; height: 100%; }
.more-btn { width: 100%; margin-top: 8px; }
.note { color: var(--muted); font-size: 12px; margin: 12px 0 0; }

.trend { margin: 16px 0; }
#trend svg { display: block; width: 100%; height: auto; }
#trend .axis { fill: var(--muted); font-size: 11px; }
#trend .grid-line { stroke: var(--border); }
#trend .bar { fill: var(--bar); }
#trend .rfi { fill: none; stroke: var(--line); stroke-width: 2; }
#trend .dot { fill: var(--line); }
.trend-legend { display: flex; gap: 16px; color: var(--muted); font-size: 12px; }
.trend-legend i { display: inline-block; width: 12px; height: 3px; vertical-align: middle; margin-right: 6px; }

footer { color: var(--muted); font-size: 12px; padding: 8px 0 32px; }

.scrim { position: fixed; inset: 0; background: var(--scrim); z-index: 10; }
.drawer {
  position: fixed; top: 0; right: 0; bottom: 0; width: min(560px, 100vw); z-index: 11;
  background: var(--surface); border-left: 1px solid var(--border); box-shadow: var(--shadow);
  display: flex; flex-direction: column;
}
.drawer[hidden], .scrim[hidden] { display: none; }
.drawer-head { padding: 16px 20px; border-bottom: 1px solid var(--border); display: flex; gap: 12px; align-items: flex-start; }
.drawer-head h2 { margin: 0; font-size: 15px; overflow-wrap: anywhere; flex: 1; }
.drawer-body { padding: 16px 20px 32px; overflow: auto; }
.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-bottom: 16px; }
.stat { background: var(--surface-2); border-radius: 8px; padding: 8px 10px; }
.stat .label { color: var(--muted); font-size: 11px; }
.stat .value { font-weight: 600; font-variant-numeric: tabular-nums; }
.warn { background: var(--accent-soft); border-radius: 8px; padding: 8px 10px; margin-bottom: 12px; font-size: 13px; }
.sig-row { display: grid; grid-template-columns: 140px minmax(0, 1fr) 64px; gap: 8px; align-items: center; font-size: 13px; margin: 4px 0; }
.sig-row .track { height: 8px; background: var(--surface-2); border-radius: 4px; overflow: hidden; }
.sig-row .track i { display: block; height: 100%; background: var(--heat-4); }
.sig-row .w { text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.section-title { font-size: 13px; font-weight: 600; margin: 20px 0 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.incident { border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
.incident .meta { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; color: var(--muted); }
.incident .sig { color: var(--text); font-weight: 600; }
.incident .task { margin: 6px 0 0; font-size: 13px; }
.incident .ev { margin: 6px 0 0; padding: 6px 8px; background: var(--surface-2); border-radius: 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
.incident .ev b { color: var(--muted); font-weight: 500; margin-right: 6px; font-family: inherit; }
.copied { color: var(--muted); font-size: 12px; }

@media (max-width: 960px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .wrap { padding: 0 16px; }
  .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .controls input { min-width: 0; width: 100%; }
  .controls label { flex: 1 1 140px; }
  .controls label select { flex: 1; }
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sig-row { grid-template-columns: 110px minmax(0, 1fr) 52px; }
}
`;
