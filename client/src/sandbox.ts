/**
 * Dev-only visual sandbox: http://localhost:5173/?sandbox[&theme=board_neon]
 * Renders a believable mid-game board (owners, houses, hotels, mortgages, jail) without a server.
 */
import { GameEngine } from '@shared/engine/engine';
import { DEFAULT_SETTINGS } from '@shared/types';
import { PLAYER_COLORS } from '@shared/brand';
import type { Stage } from './three/Stage';

export async function runSandbox(stage: Stage): Promise<void> {
  const params = new URLSearchParams(location.search);
  await stage.whenReady();
  await stage.setTheme(params.get('theme') ?? 'board_daydream');
  const tokens = ['token_rocket', 'token_crown', 'token_ghost', 'token_ufo'];
  const engine = new GameEngine(
    'sandbox',
    tokens.map((token, i) => ({ id: `p${i}`, name: `P${i}`, color: PLAYER_COLORS[i].hex, token, dice: 'dice_neon', level: 1, isBot: true })),
    DEFAULT_SETTINGS,
    { keepOrder: true },
  );
  const s = engine.state;
  const own = (tiles: number[], p: number, houses = 0) =>
    tiles.forEach((t) => {
      s.tiles[t].owner = `p${p}`;
      s.tiles[t].houses = houses;
    });
  own([1, 3], 0, 2);
  own([6, 8, 9], 1, 5);
  own([11, 13, 14], 2, 3);
  own([16, 18], 3);
  own([21, 23, 24], 0, 4);
  own([5, 15, 25], 1);
  own([12], 2);
  own([31, 32, 34], 3, 1);
  own([37, 39], 2, 5);
  s.tiles[18].mortgaged = true;
  s.players[0].position = 24;
  s.players[1].position = 7;
  s.players[2].position = 10;
  s.players[2].inJail = true;
  s.players[3].position = 0;
  s.lastRoll = [4, 3];
  stage.setMode('game');
  stage.syncState(s);
  (window as unknown as { __stage: Stage }).__stage = stage;
}
