// Phone alerts (owner 10 Dec): each alert, encrypted to each paired phone, through its push service. Only the card name
// and one line go; a phone whose address is gone (404/410) is dropped.
import type { Alert } from '../alerts';
import type { PhoneSub, Phones } from './devices';

export type Sender = (sub: PhoneSub, payload: string) => Promise<unknown>;

/** Sends to every paired phone; says how many went and why any failed (status codes only, never the text). */
export async function pushAll(phones: Phones, a: Alert, send: Sender): Promise<{ sent: number; failed: string[] }> {
  const payload = JSON.stringify({ id: a.id, title: a.title, body: a.body });
  const failed: string[] = [];
  const subs = phones.subs();
  await Promise.all(subs.map(sub => send(sub, payload).catch((e: any) => {
    if (e?.statusCode === 404 || e?.statusCode === 410) phones.dropSub(sub.endpoint);
    failed.push(String(e?.statusCode ?? e?.code ?? 'error'));
  })));
  return { sent: subs.length - failed.length, failed };
}
