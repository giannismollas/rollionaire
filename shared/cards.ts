export type DeckId = 'jackpot' | 'twist';

export type CardEffect =
  | { kind: 'advance'; to: number }
  | { kind: 'nearest'; what: 'transit' | 'utility' }
  | { kind: 'back'; steps: number }
  | { kind: 'jail' }
  | { kind: 'jailFree' }
  | { kind: 'collect'; amount: number }
  | { kind: 'pay'; amount: number }
  | { kind: 'payEach'; amount: number }
  | { kind: 'collectEach'; amount: number }
  | { kind: 'repairs'; house: number; hotel: number };

export interface CardDef {
  title: string;
  text: string;
  effect: CardEffect;
}

export const DECK_INFO: Record<DeckId, { name: string; color: string; accent: string }> = {
  jackpot: { name: 'Jackpot', color: '#FFC531', accent: '#FF8A3D' },
  twist: { name: 'Twist', color: '#9B6BFF', accent: '#FF6FD8' },
};

export const CARDS: Record<DeckId, CardDef[]> = {
  twist: [
    { title: 'Shortcut!', text: 'Advance to START and collect $200.', effect: { kind: 'advance', to: 0 } },
    { title: 'Treat yourself', text: 'Advance to Billionaire Bay.', effect: { kind: 'advance', to: 39 } },
    { title: 'Fireworks tonight', text: 'Advance to Firework Row. Collect $200 if you pass START.', effect: { kind: 'advance', to: 24 } },
    { title: 'Spring is here', text: 'Advance to Petal Parade. Collect $200 if you pass START.', effect: { kind: 'advance', to: 11 } },
    { title: 'Commute', text: 'Take a trip to Metro Station. Collect $200 if you pass START.', effect: { kind: 'advance', to: 5 } },
    { title: 'Rush hour', text: 'Advance to the nearest transit. If it is owned, pay the owner twice the rent.', effect: { kind: 'nearest', what: 'transit' } },
    { title: 'Rush hour', text: 'Advance to the nearest transit. If it is owned, pay the owner twice the rent.', effect: { kind: 'nearest', what: 'transit' } },
    { title: 'Low battery', text: 'Advance to the nearest utility. If it is owned, pay the owner 10× your dice roll.', effect: { kind: 'nearest', what: 'utility' } },
    { title: 'Forgot your keys', text: 'Go back 3 spaces.', effect: { kind: 'back', steps: 3 } },
    { title: 'Caught jaywalking', text: 'Go directly to Jail. Do not pass START.', effect: { kind: 'jail' } },
    { title: 'Jail Pass', text: 'Get out of Jail for free. Keep this card until you need it.', effect: { kind: 'jailFree' } },
    { title: 'Renovation season', text: 'Pay $25 for each house and $100 for each hotel you own.', effect: { kind: 'repairs', house: 25, hotel: 100 } },
    { title: 'Scooter fine', text: 'Parked your scooter on the sidewalk. Pay $15.', effect: { kind: 'pay', amount: 15 } },
    { title: 'Block party', text: 'You threw a party for the whole block. Pay each player $50.', effect: { kind: 'payEach', amount: 50 } },
    { title: 'Funded!', text: 'Your startup closed its seed round. Collect $150.', effect: { kind: 'collect', amount: 150 } },
    { title: 'Cashback', text: 'Your card paid out a cashback bonus. Collect $50.', effect: { kind: 'collect', amount: 50 } },
  ],
  jackpot: [
    { title: 'Lucky streak', text: 'Advance to START and collect $200.', effect: { kind: 'advance', to: 0 } },
    { title: 'Gone viral', text: 'Your video blew up overnight. Collect $200.', effect: { kind: 'collect', amount: 200 } },
    { title: 'Dentist visit', text: 'Pay $50.', effect: { kind: 'pay', amount: 50 } },
    { title: 'Sneaker flip', text: 'You sold your vintage sneakers. Collect $50.', effect: { kind: 'collect', amount: 50 } },
    { title: 'Jail Pass', text: 'Get out of Jail for free. Keep this card until you need it.', effect: { kind: 'jailFree' } },
    { title: 'Audit gone wrong', text: 'Go directly to Jail. Do not pass START.', effect: { kind: 'jail' } },
    { title: 'Savings matured', text: 'Your savings account matured. Collect $100.', effect: { kind: 'collect', amount: 100 } },
    { title: 'Tax refund', text: 'Collect $20.', effect: { kind: 'collect', amount: 20 } },
    { title: 'Happy birthday!', text: 'It is your birthday. Collect $10 from every player.', effect: { kind: 'collectEach', amount: 10 } },
    { title: 'Hackathon winner', text: 'Your team took first place. Collect $100.', effect: { kind: 'collect', amount: 100 } },
    { title: 'Cracked screen', text: 'Your phone met the pavement. Pay $100.', effect: { kind: 'pay', amount: 100 } },
    { title: 'Online course', text: 'Pay $50 in course fees.', effect: { kind: 'pay', amount: 50 } },
    { title: 'Freelance gig', text: 'A client finally paid. Collect $25.', effect: { kind: 'collect', amount: 25 } },
    { title: 'Street repairs', text: 'Pay $40 for each house and $115 for each hotel you own.', effect: { kind: 'repairs', house: 40, hotel: 115 } },
    { title: 'Runner-up', text: 'Second place in a gaming tournament. Collect $10.', effect: { kind: 'collect', amount: 10 } },
    { title: 'Jacket money', text: 'Found $100 in an old jacket. Collect $100.', effect: { kind: 'collect', amount: 100 } },
  ],
};

export function jailFreeCardIndex(deck: DeckId): number {
  return CARDS[deck].findIndex((c) => c.effect.kind === 'jailFree');
}
