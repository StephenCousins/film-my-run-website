/**
 * Newsletter subscriptions under UK PECR. Every subscribe records its basis and source:
 *   consent      an unticked box the person ticked, the footer form, "Yes please", the account toggle
 *   soft-opt-in  a pre-ticked box left ticked during a sale (shop checkout, FMR Club), recorded only
 *                after payment
 * The one hard rule: someone who unsubscribed is only ever subscribed again by consent, never by
 * a soft opt-in. Rules live here against an injected store, so they are tested without Prisma.
 */
import crypto from 'crypto';

export type Basis = 'consent' | 'soft-opt-in';
export type Source = 'signup-web' | 'signup-app' | 'checkout' | 'club' | 'prompt' | 'footer-confirmed';
export const SOURCES: readonly Source[] = ['signup-web', 'signup-app', 'checkout', 'club', 'prompt', 'footer-confirmed'];

export interface Subscriber {
  email: string;
  status: string; // active | unsubscribed
  token: string;
  basis: string | null;
  source: string | null;
  consented_at: Date | null;
  unsubscribed_at: Date | null;
}

export interface NewsletterStore {
  find: (email: string) => Promise<Subscriber | null>;
  findByToken: (token: string) => Promise<Subscriber | null>;
  /** `false` when the row already existed (a parallel request created it first). */
  create: (row: Subscriber) => Promise<boolean | void>;
  update: (email: string, patch: Partial<Subscriber>) => Promise<void>;
}

export type SubscribeResult = 'created' | 'resubscribed' | 'already' | 'kept-unsubscribed' | 'bad-email';

const normalise = (email: string) => email.trim().toLowerCase();
const looksLikeEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 255;

export async function subscribe(store: NewsletterStore, rawEmail: string, basis: Basis, source: Source, now = new Date()): Promise<SubscribeResult> {
  const email = normalise(rawEmail);
  if (!looksLikeEmail(email)) return 'bad-email';
  const existing = await store.find(email);
  if (!existing) {
    const inserted = await store.create({ email, status: 'active', token: crypto.randomUUID(), basis, source, consented_at: now, unsubscribed_at: null });
    // Two confirm clicks at once: only the one that inserted is 'created' (and sends the welcome).
    return inserted === false ? 'already' : 'created';
  }
  if (existing.status === 'active') {
    // Already on the list. Consent is the stronger record, so it replaces a soft opt-in.
    if (basis === 'consent' && existing.basis !== 'consent') await store.update(email, { basis, source, consented_at: now });
    return 'already';
  }
  // They unsubscribed. Only a fresh, active choice brings them back.
  if (basis !== 'consent') return 'kept-unsubscribed';
  await store.update(email, { status: 'active', basis, source, consented_at: now, unsubscribed_at: null });
  return 'resubscribed';
}

export async function unsubscribe(store: NewsletterStore, rawEmail: string, now = new Date()): Promise<boolean> {
  const email = normalise(rawEmail);
  const existing = await store.find(email);
  if (!existing || existing.status !== 'active') return false;
  await store.update(email, { status: 'unsubscribed', unsubscribed_at: now });
  return true;
}

/** The link in every email. 'done' also for an already-unsubscribed token (clicking twice is fine). */
export async function unsubscribeByToken(store: NewsletterStore, token: string, now = new Date()): Promise<'done' | 'already' | 'unknown'> {
  if (!token) return 'unknown';
  const row = await store.findByToken(token);
  if (!row) return 'unknown';
  if (row.status !== 'active') return 'already';
  await store.update(row.email, { status: 'unsubscribed', unsubscribed_at: now });
  return 'done';
}

export async function isSubscribed(store: NewsletterStore, rawEmail: string): Promise<boolean> {
  return (await store.find(normalise(rawEmail)))?.status === 'active';
}

/** An in-memory store, for tests. */
export function memoryStore(rows: Subscriber[] = []): NewsletterStore & { rows: Subscriber[] } {
  return {
    rows,
    find: async (email) => rows.find((r) => r.email === email) ?? null,
    findByToken: async (token) => rows.find((r) => r.token === token) ?? null,
    create: async (row) => {
      if (rows.some((r) => r.email === row.email)) return false; // the unique index
      rows.push({ ...row });
      return true;
    },
    update: async (email, patch) => {
      const r = rows.find((x) => x.email === email);
      if (r) Object.assign(r, patch);
    },
  };
}

/**
 * After a Stripe checkout: the pre-ticked box was left ticked, and the money has actually been
 * taken. Soft opt-in, with the email Stripe collected. Never throws: a sale must not fail over it.
 */
export async function subscribeAfterPayment(
  store: NewsletterStore,
  o: { email: string | null | undefined; paid: boolean; optedIn: boolean; source: 'checkout' | 'club' },
  now = new Date()
): Promise<SubscribeResult | 'skipped' | 'failed'> {
  if (!o.paid || !o.optedIn || !o.email) return 'skipped';
  try {
    return await subscribe(store, o.email, 'soft-opt-in', o.source, now);
  } catch (e) {
    console.error('Newsletter soft opt-in failed:', e);
    return 'failed';
  }
}

/**
 * Every public web form (footer/blog/news/runners form, the register box, the app's pop-up).
 * Anyone can type anyone's address into a form, so nothing is written and nothing but a
 * confirmation email is sent until the address's owner clicks the link (double opt-in): a new
 * address, and one that unsubscribed, both get the email; an active one gets nothing. The caller
 * answers the same either way, so the form can't be used to find out who is subscribed.
 */
export async function footerSubscribe(
  store: NewsletterStore,
  rawEmail: string,
  sendConfirm: (email: string) => Promise<unknown>
): Promise<'confirm-sent' | 'already' | 'bad-email'> {
  const email = normalise(rawEmail);
  if (!looksLikeEmail(email)) return 'bad-email';
  const existing = await store.find(email);
  if (existing?.status === 'active') return 'already';
  await sendConfirm(email);
  return 'confirm-sent';
}

/** How long a confirmation link works. */
export const CONFIRM_TTL_MS = 7 * 24 * 3600 * 1000;

/** The sources a confirmation link may carry (`s=`). Links sent before 17 Dec 2026 carry none: 'footer-confirmed'. */
export const CONFIRM_SOURCES: readonly Source[] = ['signup-web', 'footer-confirmed'];

const signed = (email: string, expires: number, source?: Source) =>
  source ? `${normalise(email)}|${expires}|${source}` : `${normalise(email)}|${expires}`;

/** A signed, expiring confirmation link token (no table needed). The source, when given, is signed too. */
export function confirmToken(email: string, secret: string, expires: number, source?: Source): string {
  const sig = crypto.createHmac('sha256', secret).update(signed(email, expires, source)).digest('base64url');
  return `${expires}.${sig}`;
}

export function checkConfirmToken(email: string, token: string, secret: string, now = Date.now(), source?: Source): boolean {
  const [exp, sig] = token.split('.');
  const expires = Number(exp);
  if (!Number.isFinite(expires) || expires < now || !sig) return false;
  const want = confirmToken(email, secret, expires, source).split('.')[1];
  const a = Buffer.from(sig);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** When the link in a token was sent (its expiry less the lifetime). */
export const confirmIssuedAt = (token: string) => Number(token.split('.')[0]) - CONFIRM_TTL_MS;

/**
 * The confirmation link, clicked. Subscribes with consent (idempotent: an active address stays as it
 * is and is reported 'already'), except when the address unsubscribed AFTER the link was sent: an
 * old link must not undo a later unsubscribe.
 */
export async function confirmSubscription(
  store: NewsletterStore,
  rawEmail: string,
  source: Source,
  issuedAt: number,
  now = new Date()
): Promise<SubscribeResult | 'unsubscribed-since'> {
  const email = normalise(rawEmail);
  const existing = await store.find(email);
  if (existing?.status === 'unsubscribed' && existing.unsubscribed_at && existing.unsubscribed_at.getTime() > issuedAt) {
    return 'unsubscribed-since';
  }
  return subscribe(store, email, 'consent', source, now);
}
