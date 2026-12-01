import type { Announcement, Equipped, MatchSummary, Presence, ReportReason, Role } from './protocol';

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ServerSettings {
  economy: {
    startingGems: number;
    dailyReward: number;
    placeGems: number[];
    placeXp: number[];
    botGameFactor: number;
    featuredDiscount: number;
    minTurnsForRewards: number;
  };
  features: {
    registrationOpen: boolean;
    guestPlay: boolean;
    chatEnabled: boolean;
    maintenance: boolean;
    maintenanceMessage: string;
  };
  announcement: Announcement;
  shop: {
    featuredOverride: string[];
    featuredCount: number;
  };
}

export interface AdminKpis {
  players: number;
  registered: number;
  guests: number;
  newToday: number;
  new7d: number;
  dau: number;
  mau: number;
  onlineNow: number;
  liveRooms: number;
  liveGames: number;
  gamesToday: number;
  games7d: number;
  revenueTodayCents: number;
  revenue30dCents: number;
  revenueAllCents: number;
  payingUsers: number;
  arppuCents: number;
  openReports: number;
  activeBans: number;
  gemsInCirculation: number;
  gemsSpent30d: number;
  gemsEarned30d: number;
}

export interface DaySeries {
  day: string;
  signups: number;
  dau: number;
  games: number;
  revenueCents: number;
  gemsSpent: number;
}

export interface AdminOverview {
  kpis: AdminKpis;
  series: DaySeries[];
  topItems: { itemId: string; name: string; category: string; sales: number; gems: number }[];
  recentPayments: AdminPayment[];
  recentSignups: AdminPlayerRow[];
  recentReports: AdminReport[];
  currency: string;
}

export interface AdminPlayerRow {
  id: string;
  publicId: string;
  username: string;
  email: string | null;
  role: Role;
  isGuest: boolean;
  level: number;
  xp: number;
  gems: number;
  games: number;
  wins: number;
  createdAt: number;
  lastSeen: number;
  online: boolean;
  banned: boolean;
  banUntil: number | null;
  mutedUntil: number;
  spentCents: number;
  lastIp: string | null;
}

export interface LedgerEntry {
  id: number;
  delta: number;
  reason: string;
  ref: string | null;
  createdAt: number;
}

export interface AdminPayment {
  id: string;
  userId: string;
  username: string;
  packId: string;
  packName: string;
  gems: number;
  amountCents: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed' | 'refunded' | 'canceled';
  provider: string;
  providerRef: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ChatLine {
  id: number;
  roomCode: string;
  userId: string | null;
  username: string;
  text: string;
  at: number;
}

export interface AdminReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetId: string;
  targetName: string;
  roomCode: string | null;
  reason: ReportReason;
  details: string;
  chat: ChatLine[];
  status: 'open' | 'resolved' | 'dismissed';
  resolution: string | null;
  handledByName: string | null;
  createdAt: number;
  handledAt: number | null;
}

export interface AdminBan {
  id: number;
  userId: string;
  username: string;
  reason: string;
  createdAt: number;
  expiresAt: number | null;
  createdByName: string;
  liftedAt: number | null;
  liftedByName: string | null;
  active: boolean;
}

export interface IpBan {
  ip: string;
  reason: string;
  createdAt: number;
  expiresAt: number | null;
  createdByName: string;
}

export interface AdminPlayerDetail extends AdminPlayerRow {
  emailVerified: boolean;
  notes: string;
  equipped: Equipped;
  inventory: string[];
  ledger: LedgerEntry[];
  payments: AdminPayment[];
  matches: MatchSummary[];
  bans: AdminBan[];
  reportsAgainst: AdminReport[];
  reportsBy: AdminReport[];
  chat: ChatLine[];
  sessions: number;
  presence: Presence;
}

export interface AdminRoomSeat {
  id: string;
  name: string;
  isBot: boolean;
  connected: boolean;
  cash: number | null;
  bankrupt: boolean;
}

export interface AdminRoom {
  code: string;
  name: string;
  status: 'lobby' | 'playing' | 'ended';
  isPrivate: boolean;
  hostName: string;
  seats: AdminRoomSeat[];
  round: number | null;
  turn: number | null;
  phase: string | null;
  idleSince: number | null;
  chat: { name: string; text: string; at: number; kind: string }[];
}

export interface AdminMatch {
  id: string;
  roomCode: string | null;
  startedAt: number;
  endedAt: number;
  winnerName: string | null;
  rounds: number;
  players: { userId: string | null; name: string; isBot: boolean; place: number; netWorth: number; gems: number; xp: number }[];
}

export interface AuditEntry {
  id: number;
  adminName: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: string | null;
  ip: string | null;
  createdAt: number;
}

export interface OutboxMail {
  id: number;
  to: string;
  subject: string;
  body: string;
  createdAt: number;
  sentAt: number | null;
  error: string | null;
}

export interface AdminMe {
  id: string;
  username: string;
  role: Role;
}

export const PERMISSIONS = {
  moderator: ['view', 'moderate'],
  admin: ['view', 'moderate', 'manage'],
} as const;
