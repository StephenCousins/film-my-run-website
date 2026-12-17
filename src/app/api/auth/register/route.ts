import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { z } from 'zod';
import { footerSubscribe } from '@/lib/newsletter/consent';
import { sendConfirmation } from '@/lib/newsletter/confirm-email';
import { liveNewsletterStore } from '@/lib/newsletter/store';
import { checkTurnstile } from '@/lib/turnstile';
import { clientIp } from '@/lib/bot-protection/client-ip';
import { honeypotFilled } from '@/lib/bot-protection/honeypot';
import { createRateLimiter } from '@/lib/bot-protection/rate-limit';

const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  // Lower-cased: emails are matched case-insensitively everywhere, so STEPHEN@ can't sit beside stephen@.
  email: z.string().trim().email('Invalid email address').transform((e) => e.toLowerCase()),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character'),
  // The form's unticked box, ticked: consent.
  newsletter: z.boolean().optional(),
});

// 5 attempts per 10 minutes per IP (docs/bot-protection.md).
const registerLimiter = createRateLimiter(5, 10 * 60 * 1000);

export async function POST(request: NextRequest) {
  try {
    const ip = clientIp(request);
    const retryAfter = registerLimiter.hit(ip);
    if (retryAfter !== null) {
      return NextResponse.json(
        { error: 'Too many attempts. Please wait a few minutes and try again.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }

    const body = await request.json();

    // The hidden field only a bot fills in: refuse, write and send nothing.
    if (honeypotFilled(body)) {
      return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 400 });
    }

    // Fail closed: if Cloudflare can't be reached, registering waits a minute (the emailed-code
    // sign-in on /login still works, and fails open).
    const check = await checkTurnstile(body?.turnstileToken, ip, { failOpen: false, action: 'register' });
    if (!check.ok) return NextResponse.json({ error: check.message, code: check.error }, { status: check.status });

    // Validate input
    const result = registerSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.errors[0].message },
        { status: 400 }
      );
    }

    const { name, email, password, newsletter } = result.data;

    // Check if user already exists — use generic message to prevent email enumeration
    const existingUser = await prisma.users.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });

    if (existingUser) {
      return NextResponse.json(
        { message: 'If this email is available, your account has been created. Check your email.' },
        { status: 200 }
      );
    }

    // Hash password and create user. Unverified: the password can't sign in until the
    // form's emailed code proves the address (verify with this password keeps it).
    const passwordHash = await hashPassword(password);

    await prisma.users.create({
      data: {
        name,
        email,
        password_hash: passwordHash,
        access_tier: 'FREE',
        updated_at: new Date(),
      },
    });

    // Only for a new account: an existing email gets the same answer and no email, so this form
    // can't be used to tell whether an address is registered. The account's address isn't proved
    // yet, so the box only sends the newsletter's confirmation email (double opt-in).
    if (newsletter === true) {
      await footerSubscribe(liveNewsletterStore, email, sendConfirmation).catch((e) => console.error('Newsletter at registration failed:', e));
    }

    return NextResponse.json(
      { message: 'If this email is available, your account has been created. Check your email.' },
      { status: 200 }
    );
  } catch (error) {
    console.error('Registration error:', error);
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    );
  }
}
