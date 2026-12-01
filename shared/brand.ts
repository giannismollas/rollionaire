/** Central brand config — rename the game here. */
export const BRAND = {
  name: 'Rollionaire',
  tagline: 'Roll. Build. Rule the board.',
  shortPitch: 'The property-trading party game for you and three friends.',
  gems: 'Gems',
} as const;

/** Seat colors players can pick in a room. */
export const PLAYER_COLORS = [
  { id: 'coral', name: 'Coral', hex: '#FF5A5F' },
  { id: 'sky', name: 'Sky', hex: '#3BA7FF' },
  { id: 'sun', name: 'Sun', hex: '#FFC531' },
  { id: 'mint', name: 'Mint', hex: '#2ED47A' },
  { id: 'violet', name: 'Violet', hex: '#9B6BFF' },
  { id: 'pink', name: 'Bubblegum', hex: '#FF6FD8' },
  { id: 'orange', name: 'Tangerine', hex: '#FF8A3D' },
  { id: 'teal', name: 'Teal', hex: '#22D3C5' },
] as const;

export type PlayerColorId = (typeof PLAYER_COLORS)[number]['id'];

export function colorHex(id: string): string {
  return PLAYER_COLORS.find((c) => c.id === id)?.hex ?? '#FFFFFF';
}

export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
