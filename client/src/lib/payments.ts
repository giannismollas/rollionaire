import type { PaymentPublic, UserPublic } from '@shared/protocol';
import { api } from './api';
import { useSession } from '../store/session';
import { toast, useUI } from '../store/ui';
import { sfx } from './audio';

/** Start a gem-pack purchase: Stripe redirects; the dev sandbox opens a test-checkout dialog. */
export async function buyGemPack(packId: string): Promise<void> {
  try {
    const r = await api<{ paymentId: string; url: string | null; provider: string }>('/payments/checkout', { body: { packId } });
    if (r.url) {
      window.location.href = r.url;
      return;
    }
    useUI.getState().openModal({ kind: 'checkout', paymentId: r.paymentId, packId });
  } catch (e) {
    toast('error', (e as Error).message);
  }
}

export async function completeSandbox(paymentId: string): Promise<boolean> {
  try {
    const r = await api<{ user: UserPublic }>(`/payments/${paymentId}/sandbox-complete`, { method: 'POST' });
    useSession.getState().setUser(r.user);
    sfx('buy');
    return true;
  } catch (e) {
    toast('error', (e as Error).message);
    return false;
  }
}

export async function cancelPayment(paymentId: string): Promise<void> {
  try {
    await api(`/payments/${paymentId}/cancel`, { method: 'POST' });
  } catch {
    /* ignore */
  }
}

/** After returning from Stripe Checkout (?payment=<id>), wait for the webhook to credit gems. */
export async function resumeReturnedPayment(paymentId: string, canceled: boolean): Promise<void> {
  if (canceled) {
    await cancelPayment(paymentId);
    toast('info', 'Checkout canceled — you were not charged');
    return;
  }
  toast('info', 'Confirming your purchase…');
  for (let i = 0; i < 20; i++) {
    try {
      const r = await api<{ payment: PaymentPublic; user: UserPublic }>(`/payments/${paymentId}`);
      if (r.payment.status === 'paid') {
        useSession.getState().setUser(r.user);
        sfx('buy');
        toast('success', `+${r.payment.gems.toLocaleString('en-US')} gems added — thank you!`);
        return;
      }
      if (r.payment.status !== 'pending') {
        toast('error', `Payment ${r.payment.status}`);
        return;
      }
    } catch {
      /* retry */
    }
    await new Promise((res) => setTimeout(res, 1500));
  }
  toast('info', 'Your payment is still processing — gems will appear as soon as it clears');
}
