/**
 * Data definitions for cosmetic skins. Plain JSON-able objects so they can live in the
 * database (admins can create/edit them) and be rendered by the client.
 */

// ---------------------------------------------------------------- board themes

export interface BoardTheme {
  id: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  fog: string;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  sun: string;
  sunIntensity: number;
  env: number;
  exposure: number;
  bloom: number;
  board: {
    slab: string;
    rim: string;
    tile: string;
    corner: string;
    center: string;
    centerPattern: string;
    text: string;
    textDim: string;
    glow: boolean;
  };
  grass: string;
  grassEdge: string;
  rockTop: string;
  rockBottom: string;
  foliage: string[];
  trunk: string;
  rock: string;
  cloud: string;
  cloudOpacity: number;
  stars: boolean;
  lamps: number;
}

const daydream: BoardTheme = {
  id: 'board_daydream',
  skyTop: '#8EA2FF',
  skyMid: '#C9B6FF',
  skyBottom: '#FFD6E4',
  fog: '#D9C9FF',
  hemiSky: '#E9E4FF',
  hemiGround: '#8C7AA8',
  hemi: 1.0,
  sun: '#FFF2DD',
  sunIntensity: 2.1,
  env: 0.75,
  exposure: 1.0,
  bloom: 0.35,
  board: {
    slab: '#2B2656',
    rim: '#C6FF3D',
    tile: '#FFFBF4',
    corner: '#FFF4E3',
    center: '#EFE9FF',
    centerPattern: '#E2D8FF',
    text: '#1D1A3A',
    textDim: '#6D688F',
    glow: false,
  },
  grass: '#93D282',
  grassEdge: '#6CB46A',
  rockTop: '#C79069',
  rockBottom: '#5E4161',
  foliage: ['#4FBF73', '#6CCF7E', '#3FAE66', '#8EDB7A'],
  trunk: '#8A5A3B',
  rock: '#A3A0C2',
  cloud: '#FFFFFF',
  cloudOpacity: 0.95,
  stars: false,
  lamps: 0.6,
};

const theme = (id: string, patch: Partial<Omit<BoardTheme, 'board'>> & { board?: Partial<BoardTheme['board']> }): BoardTheme => ({
  ...daydream,
  ...patch,
  id,
  board: { ...daydream.board, ...(patch.board ?? {}) },
});

export const BUILTIN_THEMES: Record<string, BoardTheme> = {
  board_daydream: daydream,
  board_sunset: theme('board_sunset', {
    skyTop: '#5B3B9E',
    skyMid: '#E26D8C',
    skyBottom: '#FFB36B',
    fog: '#F1A08A',
    hemiSky: '#FFD3B5',
    hemiGround: '#6B3E5A',
    hemi: 1.0,
    sun: '#FFC58A',
    sunIntensity: 2.8,
    env: 0.7,
    exposure: 1.02,
    bloom: 0.5,
    board: { slab: '#3A1F45', rim: '#FFC531', tile: '#FFF6EA', corner: '#FFEBD6', center: '#FFE6D2', centerPattern: '#FFD8BE', text: '#2E1630', textDim: '#8A6070' },
    grass: '#B6C95E',
    grassEdge: '#8FA548',
    rockTop: '#D27E58',
    rockBottom: '#4E2A4A',
    foliage: ['#E59A45', '#D9743A', '#C2B14B', '#EFB25A'],
    trunk: '#6E4030',
    rock: '#B08C9A',
    cloud: '#FFD9C4',
    cloudOpacity: 0.9,
    lamps: 1.0,
  }),
  board_sakura: theme('board_sakura', {
    skyTop: '#FFB2D3',
    skyMid: '#FFD3E6',
    skyBottom: '#FFF3F8',
    fog: '#FFDDEB',
    hemiSky: '#FFF0F7',
    hemiGround: '#B07A98',
    hemi: 1.2,
    sun: '#FFF5F0',
    sunIntensity: 2.3,
    env: 0.8,
    bloom: 0.3,
    board: { slab: '#5A2B4C', rim: '#FF6FB5', tile: '#FFFAFC', corner: '#FFF0F6', center: '#FFE8F1', centerPattern: '#FFD7E7', text: '#3A1730', textDim: '#9B6A86' },
    grass: '#A9DD8C',
    grassEdge: '#85C46F',
    rockTop: '#D9A08F',
    rockBottom: '#6A3C5C',
    foliage: ['#FFB3D1', '#FF93BE', '#FFC9DE', '#F78AB4'],
    trunk: '#6B4038',
    rock: '#C8A8BC',
    lamps: 0.5,
  }),
  board_arctic: theme('board_arctic', {
    skyTop: '#6FB8F2',
    skyMid: '#A8DCFF',
    skyBottom: '#EAF7FF',
    fog: '#CFE9FB',
    hemiSky: '#EEF8FF',
    hemiGround: '#7895B0',
    hemi: 1.2,
    sun: '#F4FBFF',
    sunIntensity: 2.3,
    env: 0.9,
    exposure: 0.98,
    bloom: 0.3,
    board: { slab: '#1F3A57', rim: '#3DE0FF', tile: '#FBFDFF', corner: '#EEF6FF', center: '#E4F2FF', centerPattern: '#D3E8FB', text: '#14273B', textDim: '#5E7A93' },
    grass: '#F3F8FD',
    grassEdge: '#D5E5F3',
    rockTop: '#A9C0D6',
    rockBottom: '#3E5674',
    foliage: ['#E6F2FB', '#CFE4F3', '#F7FBFF', '#BBD7EA'],
    trunk: '#5C4A44',
    rock: '#B7CADB',
    lamps: 0.7,
  }),
  board_neon: theme('board_neon', {
    skyTop: '#05031A',
    skyMid: '#1A0B3D',
    skyBottom: '#3A1365',
    fog: '#170A36',
    hemiSky: '#6B5BFF',
    hemiGround: '#14092E',
    hemi: 0.55,
    sun: '#B9A6FF',
    sunIntensity: 1.3,
    env: 0.45,
    exposure: 1.05,
    bloom: 1.25,
    board: { slab: '#0B0919', rim: '#FF4FD8', tile: '#1A1633', corner: '#211B40', center: '#110E26', centerPattern: '#1B1638', text: '#F4F0FF', textDim: '#A69EDC', glow: true },
    grass: '#1B1342',
    grassEdge: '#2A1D5E',
    rockTop: '#2C1F57',
    rockBottom: '#07041A',
    foliage: ['#FF4FD8', '#3DE0FF', '#9B6BFF', '#C6FF3D'],
    trunk: '#2A2050',
    rock: '#3B2F6E',
    cloud: '#6B5BCF',
    cloudOpacity: 0.35,
    stars: true,
    lamps: 2.2,
  }),
  board_forest: theme('board_forest', {
    skyTop: '#7FB6A8',
    skyMid: '#B9D9C4',
    skyBottom: '#F1F4D8',
    fog: '#CFE3CF',
    hemiSky: '#E8F5E4',
    hemiGround: '#5F7A55',
    sunIntensity: 2.2,
    board: { slab: '#24402F', rim: '#C6FF3D', tile: '#FBFAF1', corner: '#F1F0DD', center: '#EAF2DF', centerPattern: '#DCE9CC', text: '#1E2C20', textDim: '#66785F' },
    grass: '#6FB565',
    grassEdge: '#4E9150',
    rockTop: '#9C7B5C',
    rockBottom: '#3E3427',
    foliage: ['#2F8F4E', '#3FA35C', '#256F3E', '#58B86B'],
    trunk: '#6A4A33',
    rock: '#8E9389',
  }),
  board_tropical: theme('board_tropical', {
    skyTop: '#2FB7E8',
    skyMid: '#7EE0F2',
    skyBottom: '#E4FBFF',
    fog: '#BDEFF7',
    hemiSky: '#E9FCFF',
    hemiGround: '#3E8C9A',
    hemi: 1.15,
    sun: '#FFF7E2',
    sunIntensity: 2.5,
    env: 0.85,
    board: { slab: '#0E5A6E', rim: '#FFC531', tile: '#FFFCF3', corner: '#FFF5DF', center: '#E3F8F6', centerPattern: '#CDEFEA', text: '#103A44', textDim: '#4F7F87' },
    grass: '#F2DCA6',
    grassEdge: '#DDBD7E',
    rockTop: '#D9B77F',
    rockBottom: '#3A6E76',
    foliage: ['#2EC27E', '#1FA86A', '#57D68D', '#14935C'],
    trunk: '#8A6A44',
    rock: '#D6C6A5',
    lamps: 0.6,
  }),
  board_autumn: theme('board_autumn', {
    skyTop: '#8C7BD1',
    skyMid: '#E8A97A',
    skyBottom: '#FBE1B6',
    fog: '#EFC9A2',
    hemiSky: '#FFE6CC',
    hemiGround: '#7A4E3A',
    sun: '#FFD9A8',
    sunIntensity: 2.4,
    bloom: 0.4,
    board: { slab: '#4A2A1F', rim: '#FF9A3C', tile: '#FFF8EE', corner: '#FFEEDC', center: '#FBEBDA', centerPattern: '#F4DCC2', text: '#3A2116', textDim: '#8B6A57' },
    grass: '#C8A55A',
    grassEdge: '#A6833F',
    rockTop: '#B26E4A',
    rockBottom: '#4A2C2C',
    foliage: ['#E2582C', '#FF9F43', '#F7C548', '#C4402B'],
    trunk: '#5E3A28',
    rock: '#A08A7F',
    lamps: 0.9,
  }),
  board_desert: theme('board_desert', {
    skyTop: '#F0A86B',
    skyMid: '#F8CF98',
    skyBottom: '#FFF0D6',
    fog: '#F6D9B0',
    hemiSky: '#FFF1DB',
    hemiGround: '#A8744A',
    sun: '#FFE9C7',
    sunIntensity: 2.7,
    exposure: 1.0,
    board: { slab: '#5B3424', rim: '#FFC531', tile: '#FFF9F0', corner: '#FFEFDB', center: '#FBEAD3', centerPattern: '#F4DCBC', text: '#3B2418', textDim: '#8F6F58' },
    grass: '#EBC38B',
    grassEdge: '#D4A56A',
    rockTop: '#D08A5C',
    rockBottom: '#6E3B2C',
    foliage: ['#4E9B5A', '#6BAF5F', '#3F8550', '#8BBE6A'],
    trunk: '#7A5536',
    rock: '#C99A74',
    lamps: 0.8,
  }),
  board_candy: theme('board_candy', {
    skyTop: '#B9A6FF',
    skyMid: '#FFC2E2',
    skyBottom: '#C8FFF0',
    fog: '#F2D6F2',
    hemiSky: '#FFF0FB',
    hemiGround: '#A982B8',
    hemi: 1.2,
    sunIntensity: 2.2,
    bloom: 0.45,
    board: { slab: '#FF6FB5', rim: '#FFFFFF', tile: '#FFFDF9', corner: '#FFF1F8', center: '#FFF0FA', centerPattern: '#FFDDF1', text: '#4A1E46', textDim: '#9C6A98' },
    grass: '#B5F2D5',
    grassEdge: '#8EDDBB',
    rockTop: '#FFB7D5',
    rockBottom: '#B48CFF',
    foliage: ['#FF8FC8', '#9BE7FF', '#FFE27A', '#C6A8FF'],
    trunk: '#F4F0FF',
    rock: '#FFD1E8',
    lamps: 0.7,
  }),
  board_vapor: theme('board_vapor', {
    skyTop: '#2B0F54',
    skyMid: '#AB1F8D',
    skyBottom: '#FF7AC6',
    fog: '#5A1E78',
    hemiSky: '#FF8AD8',
    hemiGround: '#24104A',
    hemi: 0.7,
    sun: '#FFB3E6',
    sunIntensity: 1.6,
    env: 0.55,
    exposure: 1.05,
    bloom: 1.1,
    board: { slab: '#14092E', rim: '#3DE0FF', tile: '#1E1240', corner: '#2A1856', center: '#170C33', centerPattern: '#24144A', text: '#FDF2FF', textDim: '#C9A6F0', glow: true },
    grass: '#2E1660',
    grassEdge: '#4A2290',
    rockTop: '#3B1E78',
    rockBottom: '#0C0522',
    foliage: ['#3DE0FF', '#FF4FD8', '#FFE27A', '#9B6BFF'],
    trunk: '#3A1E6E',
    rock: '#5A3A9E',
    cloud: '#FF8AD8',
    cloudOpacity: 0.4,
    stars: true,
    lamps: 2.0,
  }),
  board_midnight: theme('board_midnight', {
    skyTop: '#050505',
    skyMid: '#14110B',
    skyBottom: '#2A2214',
    fog: '#120F09',
    hemiSky: '#FFD98A',
    hemiGround: '#0A0805',
    hemi: 0.5,
    sun: '#FFE3A8',
    sunIntensity: 1.5,
    env: 0.5,
    exposure: 1.05,
    bloom: 1.0,
    board: { slab: '#0A0907', rim: '#FFC531', tile: '#17140E', corner: '#1F1A11', center: '#100E09', centerPattern: '#1C1810', text: '#FFE7B0', textDim: '#BFA66E', glow: true },
    grass: '#16130C',
    grassEdge: '#2A2314',
    rockTop: '#2E2618',
    rockBottom: '#050403',
    foliage: ['#FFC531', '#FFE27A', '#E0A400', '#FFF1C2'],
    trunk: '#3A2F1C',
    rock: '#4A3E28',
    cloud: '#6B5A30',
    cloudOpacity: 0.3,
    stars: true,
    lamps: 2.2,
  }),
};

export const DEFAULT_THEME = daydream;

// ---------------------------------------------------------------- dice

export interface DiceMaterialDef {
  color: string;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  transmission?: number;
  thickness?: number;
  ior?: number;
  iridescence?: number;
  emissive?: string;
  emissiveIntensity?: number;
  attenuationColor?: string;
  attenuationDistance?: number;
}

export interface DiceSkinDef {
  body: DiceMaterialDef;
  pips: DiceMaterialDef;
}

export const BUILTIN_DICE: Record<string, DiceSkinDef> = {
  dice_classic: { body: { color: '#F7F5F0', roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.2 }, pips: { color: '#17151F', roughness: 0.5 } },
  dice_candy: { body: { color: '#FF7EC2', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }, pips: { color: '#FFFFFF', roughness: 0.4 } },
  dice_midnight: { body: { color: '#1B1A2E', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 }, pips: { color: '#C6FF3D', emissive: '#C6FF3D', emissiveIntensity: 0.7, roughness: 0.4 } },
  dice_pearl: { body: { color: '#F6F1FF', roughness: 0.18, clearcoat: 1, iridescence: 1 }, pips: { color: '#6B5BFF', roughness: 0.4 } },
  dice_neon: { body: { color: '#15121F', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.2 }, pips: { color: '#3DE0FF', emissive: '#3DE0FF', emissiveIntensity: 3, roughness: 0.4 } },
  dice_glass: {
    body: { color: '#DDF7FF', roughness: 0.04, transmission: 1, thickness: 0.6, ior: 1.5, clearcoat: 1, attenuationColor: '#7FE3FF', attenuationDistance: 1.2 },
    pips: { color: '#FFFFFF', emissive: '#FFFFFF', emissiveIntensity: 0.3, roughness: 0.3 },
  },
  dice_gold: { body: { color: '#FFC85A', metalness: 1, roughness: 0.22, clearcoat: 0.6 }, pips: { color: '#3A2300', roughness: 0.5 } },
  dice_mint: { body: { color: '#A8F0D1', roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.15 }, pips: { color: '#1E5B47', roughness: 0.45 } },
  dice_ocean: { body: { color: '#0E5A78', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }, pips: { color: '#CFF7FF', roughness: 0.4 } },
  dice_jade: { body: { color: '#2FB37A', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }, pips: { color: '#F4EBD0', roughness: 0.35 } },
  dice_lava: { body: { color: '#2A0E0A', roughness: 0.5, clearcoat: 0.4 }, pips: { color: '#FF6A1F', emissive: '#FF6A1F', emissiveIntensity: 2.6, roughness: 0.4 } },
  dice_galaxy: { body: { color: '#1B0B3A', roughness: 0.2, clearcoat: 1, iridescence: 0.6 }, pips: { color: '#B57BFF', emissive: '#B57BFF', emissiveIntensity: 2.2, roughness: 0.4 } },
  dice_obsidian: { body: { color: '#0B0B0F', roughness: 0.08, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }, pips: { color: '#FFC85A', metalness: 1, roughness: 0.25 } },
  dice_holo: { body: { color: '#EDE7FF', roughness: 0.12, metalness: 0.3, clearcoat: 1, iridescence: 1 }, pips: { color: '#3DE0FF', emissive: '#3DE0FF', emissiveIntensity: 1.4, roughness: 0.3 } },
  dice_ruby: {
    body: { color: '#FF5C7A', roughness: 0.05, transmission: 1, thickness: 0.7, ior: 1.6, clearcoat: 1, attenuationColor: '#C2002F', attenuationDistance: 0.7 },
    pips: { color: '#FFD36B', metalness: 1, roughness: 0.25 },
  },
  dice_emerald: {
    body: { color: '#7DF0B4', roughness: 0.05, transmission: 1, thickness: 0.7, ior: 1.58, clearcoat: 1, attenuationColor: '#008F4C', attenuationDistance: 0.7 },
    pips: { color: '#FFFFFF', emissive: '#FFFFFF', emissiveIntensity: 0.2, roughness: 0.3 },
  },
  dice_chrome: { body: { color: '#E8ECF2', metalness: 1, roughness: 0.05, clearcoat: 1 }, pips: { color: '#111318', roughness: 0.4 } },
};

export const DEFAULT_DICE = BUILTIN_DICE.dice_classic;

// ---------------------------------------------------------------- effects & profile cosmetics

export type ParticleShape = 'spark' | 'heart' | 'coin' | 'bubble' | 'star' | 'leaf' | 'confetti' | 'bill';

export interface TrailDef {
  shape: ParticleShape;
  colors: string[];
  glow?: boolean;
}

export interface CelebrationDef {
  shape: ParticleShape;
  colors: string[];
  glow?: boolean;
}

export interface TitleDef {
  text: string;
  color: string;
  color2?: string;
}

export interface FrameDef {
  colors: string[];
  glow?: boolean;
}

export const DEFAULT_CELEBRATION: CelebrationDef = {
  shape: 'confetti',
  colors: ['#C6FF3D', '#FF4FB8', '#3DE0FF', '#FFC531', '#8B5CFF', '#FF5A5F', '#2EE59D'],
};
