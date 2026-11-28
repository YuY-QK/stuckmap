import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { hierarchy, treemap, treemapSquarify } from 'd3-hierarchy';
import { ADAPTER_NAMES } from '../adapters/index.js';
import type { FileScore } from '../scoring/score.js';
import { escapeHtml } from '../report/template.js';
import { rankedFiles, type ScanReport } from './scan.js';

/**
 * Share card (docs/design.md §4.6): a 1200×630 image of a repo's most-stuck
 * files. Built as SVG; PNG is rendered with @resvg/resvg-js when available.
 * `anonymize` replaces every path segment and the repo name with stable hashes.
 */
export interface CardOptions {
  anonymize?: boolean;
  top?: number;
}

const W = 1200;
const H = 630;
const HEAT = ['#2a313b', '#5c4a24', '#86602a', '#a9612a', '#cc5430', '#e5483a', '#ff6b5c'];
const FONT = "'Inter', 'Segoe UI', 'Helvetica Neue', 'DejaVu Sans', 'Noto Sans', 'Noto Sans CJK SC', 'PingFang SC', Arial, sans-serif";
const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', 'Noto Sans Mono CJK SC', monospace";

const h4 = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 4);

export function anonymizePath(p: string): string {
  const parts = p.split('/');
  return parts
    .map((seg, i) => {
      if (i < parts.length - 1) return `dir-${h4(seg)}`;
      const ext = path.posix.extname(seg);
      return `file-${h4(seg)}${ext}`;
    })
    .join('/');
}

/** Approximate text width in px (wide chars count double). */
function textWidth(text: string, size: number, mono = false): number {
  let units = 0;
  for (const ch of text) units += ch.charCodeAt(0) > 0x2e80 ? 1.9 : mono ? 1 : 0.95;
  return units * size * (mono ? 0.6 : 0.56);
}

function fit(text: string, size: number, maxPx: number, mono = false): string {
  if (textWidth(text, size, mono) <= maxPx) return text;
  // Keep the end of a path (the file name is the interesting part).
  let s = text;
  while (s.length > 4 && textWidth(`…${s}`, size, mono) > maxPx) s = s.slice(1);
  return `…${s}`;
}

function heat(score: number, max: number, raw: number): string {
  if (raw <= 0 || max <= 0) return HEAT[0]!;
  return HEAT[Math.max(1, Math.min(6, Math.ceil((score / max) * 6)))]!;
}

export function buildCardSvg(report: ScanReport, opts: CardOptions = {}): string {
  const anon = Boolean(opts.anonymize);
  const name = (p: string) => (anon ? anonymizePath(p) : p);
  const repoName = anon ? 'a private repository' : path.basename(report.repo);
  const ranked = rankedFiles(report);
  const top = ranked.slice(0, opts.top ?? 5);
  const max = Math.max(0, ...report.files.filter((f) => f.raw > 0).map((f) => f.score));
  const agents = Object.keys(report.agents)
    .map((k) => ADAPTER_NAMES[k as keyof typeof ADAPTER_NAMES] ?? k)
    .join(' + ');

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d1117"/><stop offset="1" stop-color="#161b22"/></linearGradient></defs>',
    `<rect width="${W}" height="${H}" fill="url(#bg)"/>`,
    `<text x="56" y="76" font-family="${FONT}" font-size="26" font-weight="700" fill="#e6edf3">stuck<tspan fill="#ff6b5c">map</tspan></text>`,
    `<text x="56" y="138" font-family="${FONT}" font-size="40" font-weight="700" fill="#e6edf3">${escapeHtml(fit(`Where AI agents get stuck in ${repoName}`, 40, 1088))}</text>`,
  );

  // Left: KPIs + ranking.
  parts.push(
    `<text x="56" y="200" font-family="${FONT}" font-size="18" fill="#9198a1">Repo Friction Index</text>`,
    `<text x="56" y="254" font-family="${FONT}" font-size="56" font-weight="700" fill="#ff6b5c">${report.rfi.toFixed(2)}</text>`,
    `<text x="250" y="200" font-family="${FONT}" font-size="18" fill="#9198a1">Episodes</text>`,
    `<text x="250" y="254" font-family="${FONT}" font-size="56" font-weight="700" fill="#e6edf3">${report.episodes}</text>`,
  );
  const listTop = 310;
  const rowH = 54;
  if (top.length === 0) {
    parts.push(`<text x="56" y="${listTop + 30}" font-family="${FONT}" font-size="22" fill="#9198a1">No stuck files yet 🎉</text>`);
  }
  top.forEach((f: FileScore, i) => {
    const y = listTop + i * rowH;
    const barW = max ? Math.max(8, (f.score / max) * 520) : 0;
    parts.push(
      `<text x="56" y="${y + 20}" font-family="${FONT}" font-size="18" fill="#9198a1">${i + 1}</text>`,
      `<text x="84" y="${y + 20}" font-family="${MONO}" font-size="20" fill="#e6edf3">${escapeHtml(fit(name(f.file), 20, 440, true))}</text>`,
      `<text x="620" y="${y + 20}" font-family="${FONT}" font-size="20" font-weight="700" fill="#e6edf3" text-anchor="end">${f.score.toFixed(1)}</text>`,
      `<rect x="84" y="${y + 30}" width="520" height="6" rx="3" fill="#21262d"/>`,
      `<rect x="84" y="${y + 30}" width="${barW.toFixed(1)}" height="6" rx="3" fill="${heat(f.score, max, f.raw)}"/>`,
    );
  });

  // Right: mini treemap of every file agents touched.
  const box = { x: 680, y: 190, w: 464, h: 360 };
  const files = report.files;
  if (files.length) {
    const root = hierarchy<{ children?: FileScore[] } | FileScore>({ children: files }, (d) => ('children' in d ? d.children : undefined))
      .sum((d) => ('file' in d ? Math.max(1, d.exposure) : 0))
      .sort((x, y) => (y.value ?? 0) - (x.value ?? 0));
    const laid = treemap<{ children?: FileScore[] } | FileScore>().tile(treemapSquarify).size([box.w, box.h]).paddingInner(2).round(true)(root);
    parts.push(`<g transform="translate(${box.x},${box.y})">`);
    for (const leaf of laid.leaves()) {
      const f = leaf.data as FileScore;
      const w = leaf.x1 - leaf.x0;
      const hh = leaf.y1 - leaf.y0;
      if (w < 1 || hh < 1) continue;
      parts.push(`<rect x="${leaf.x0}" y="${leaf.y0}" width="${w}" height="${hh}" rx="3" fill="${heat(f.score, max, f.raw)}"/>`);
      if (w > 70 && hh > 24) {
        const label = fit(path.posix.basename(name(f.file)), 12, w - 12, true);
        parts.push(`<text x="${leaf.x0 + 6}" y="${leaf.y0 + 17}" font-family="${MONO}" font-size="12" fill="#ffffff" fill-opacity="0.9">${escapeHtml(label)}</text>`);
      }
    }
    parts.push('</g>');
    parts.push(`<text x="${box.x}" y="${box.y + box.h + 28}" font-family="${FONT}" font-size="14" fill="#9198a1">area: episodes · color: how stuck</text>`);
  }

  const window = report.since ? `since ${report.since.slice(0, 10)}` : 'all time';
  parts.push(
    `<text x="56" y="${H - 36}" font-family="${FONT}" font-size="16" fill="#9198a1">${escapeHtml(`${agents || 'agent'} sessions · ${window} · 100% local`)}</text>`,
    `<text x="${W - 56}" y="${H - 36}" font-family="${FONT}" font-size="16" fill="#9198a1" text-anchor="end">github.com/YuY-QK/stuckmap</text>`,
    '</svg>',
  );
  return parts.join('\n');
}

export async function svgToPng(svg: string): Promise<Buffer> {
  let mod: typeof import('@resvg/resvg-js');
  try {
    mod = await import('@resvg/resvg-js');
  } catch {
    throw new Error('PNG rendering needs @resvg/resvg-js, which is not available on this platform. Write an .svg instead (-o card.svg).');
  }
  const r = new mod.Resvg(svg, { fitTo: { mode: 'width', value: W * 2 }, font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' } });
  return r.render().asPng();
}

export async function writeCard(file: string, svg: string): Promise<{ path: string; bytes: number }> {
  const out = path.resolve(file);
  const data = out.toLowerCase().endsWith('.svg') ? Buffer.from(svg) : await svgToPng(svg);
  writeFileSync(out, data);
  return { path: out, bytes: data.length };
}
