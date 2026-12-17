import React from 'react';
import { Html, Head, Preview, Body, Container, Heading, Text, Button, Img, Link } from '@react-email/components';
import { HBT_LOGO_URL } from '@/lib/hbt';
import type { TemplateEntry } from './registry';

type Props = { firstName?: string | null; description?: string; kind?: string; amount?: number; installments?: number | null; receiptUrl?: string | null };
const money = (c?: number) => `$${((c ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: (c ?? 0) % 100 ? 2 : 0 })}`;
const where: Record<string, { text: string; path: string; cta: string }> = {
  session_credits: { text: 'Your session credits are ready to use. Book a time with your therapist whenever you are ready.', path: '/sessions', cta: 'Book a session' },
  program: { text: 'Your program is unlocked. Everything included is waiting for you in the portal.', path: '/home', cta: 'Open your program' },
  workshop: { text: 'Your seat at the Live Couples Workshop is confirmed. Details and anything to prepare are on the workshop page.', path: '/workshop', cta: 'View workshop details' },
};

function PurchaseConfirmed({ firstName, description, kind, amount, installments, receiptUrl }: Props) {
  const w = where[kind ?? ''] ?? where['program']!;
  return <Html lang="en"><Head /><Preview>You're all set: {description ?? 'your purchase'}</Preview>
    <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Public Sans, Arial, sans-serif', color: '#232742' }}>
      <Container style={{ padding: '32px 24px', maxWidth: '560px' }}>
        <Img src={HBT_LOGO_URL} width="180" alt="Healing Broken Trust Portal" />
        <Heading style={{ fontFamily: 'Newsreader, Georgia, serif', fontWeight: 500 }}>You're all set</Heading>
        <Text>{firstName ? `Hi ${firstName},` : 'Hello,'}</Text>
        <Text>Thank you. We received your payment for <strong>{description}</strong>{installments && installments > 1 ? ` (first of ${installments} payments, ${money(amount && Math.round(amount / installments))} each)` : `, ${money(amount)}`}.</Text>
        <Text>{w.text}</Text>
        <Button href={`https://portal.healingbrokentrust.com${w.path}`} style={{ backgroundColor: '#c26b3f', color: '#ffffff', padding: '14px 24px', borderRadius: '8px' }}>{w.cta}</Button>
        <Text style={{ fontSize: '14px', color: '#55596b' }}>Stripe sends your official receipt separately.{receiptUrl ? <> You can also <Link href={receiptUrl}>view your receipt</Link>.</> : null}</Text>
        <Text>Healing Broken Trust Portal</Text>
      </Container>
    </Body></Html>;
}

export const template = {
  component: PurchaseConfirmed,
  subject: (d: Record<string, any>) => `You're all set: ${d['description'] ?? 'your purchase'}`,
  displayName: 'Purchase confirmed',
  previewData: { firstName: 'Alex', description: '5 session credits', kind: 'session_credits', amount: 235000 },
} satisfies TemplateEntry;
