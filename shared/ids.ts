/**
 * Player IDs: a short public handle every account gets (guests too), shown as `#K7Q2XM`.
 * Players share it so others can invite them to a table or add them as a friend.
 * Six characters from an alphabet without look-alikes (no 0/O, 1/I/L): ~887 million combinations.
 * Table codes are five characters, so the two never look the same.
 */
export const PUBLIC_ID_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const PUBLIC_ID_LENGTH = 6;
const VALID = new RegExp(`^[${PUBLIC_ID_CHARS}]{${PUBLIC_ID_LENGTH}}$`);

/** "#k7q-2xm " → "K7Q2XM"; anything that cannot be a player ID → null. */
export function normalizePublicId(input: string): string | null {
  const id = String(input ?? '')
    .trim()
    .replace(/^#/, '')
    .replace(/[\s-]/g, '')
    .toUpperCase();
  return VALID.test(id) ? id : null;
}

export const formatPublicId = (id: string): string => `#${id}`;
