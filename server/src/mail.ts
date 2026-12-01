import nodemailer, { type Transporter } from 'nodemailer';
import { db } from './db';
import { BRAND } from '@shared/brand';

/**
 * Outgoing email. With SMTP_URL set (e.g. smtps://user:pass@smtp.example.com:465) mail is
 * delivered; without it every message is kept in the outbox (visible in the admin panel) and
 * logged to the console — handy in development.
 */
let transport: Transporter | null = null;
const SMTP_URL = process.env.SMTP_URL;
const FROM = process.env.MAIL_FROM ?? `${BRAND.name} <no-reply@rollionaire.local>`;

if (SMTP_URL) {
  try {
    transport = nodemailer.createTransport(SMTP_URL);
  } catch (e) {
    console.error('Invalid SMTP_URL — emails will only go to the outbox', e);
  }
}

export function mailConfigured(): boolean {
  return !!transport;
}

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const now = Date.now();
  const res = db.prepare('INSERT INTO outbox (to_email, subject, body, created_at) VALUES (?, ?, ?, ?)').run(to, subject, text, now);
  const id = Number(res.lastInsertRowid);
  if (!transport) {
    console.log(`\n[mail → ${to}] ${subject}\n${text}\n`);
    return;
  }
  try {
    await transport.sendMail({ from: FROM, to, subject, text });
    db.prepare('UPDATE outbox SET sent_at = ? WHERE id = ?').run(Date.now(), id);
  } catch (e) {
    db.prepare('UPDATE outbox SET error = ? WHERE id = ?').run(String((e as Error).message ?? e).slice(0, 500), id);
  }
}

// prune the outbox after 30 days
setInterval(() => db.prepare('DELETE FROM outbox WHERE created_at < ?').run(Date.now() - 30 * 86_400_000), 6 * 3_600_000).unref();
