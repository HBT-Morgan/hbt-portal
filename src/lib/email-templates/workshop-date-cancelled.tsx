import React from 'react';
import { Html, Head, Preview, Body, Container, Heading, Text, Button, Img } from '@react-email/components';
import { HBT_LOGO_URL } from '@/lib/hbt';
import type { TemplateEntry } from './registry';
function WorkshopDateCancelled({ name, workshop, date }: { name?: string; workshop?: string; date?: string }) {
  return <Html><Head/><Preview>Your workshop date has changed | Healing Broken Trust Portal</Preview><Body style={{ backgroundColor: '#ffffff', fontFamily: 'Public Sans, Arial, sans-serif', color: '#232742' }}><Container style={{ padding: '32px 24px' }}><Img src={HBT_LOGO_URL} width="180" alt="Healing Broken Trust Portal"/><Heading style={{ fontFamily: 'Newsreader, Georgia, serif' }}>Your workshop date has changed</Heading><Text>{name ? `Hi ${name},` : 'Hello,'}</Text><Text>We're sorry. The {workshop || 'workshop'} on {date || 'your chosen date'} will not go ahead as planned. Your place and payment are safe. Our team will contact you personally to help you choose a new date.</Text><Button href="https://portal.healingbrokentrust.com/workshop" style={{ backgroundColor: '#c26b3f', color: '#ffffff', padding: '14px 24px', borderRadius: '8px' }}>See upcoming dates</Button><Text>Healing Broken Trust Portal</Text></Container></Body></Html>;
}
export const template = { component: WorkshopDateCancelled, subject: 'Your workshop date has changed | Healing Broken Trust Portal', displayName: 'Workshop date cancelled', previewData: { name: 'Alex', workshop: 'Live Couples Workshop', date: 'Nov 20, 2026' } } satisfies TemplateEntry;
