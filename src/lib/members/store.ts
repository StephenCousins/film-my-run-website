/** Prisma side of member sign-in. `verification_tokens` and `sessions` are NextAuth's unused tables. */
import bcrypt from 'bcryptjs';
import { disconnectGarmin } from '@/lib/garmin/oauth';
import { ownTypeOffAvailable } from '@/lib/shop/own-type';
import { prisma } from '@/lib/db';
import { subscribe } from '@/lib/newsletter/consent';
import { liveNewsletterStore } from '@/lib/newsletter/store';
import type { Member, MemberDeps } from './handlers';
import { sendCodeEmail } from './email';
import { verifyAppleIdentityToken } from './apple';
import { exchangeAppleCode, revokeAppleToken } from './siwa';
import { stripe } from '@/lib/shop/stripe';

type UserRow = { id: number; email: string; name: string | null; access_tier: 'FREE' | 'PREMIUM' | 'PRO'; subscription_end: Date | null };
const memberSelect = { id: true, email: true, name: true, access_tier: true, subscription_end: true } as const;
/** Pro while the tier is PRO and the end (if any) is ahead; a PRO tier with no end is Stephen's hand-set forever. */
export const toMember = (u: UserRow, now = new Date()): Member => ({
  id: u.id,
  email: u.email,
  name: u.name,
  proUntil: u.access_tier === 'PRO' && (!u.subscription_end || u.subscription_end > now) ? (u.subscription_end ?? new Date('9999-12-31T00:00:00Z')).toISOString() : null,
});

export const liveMemberDeps: MemberDeps = {
  subscribeNewsletter: (email, source) => subscribe(liveNewsletterStore, email, 'consent', source),
  saveCode: async (email, hash, expires) => {
    await prisma.verification_tokens.deleteMany({ where: { identifier: email, expires: { lt: new Date() } } });
    await prisma.verification_tokens.create({ data: { identifier: email, token: hash, expires } });
  },
  codeHashes: async (email, now) =>
    (await prisma.verification_tokens.findMany({ where: { identifier: email, expires: { gt: now } }, select: { token: true } })).map((t) => t.token),
  deleteCodes: async (email) => {
    await prisma.verification_tokens.deleteMany({ where: { identifier: email } });
  },
  findOrCreateUser: async (email, now, password) => {
    const existing = await prisma.users.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { ...memberSelect, email_verified_at: true, password_hash: true } });
    if (existing) {
      if (!existing.email_verified_at) {
        const keep = !existing.password_hash || (!!password && (await bcrypt.compare(password, existing.password_hash)));
        await prisma.users.update({ where: { id: existing.id }, data: { email_verified_at: now, updated_at: now, ...(keep ? {} : { password_hash: null }) } });
      }
      return toMember(existing, now);
    }
    const created = await prisma.users.create({
      data: { email, access_tier: 'FREE', email_verified_at: now, updated_at: now },
      select: memberSelect,
    });
    return toMember(created, now);
  },
  createSession: async (userId, token, expires) => {
    await prisma.sessions.create({ data: { user_id: userId, session_token: token, expires } });
  },
  memberForToken: async (token, now) => {
    const s = await prisma.sessions.findUnique({ where: { session_token: token }, include: { users: { select: memberSelect } } });
    return s && s.expires > now ? toMember(s.users, now) : null;
  },
  deleteSession: async (token) => {
    await prisma.sessions.deleteMany({ where: { session_token: token } });
  },
  attachGuestOrders: async (userId, email) => {
    await prisma.$executeRaw`UPDATE orders SET user_id = ${userId} WHERE lower(email) = ${email} AND user_id IS NULL`;
  },
  setPro: async (userId, until) => {
    const u = await prisma.users.findUniqueOrThrow({ where: { id: userId }, select: memberSelect });
    // Never shorten: a PRO tier with no end is hand-set and stays; a later end stays.
    const keep = u.access_tier === 'PRO' && (!u.subscription_end || u.subscription_end >= until);
    if (keep) return toMember(u);
    return toMember(await prisma.users.update({ where: { id: userId }, data: { access_tier: 'PRO', subscription_end: until, updated_at: new Date() }, select: memberSelect }));
  },
  sendCode: sendCodeEmail,
  ownTypeOff: ownTypeOffAvailable,
  verifyApple: verifyAppleIdentityToken,
  storeAppleCode: async (sub, code) => {
    const refresh = await exchangeAppleCode(code);
    if (refresh) await prisma.accounts.updateMany({ where: { provider: 'apple', provider_account_id: sub }, data: { refresh_token: refresh } });
  },
  deleteAccount: async (userId) => {
    const u = await prisma.users.findUniqueOrThrow({ where: { id: userId }, select: { email: true, stripe_customer_id: true } });
    // Stephen's choice (23 Sep 2026): a live website Club subscription is cancelled now, not left billing a deleted account.
    if (u.stripe_customer_id) {
      const subs = await stripe().subscriptions.list({ customer: u.stripe_customer_id, status: 'all', limit: 100 });
      for (const s of subs.data) {
        if (s.status !== 'canceled' && s.status !== 'incomplete_expired') await stripe().subscriptions.cancel(s.id);
      }
    }
    // App Review 5.1.1(v): tell Apple to forget the Sign in with Apple grant. Best effort, as Stripe above is not.
    const apple = await prisma.accounts.findMany({ where: { user_id: userId, provider: 'apple', refresh_token: { not: null } }, select: { refresh_token: true } });
    for (const a of apple) await revokeAppleToken(a.refresh_token!);
    // Privacy page: Garmin data goes with the account. Tell Garmin to stop sending; best effort, the link row cascades anyway.
    await disconnectGarmin(userId).catch((e) => console.warn('Garmin disconnect on delete failed', (e as Error).message));
    await prisma.$transaction([
      // Ask Stephen threads hang off the install, not the account; the account's email is the link we have.
      prisma.chat_threads.deleteMany({ where: { email: { equals: u.email, mode: 'insensitive' } } }),
      // Orders are the shop's records; they keep their email and lose the account link.
      prisma.orders.updateMany({ where: { user_id: userId }, data: { user_id: null } }),
      prisma.verification_tokens.deleteMany({ where: { identifier: u.email.toLowerCase() } }),
      // Sessions, Apple and Garmin links, saved routes and shoe ratings cascade.
      prisma.users.delete({ where: { id: userId } }),
    ]);
  },
  memberForApple: async (sub, now) => {
    const a = await prisma.accounts.findUnique({ where: { provider_provider_account_id: { provider: 'apple', provider_account_id: sub } }, include: { users: { select: memberSelect } } });
    return a ? toMember(a.users, now) : null;
  },
  linkApple: async (userId, sub, name) => {
    await prisma.accounts.upsert({
      where: { provider_provider_account_id: { provider: 'apple', provider_account_id: sub } },
      create: { user_id: userId, type: 'oauth', provider: 'apple', provider_account_id: sub },
      update: {},
    });
    if (name) await prisma.users.updateMany({ where: { id: userId, name: null }, data: { name, updated_at: new Date() } });
  },
};
