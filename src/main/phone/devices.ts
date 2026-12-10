// Paired phones (owner 10 Dec): a 6-digit code shown on the Mac, good once for 10 minutes, gives a device its own long
// token. Only a hash of each token is kept. Never log or show tokens or keys.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export interface PhoneSub { endpoint: string; keys: { p256dh: string; auth: string } }
export interface PhoneDevice { id: string; name: string; hash: string; at: number; sub?: PhoneSub | null }
export interface PhoneData { vapid?: { publicKey: string; privateKey: string }; devices: PhoneDevice[] }
interface IO { get(): PhoneData; set(f: (d: PhoneData) => void): void }

const CODE_MS = 10 * 60_000, TRIES = 5;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export class Phones {
  private code: { value: string; until: number; tries: number } | null = null;
  constructor(private io: IO, private now: () => number = Date.now) {}

  newCode(): string {
    const value = String(randomInt(0, 1_000_000)).padStart(6, '0');
    this.code = { value, until: this.now() + CODE_MS, tries: 0 };
    return value;
  }
  /** A new token for this device, or null for a wrong, used or expired code. */
  pair(code: string, name: string): string | null {
    const c = this.code;
    if (!c || this.now() > c.until) { this.code = null; return null; }
    if (String(code).replace(/\D/g, '') !== c.value) { if (++c.tries >= TRIES) this.code = null; return null; }
    this.code = null;
    const token = randomBytes(32).toString('base64url');
    this.io.set(d => { d.devices.push({ id: randomBytes(6).toString('hex'), name: String(name || 'Phone').slice(0, 40), hash: sha(token), at: this.now(), sub: null }); });
    return token;
  }
  check(token: string | undefined | null): PhoneDevice | null {
    if (!token) return null;
    const h = Buffer.from(sha(token));
    return this.io.get().devices.find(d => d.hash.length === h.length && timingSafeEqual(Buffer.from(d.hash), h)) ?? null;
  }
  subscribe(token: string, sub: PhoneSub): boolean {
    const dev = this.check(token);
    if (!dev) return false;
    this.io.set(d => { const x = d.devices.find(y => y.id === dev.id); if (x) x.sub = sub; });
    return true;
  }
  dropSub(endpoint: string): void { this.io.set(d => { for (const x of d.devices) if (x.sub?.endpoint === endpoint) x.sub = null; }); }
  remove(id: string): void { this.io.set(d => { d.devices = d.devices.filter(x => x.id !== id); }); }
  list(): { id: string; name: string; at: number; push: boolean }[] { return this.io.get().devices.map(d => ({ id: d.id, name: d.name, at: d.at, push: !!d.sub })); }
  subs(): PhoneSub[] { return this.io.get().devices.flatMap(d => (d.sub ? [d.sub] : [])); }
}
