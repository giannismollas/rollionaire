import type { CSSProperties, ReactNode } from 'react';
import type { CelebrationDef, FrameDef, ParticleShape, TitleDef, TrailDef } from '@shared/skins';
import type { CatalogItem, GemPack } from '@shared/cosmetics';
import { frameDef, gradientCss, themeDef, titleDef } from '../lib/catalog';
import { DiceImg, GemIcon, TokenImg, useSvgId } from './components';

const SHAPE_PATH: Record<ParticleShape, string> = {
  spark: 'M0,-10 L2.6,-2.6 L10,0 L2.6,2.6 L0,10 L-2.6,2.6 L-10,0 L-2.6,-2.6 Z',
  star: 'M0,-10 L2.9,-4 L9.5,-3.1 L4.7,1.5 L5.9,8.1 L0,5 L-5.9,8.1 L-4.7,1.5 L-9.5,-3.1 L-2.9,-4 Z',
  heart: 'M0,8 C-12,0 -9,-9 -3.5,-8 C-1.5,-7.6 0,-5.5 0,-4 C0,-5.5 1.5,-7.6 3.5,-8 C9,-9 12,0 0,8 Z',
  leaf: 'M0,-10 Q8,0 0,10 Q-8,0 0,-10 Z',
  coin: 'M0,-8 A8,8 0 1,1 0,8 A8,8 0 1,1 0,-8 Z',
  bubble: 'M0,-8 A8,8 0 1,1 0,8 A8,8 0 1,1 0,-8 Z',
  confetti: 'M-4,-7 L4,-7 L4,7 L-4,7 Z',
  bill: 'M-10,-5 L10,-5 L10,5 L-10,5 Z',
};

function Particle({ shape, color, x, y, s, r, glow, delay }: { shape: ParticleShape; color: string; x: number; y: number; s: number; r: number; glow?: string; delay: number }) {
  const style = { '--d': `${delay}s` } as CSSProperties;
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} className="pp" style={style}>
      <path
        d={SHAPE_PATH[shape]}
        fill={shape === 'bubble' ? 'none' : color}
        stroke={shape === 'bubble' ? color : shape === 'coin' ? 'rgba(0,0,0,.25)' : 'none'}
        strokeWidth={shape === 'bubble' ? 2 : 1.2}
        filter={glow ? `url(#${glow})` : undefined}
      />
      {shape === 'coin' && <circle r={4.5} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={1.2} />}
      {shape === 'bill' && (
        <text textAnchor="middle" dominantBaseline="central" fontSize={7} fontWeight={800} fill="rgba(255,255,255,.8)">
          $
        </text>
      )}
    </g>
  );
}

/** Animated SVG preview: a trail streaming behind a token, or a celebration burst. */
export function ParticlePreview({ def, mode, size = 120 }: { def: TrailDef | CelebrationDef; mode: 'trail' | 'burst'; size?: number }) {
  const fid = useSvgId('ppg');
  const glow = def.glow ? fid : undefined;
  const parts: ReactNode[] = [];
  if (mode === 'trail') {
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      parts.push(
        <Particle key={i} shape={def.shape} color={def.colors[i % def.colors.length]} x={18 + t * 64} y={70 - Math.sin(t * Math.PI) * 26 + (i % 2) * 6} s={0.55 + t * 0.6} r={i * 37} glow={glow} delay={i * 0.12} />,
      );
    }
  } else {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const d = 22 + (i % 3) * 10;
      parts.push(<Particle key={i} shape={def.shape} color={def.colors[i % def.colors.length]} x={60 + Math.cos(a) * d} y={58 + Math.sin(a) * d * 0.8} s={0.8 + (i % 2) * 0.3} r={i * 41} glow={glow} delay={(i % 5) * 0.1} />);
    }
  }
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" className={`particle-preview pp-${mode}`} aria-hidden="true">
      <defs>
        <filter id={fid} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {mode === 'trail' && <circle cx={96} cy={66} r={11} fill="rgba(255,255,255,.85)" />}
      {mode === 'burst' && <circle cx={60} cy={58} r={9} fill="rgba(255,255,255,.18)" />}
      {parts}
    </svg>
  );
}

export function TitleBadge({ def, small = false }: { def: TitleDef | null; small?: boolean }) {
  if (!def) return null;
  const style: CSSProperties = def.color2
    ? { backgroundImage: `linear-gradient(90deg, ${def.color}, ${def.color2})`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }
    : { color: def.color };
  return (
    <span className={`title-badge ${small ? 'title-badge-sm' : ''}`} style={{ ['--tc' as string]: def.color }}>
      <span style={style}>{def.text}</span>
    </span>
  );
}

export function titleOf(id: string | null | undefined): TitleDef | null {
  return titleDef(id);
}

/** Gradient border used by player cards, seats and avatars. */
export function frameStyle(id: string | null | undefined): CSSProperties | undefined {
  const f = frameDef(id);
  if (!f) return undefined;
  return frameCss(f);
}

export function frameCss(f: FrameDef): CSSProperties {
  return {
    ['--frame' as string]: gradientCss(f.colors),
    ['--frame-glow' as string]: f.glow ? f.colors[0] : 'transparent',
  };
}

export function FramePreview({ def, size = 104, children }: { def: FrameDef; size?: number; children?: ReactNode }) {
  return (
    <span className={`frame-preview ${def.glow ? 'glow' : ''}`} style={{ width: size, height: size, ...frameCss(def) }}>
      <span className="frame-inner">{children}</span>
    </span>
  );
}

export function GemPackArt({ pack, size = 110 }: { pack: GemPack; size?: number }) {
  const total = pack.gems + pack.bonus;
  const count = total >= 10000 ? 7 : total >= 5000 ? 6 : total >= 2000 ? 5 : total >= 1000 ? 4 : 3;
  const spots = [
    [0, 0, 1.25],
    [-0.9, 0.35, 0.95],
    [0.9, 0.35, 0.95],
    [-0.45, -0.55, 0.85],
    [0.5, -0.6, 0.8],
    [-1.25, -0.35, 0.7],
    [1.3, -0.3, 0.7],
  ].slice(0, count);
  return (
    <span className="gem-pack-art" style={{ width: size, height: size }}>
      {spots
        .sort((a, b) => a[1] - b[1])
        .map(([x, y, s], i) => (
          <span key={i} style={{ transform: `translate(${x * size * 0.22}px, ${y * size * 0.2}px) scale(${s})` }}>
            <GemIcon size={size * 0.42} />
          </span>
        ))}
    </span>
  );
}

/** Shop/locker artwork for any catalog item. */
export function ItemArt({ item, size = 104, color }: { item: CatalogItem; size?: number; color: string }) {
  switch (item.category) {
    case 'token':
      return <TokenImg token={item.id} color={color} size={size} />;
    case 'dice':
      return <DiceImg skin={item.id} size={size} />;
    case 'emote':
      return item.imageUrl ? (
        <img src={item.imageUrl} alt="" className="emote-preview-img" style={{ width: size * 0.6, height: size * 0.6 }} />
      ) : (
        <span className="emote-preview" style={{ fontSize: size * 0.55 }}>
          {item.glyph}
        </span>
      );
    case 'trail':
      return <ParticlePreview def={item.data as TrailDef} mode="trail" size={size} />;
    case 'celebration':
      return <ParticlePreview def={item.data as CelebrationDef} mode="burst" size={size} />;
    case 'title':
      return (
        <span className="title-preview" style={{ minHeight: size * 0.6 }}>
          <TitleBadge def={item.data as TitleDef} />
        </span>
      );
    case 'frame':
      return <FramePreview def={item.data as FrameDef} size={size * 0.78} />;
    case 'board': {
      const t = themeDef(item.id);
      return (
        <span className="theme-preview" style={{ width: size * 1.3, height: size, background: `linear-gradient(180deg, ${t.skyTop}, ${t.skyMid} 55%, ${t.skyBottom})` }}>
          <span className="theme-island" style={{ background: t.grass, boxShadow: `0 10px 0 ${t.rockTop}, 0 18px 0 ${t.rockBottom}` }}>
            <span className="theme-board" style={{ background: t.board.slab }}>
              <span style={{ background: t.board.tile, borderColor: t.board.rim }} />
            </span>
          </span>
        </span>
      );
    }
  }
}
