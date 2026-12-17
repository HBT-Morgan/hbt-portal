import React from 'react';
import { Html, Head, Preview, Body, Container, Heading, Text, Button, Img } from '@react-email/components';
import { HBT_LOGO_URL } from '@/lib/hbt';
import type { TemplateEntry } from './registry';

type Props = { firstName?: string | null; description?: string; amount?: number; payUrl?: string | null };
const money = (c?: number) => `$${((c ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: (c ?? 0) % 100 ? 2 : 0 })}`;

function PaymentFailed({ firstName, description, amount, payUrl }: Props) {
  return <Html lang="en"><Head /><Preview>We couldn't process your payment</Preview>
    <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Public Sans, Arial, sans-serif', color: '#232742' }}>
      <Container style={{ padding: '32px 24px', maxWidth: '560px' }}>
        <Img src={HBT_LOGO_URL} width="180" alt="Healing Broken Trust Portal" />
        <Heading style={{ fontFamily: 'Newsreader, Georgia, serif', fontWeight: 500 }}>We couldn't process your payment</Heading>
        <Text>{firstName ? `Hi ${firstName},` : 'Hello,'}</Text>
        <Text>Your scheduled payment of {money(amount)} for <strong>{description}</strong> didn't go through. Please update your card so your place stays secure. Our team has been notified and can help if you have questions.</Text>
        {payUrl ? <Button href={payUrl} style={{ backgroundColor: '#c26b3f', color: '#ffffff', padding: '14px 24px', borderRadius: '8px' }}>Update payment</Button> : null}
        <Text>Healing Broken Trust Portal</Text>
      </Container>
    </Body></Html>;
}

export const template = {
  component: PaymentFailed,
  subject: "We couldn't process your payment | Healing Broken Trust Portal",
  displayName: 'Installment payment failed',
  previewData: { firstName: 'Alex', description: 'Live Couples Workshop, 3 payments', amount: 99900 },
} satisfies TemplateEntry;
