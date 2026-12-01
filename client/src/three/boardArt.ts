import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ArrowBigLeft,
  CableCar,
  Gem,
  Landmark,
  Rocket,
  Ship,
  Siren,
  Sparkles,
  Sun,
  TrainFront,
  TreePalm,
  Wifi,
  Shuffle,
  type LucideProps,
} from 'lucide-react';
import { BRAND } from '@shared/brand';
import { DISTRICTS, JAIL_INDEX, SALARY, TILES, type TileDef } from '@shared/board';
import { DECK_INFO } from '@shared/cards';
import type { BoardTheme } from './themes';
import { BOARD, BAND, CORNER, HALF, TILE_D, TILE_W, tileLayout } from './layout';

const ICONS: Record<string, ComponentType<LucideProps>> = {
  start: ArrowBigLeft,
  metro: TrainFront,
  ferry: Ship,
  tram: CableCar,
  hyperloop: Rocket,
  solar: Sun,
  wifi: Wifi,
  tax: Landmark,
  luxury: Gem,
  jackpot: Sparkles,
  twist: Shuffle,
  chill: TreePalm,
  busted: Siren,
};

const iconCache = new Map<string, Promise<HTMLImageElement>>();

function iconImage(key: string, color: string, stroke = 2): Promise<HTMLImageElement> {
  const id = `${key}|${color}|${stroke}`;
  let p = iconCache.get(id);
  if (!p) {
    const Comp = ICONS[key] ?? Sparkles;
    const svg = renderToStaticMarkup(createElement(Comp, { size: 256, color, strokeWidth: stroke, absoluteStrokeWidth: false }));
    const withNs = svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(withNs)}`;
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
    iconCache.set(id, p);
  }
  return p;
}

export const FONT_DISPLAY = '"Unbounded Variable", "Unbounded", system-ui, sans-serif';
export const FONT_UI = '"Geist Variable", "Geist", system-ui, sans-serif';

export async function ensureFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`800 64px ${FONT_DISPLAY}`),
      document.fonts.load(`600 64px ${FONT_DISPLAY}`),
      document.fonts.load(`700 64px ${FONT_UI}`),
      document.fonts.load(`500 64px ${FONT_UI}`),
    ]);
  } catch {
    /* fall back to system fonts */
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `#${((r << 16) | (g << 8) | bl).toString(16).padStart(6, '0')}`;
}

/** Wrap a name into at most `maxLines` lines that fit `maxWidth`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function fitFont(ctx: CanvasRenderingContext2D, lines: string[], weight: number, family: string, size: number, maxWidth: number): number {
  let s = size;
  for (; s > size * 0.55; s -= 1) {
    ctx.font = `${weight} ${s}px ${family}`;
    if (lines.every((l) => ctx.measureText(l).width <= maxWidth)) break;
  }
  return s;
}

export interface BoardArt {
  canvas: HTMLCanvasElement;
  /** pixels per world unit */
  scale: number;
}

/**
 * Paint the whole board top (tiles + center) into one canvas texture. World (x,z) maps to
 * canvas ((x + HALF) * scale, (z + HALF) * scale).
 */
export async function paintBoard(theme: BoardTheme, size = 4096): Promise<BoardArt> {
  await ensureFonts();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const S = size / BOARD;
  const B = theme.board;

  ctx.fillStyle = B.slab;
  ctx.fillRect(0, 0, size, size);

  // ------------------------------------------------------------ center
  const c0 = (HALF - (HALF - CORNER)) * S; // = CORNER * S
  const cSize = (BOARD - 2 * CORNER) * S;
  ctx.save();
  ctx.fillStyle = B.center;
  ctx.fillRect(c0, c0, cSize, cSize);
  // dotted pattern
  ctx.fillStyle = B.centerPattern;
  const step = 0.32 * S;
  for (let y = c0 + step / 2; y < c0 + cSize; y += step) {
    for (let x = c0 + step / 2; x < c0 + cSize; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, 0.035 * S, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // soft vignette ring
  const grad = ctx.createRadialGradient(size / 2, size / 2, cSize * 0.15, size / 2, size / 2, cSize * 0.72);
  grad.addColorStop(0, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, B.glow ? 'rgba(255,79,216,0.10)' : 'rgba(80,60,160,0.10)');
  ctx.fillStyle = grad;
  ctx.fillRect(c0, c0, cSize, cSize);

  // logo (diagonal)
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);
  const logoSize = 0.78 * S;
  ctx.font = `800 ${logoSize}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const word = BRAND.name.toUpperCase();
  const logoW = ctx.measureText(word).width;
  const scaleDown = Math.min(1, (cSize * 1.05) / (logoW + logoSize * 1.4));
  ctx.scale(scaleDown, scaleDown);
  // shadow plate
  ctx.fillStyle = B.glow ? 'rgba(255,79,216,0.18)' : 'rgba(43,38,86,0.10)';
  roundRect(ctx, -logoW / 2 - logoSize * 0.9, -logoSize * 0.95, logoW + logoSize * 1.8, logoSize * 1.9, logoSize * 0.5);
  ctx.fill();
  // die mark
  ctx.save();
  ctx.translate(-logoW / 2 - logoSize * 0.05, 0);
  ctx.rotate(-0.18);
  const dm = logoSize * 0.95;
  ctx.fillStyle = '#C6FF3D';
  roundRect(ctx, -dm / 2, -dm / 2, dm, dm, dm * 0.26);
  ctx.fill();
  ctx.fillStyle = '#16122E';
  for (const [px, py] of [
    [-0.25, -0.25],
    [0.25, -0.25],
    [0, 0],
    [-0.25, 0.25],
    [0.25, 0.25],
  ]) {
    ctx.beginPath();
    ctx.arc(px * dm, py * dm, dm * 0.085, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = B.text;
  ctx.fillText(word, logoSize * 0.55, logoSize * 0.06);
  ctx.font = `600 ${logoSize * 0.26}px ${FONT_UI}`;
  ctx.fillStyle = B.textDim;
  ctx.fillText(BRAND.tagline.toUpperCase(), logoSize * 0.55, logoSize * 0.78);
  ctx.restore();

  // deck slots
  const decks: { deck: 'jackpot' | 'twist'; x: number; z: number }[] = [
    { deck: 'jackpot', x: -2.35, z: -2.35 },
    { deck: 'twist', x: 2.35, z: 2.35 },
  ];
  for (const d of decks) {
    ctx.save();
    ctx.translate((d.x + HALF) * S, (d.z + HALF) * S);
    ctx.rotate(-Math.PI / 4);
    const w = 1.25 * S;
    const h = 1.75 * S;
    const info = DECK_INFO[d.deck];
    ctx.fillStyle = B.glow ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.55)';
    roundRect(ctx, -w / 2 - 0.08 * S, -h / 2 - 0.08 * S, w + 0.16 * S, h + 0.16 * S, 0.16 * S);
    ctx.fill();
    ctx.setLineDash([0.12 * S, 0.08 * S]);
    ctx.lineWidth = 0.035 * S;
    ctx.strokeStyle = info.color;
    roundRect(ctx, -w / 2, -h / 2, w, h, 0.12 * S);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = mix(info.color, B.text, 0.25);
    ctx.font = `800 ${0.2 * S}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(info.name.toUpperCase(), 0, h / 2 + 0.3 * S);
    ctx.restore();
  }

  // ------------------------------------------------------------ tiles
  const icons = await Promise.all(
    TILES.map((t) => (t.icon ? iconImage(t.icon, tileIconColor(t, theme), t.kind === 'start' ? 2.4 : 2) : Promise.resolve(null))),
  );
  TILES.forEach((t, i) => paintTile(ctx, t, theme, S, icons[i]));

  return { canvas, scale: S };
}

function tileIconColor(t: TileDef, theme: BoardTheme): string {
  switch (t.kind) {
    case 'jackpot':
      return theme.board.glow ? '#FFC531' : '#B9750D';
    case 'twist':
      return theme.board.glow ? '#C3A4FF' : '#7446E6';
    case 'start':
      return '#1C2A00';
    case 'gotojail':
      return '#FFFFFF';
    case 'chill':
      return theme.board.glow ? '#3DE0FF' : '#1C8FA8';
    case 'tax':
      return theme.board.glow ? '#FF8A8C' : '#C2363B';
    case 'utility':
      return theme.board.glow ? '#FFE27A' : '#C98A00';
    default:
      return theme.board.text;
  }
}

function paintTile(ctx: CanvasRenderingContext2D, t: TileDef, theme: BoardTheme, S: number, icon: HTMLImageElement | null) {
  const L = tileLayout(t.index);
  const B = theme.board;
  ctx.save();
  ctx.translate((L.x + HALF) * S, (L.z + HALF) * S);
  const isCornerTile = L.corner;
  const w = (isCornerTile ? CORNER : TILE_W) * S;
  const d = TILE_D * S;
  const x0 = -w / 2;
  const y0 = -d / 2;
  const u = S; // one world unit in px

  // Corner art is drawn diagonally (rotated 45°). Paint the square itself board-aligned and clip
  // everything after it to that square: otherwise the background becomes a diamond whose points
  // spill onto the neighbouring tiles while the tile's own corners stay unpainted.
  if (isCornerTile) {
    ctx.fillStyle = B.corner;
    ctx.fillRect(x0, y0, w, d);
    ctx.beginPath();
    ctx.rect(x0, y0, w, d);
    ctx.clip();
  }
  ctx.rotate(t.index === JAIL_INDEX ? 0 : L.artRotation);

  /** Fill the whole tile whatever the rotation (a rotated corner needs √2 × its size; the clip trims it). */
  const fillTile = () => (isCornerTile ? ctx.fillRect(-w * 0.75, -d * 0.75, w * 1.5, d * 1.5) : ctx.fillRect(x0, y0, w, d));

  // base face
  ctx.fillStyle = isCornerTile ? B.corner : B.tile;
  fillTile();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawIcon = (cx: number, cy: number, sz: number, rot = 0) => {
    if (!icon) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.drawImage(icon, -sz / 2, -sz / 2, sz, sz);
    ctx.restore();
  };

  const nameBlock = (text: string, cy: number, size: number, color = B.text, maxW = w * 0.86) => {
    ctx.font = `750 ${size}px ${FONT_UI}`;
    const lines = wrap(ctx, text.toUpperCase(), maxW, 2);
    const s = fitFont(ctx, lines, 750, FONT_UI, size, maxW);
    ctx.font = `750 ${s}px ${FONT_UI}`;
    ctx.fillStyle = color;
    const lh = s * 1.12;
    lines.forEach((l, k) => ctx.fillText(l, 0, cy + (k - (lines.length - 1) / 2) * lh));
  };

  const price = (text: string, cy: number) => {
    ctx.font = `700 ${0.17 * u}px ${FONT_DISPLAY}`;
    ctx.fillStyle = B.text;
    ctx.fillText(text, 0, cy);
  };

  switch (t.kind) {
    case 'property': {
      const color = DISTRICTS[t.district!].color;
      const bandH = BAND * u;
      const g = ctx.createLinearGradient(0, y0, 0, y0 + bandH);
      g.addColorStop(0, mix(color, '#ffffff', 0.12));
      g.addColorStop(1, color);
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, w, bandH);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(x0, y0 + bandH - 0.02 * u, w, 0.02 * u);
      nameBlock(t.name, y0 + bandH + 0.36 * u, 0.13 * u);
      // district chip
      ctx.fillStyle = mix(color, B.tile, B.glow ? 0.35 : 0.72);
      roundRect(ctx, -0.26 * u, d / 2 - 0.5 * u, 0.52 * u, 0.06 * u, 0.03 * u);
      ctx.fill();
      price(`$${t.price}`, d / 2 - 0.25 * u);
      if (B.glow) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 0.2 * u;
        ctx.fillStyle = color;
        ctx.fillRect(x0, y0 + bandH - 0.03 * u, w, 0.03 * u);
        ctx.shadowBlur = 0;
      }
      break;
    }
    case 'transit':
    case 'utility': {
      nameBlock(t.name, y0 + 0.3 * u, 0.125 * u);
      drawIcon(0, 0.02 * u, 0.5 * u);
      price(`$${t.price}`, d / 2 - 0.25 * u);
      break;
    }
    case 'tax': {
      nameBlock(t.name, y0 + 0.3 * u, 0.11 * u);
      drawIcon(0, 0.0, 0.46 * u);
      ctx.font = `700 ${0.105 * u}px ${FONT_UI}`;
      ctx.fillStyle = B.textDim;
      ctx.fillText('PAY', 0, d / 2 - 0.4 * u);
      price(`$${t.tax}`, d / 2 - 0.24 * u);
      break;
    }
    case 'jackpot':
    case 'twist': {
      const info = DECK_INFO[t.kind];
      const g = ctx.createLinearGradient(0, y0, 0, d / 2);
      g.addColorStop(0, mix(info.color, B.tile, B.glow ? 0.65 : 0.78));
      g.addColorStop(1, B.tile);
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, w, d);
      drawIcon(0, -0.12 * u, 0.56 * u);
      ctx.font = `800 ${0.13 * u}px ${FONT_DISPLAY}`;
      ctx.fillStyle = B.glow ? info.color : mix(info.color, B.text, 0.45);
      ctx.fillText(info.name.toUpperCase(), 0, d / 2 - 0.3 * u);
      break;
    }
    case 'start': {
      const g = ctx.createLinearGradient(x0, y0, x0 + w, y0 + d);
      g.addColorStop(0, '#E2FF8A');
      g.addColorStop(1, '#B4EE2A');
      ctx.fillStyle = g;
      fillTile();
      ctx.font = `800 ${0.3 * u}px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#16210A';
      ctx.fillText('START', 0, -0.05 * u);
      ctx.font = `700 ${0.085 * u}px ${FONT_UI}`;
      ctx.fillStyle = '#2F4410';
      ctx.fillText(`COLLECT $${SALARY} SALARY`, 0, -0.32 * u);
      ctx.fillText('AS YOU PASS', 0, -0.2 * u);
      // arrow in direction of play (world -x == local up-left)
      drawIcon(0, 0.38 * u, 0.52 * u, Math.PI / 4);
      break;
    }
    case 'jail': {
      // world-aligned art: cell occupies the inner corner (+x, -z)
      ctx.fillStyle = B.corner;
      ctx.fillRect(x0, y0, w, d);
      const cell = 0.98 * u;
      const cx = w / 2 - cell;
      const cy = -d / 2;
      ctx.fillStyle = B.glow ? '#2A1F55' : '#FFD9A8';
      ctx.fillRect(cx, cy, cell, cell);
      ctx.strokeStyle = B.glow ? '#FF4FD8' : '#3A2A1E';
      ctx.lineWidth = 0.035 * u;
      ctx.strokeRect(cx + 0.02 * u, cy + 0.02 * u, cell - 0.04 * u, cell - 0.04 * u);
      ctx.font = `800 ${0.16 * u}px ${FONT_DISPLAY}`;
      ctx.fillStyle = B.glow ? '#FFFFFF' : '#3A2A1E';
      ctx.fillText('JAIL', cx + cell / 2, cy + cell / 2);
      ctx.font = `750 ${0.09 * u}px ${FONT_UI}`;
      ctx.fillStyle = B.textDim;
      ctx.fillText('JUST', -0.1 * u, d / 2 - 0.36 * u);
      ctx.fillText('VISITING', -0.1 * u, d / 2 - 0.24 * u);
      ctx.save();
      ctx.translate(x0 + 0.2 * u, -0.25 * u);
      ctx.rotate(Math.PI / 2);
      ctx.fillText('JUST VISITING', 0, 0);
      ctx.restore();
      break;
    }
    case 'chill': {
      ctx.font = `800 ${0.2 * u}px ${FONT_DISPLAY}`;
      ctx.fillStyle = B.text;
      ctx.fillText('CHILL', 0, -0.42 * u);
      ctx.fillText('ZONE', 0, -0.2 * u);
      drawIcon(0, 0.2 * u, 0.55 * u);
      ctx.font = `700 ${0.085 * u}px ${FONT_UI}`;
      ctx.fillStyle = B.textDim;
      ctx.fillText('FREE PARKING', 0, 0.58 * u);
      break;
    }
    case 'gotojail': {
      const g = ctx.createLinearGradient(x0, y0, x0 + w, y0 + d);
      g.addColorStop(0, '#FF7A7E');
      g.addColorStop(1, '#E2394F');
      ctx.fillStyle = g;
      fillTile();
      ctx.font = `800 ${0.22 * u}px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('BUSTED!', 0, -0.35 * u);
      drawIcon(0, 0.08 * u, 0.5 * u);
      ctx.font = `700 ${0.085 * u}px ${FONT_UI}`;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText('GO DIRECTLY TO JAIL', 0, 0.48 * u);
      break;
    }
  }
  ctx.restore();
}

/** A small reusable "MORTGAGED" stamp texture (drawn once). */
export function paintMortgageStamp(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 410;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(20,16,40,0.55)';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(-Math.PI / 4);
  ctx.strokeStyle = '#FF5A5F';
  ctx.lineWidth = 8;
  roundRect(ctx, -150, -34, 300, 68, 14);
  ctx.stroke();
  ctx.fillStyle = '#FF5A5F';
  ctx.font = `800 34px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MORTGAGED', 0, 2);
  return c;
}
