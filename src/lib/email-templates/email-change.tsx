import * as React from 'react'

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Link,
  Preview,
  Text,
} from '@react-email/components'

interface EmailChangeEmailProps {
  // oldEmail is the user's current address (HookData.OldEmail). For the
  // NEW-recipient half of a secure email_change fanout, `email` equals the
  // recipient (NEW), so the "from" line must render oldEmail to read
  // "from OLD to NEW" instead of "from NEW to NEW".
  oldEmail: string
  email: string
  newEmail: string
  confirmationUrl: string
}

export const EmailChangeEmail = ({
  oldEmail,
  newEmail,
  confirmationUrl,
}: EmailChangeEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head>
      <style>{darkModeCss}</style>
    </Head>
    <Preview>Confirm your email change for Healing Broken Trust Portal</Preview>
    <Body style={main}>
      <Container style={container}>
        <Img src="https://images.squarespace-cdn.com/content/v1/60691accd867c646bbb350d5/07fa6d7d-a5d2-45b0-8289-9d4deaecf7bf/HBT+-+option+3.png?format=1500w" alt="Healing Broken Trust" height="56" style={{ margin: '0 0 28px' }} />
        <Heading style={h1}>Confirm your email change</Heading>
        <Text style={text}>
          You requested to change your email address for Healing Broken Trust Portal from{' '}
          <Link href={`mailto:${oldEmail}`} style={link}>
            {oldEmail}
          </Link>{' '}
          to{' '}
          <Link href={`mailto:${newEmail}`} style={link}>
            {newEmail}
          </Link>
          .
        </Text>
        <Text style={text}>
          Click the button below to confirm this change:
        </Text>
        <Button className="dm-btn" style={button} href={confirmationUrl}>
          Confirm Email Change
        </Button>
        <Text style={footer}>
          If you didn't request this change, please secure your account
          immediately.
        </Text>
      </Container>
    </Body>
  </Html>
)

export default EmailChangeEmail

const main = { backgroundColor: '#ffffff', fontFamily: "'Public Sans', Arial, sans-serif" }
const container = { padding: '20px 25px' }
const h1 = {
  fontFamily: "'Newsreader', Georgia, serif",
  fontSize: '22px',
  fontWeight: 'normal' as const,
  color: '#232742',
  margin: '0 0 20px',
}
const text = {
  fontSize: '14px',
  color: '#55596b',
  lineHeight: '1.5',
  margin: '0 0 25px',
}
const link = { color: 'inherit', textDecoration: 'underline' }
const button = {
  backgroundColor: '#c26b3f',
  color: '#ffffff',
  fontSize: '14px',
  border: '1px solid #c26b3f',
  borderRadius: '10px',
  padding: '12px 20px',
  textDecoration: 'none',
}
const footer = { fontSize: '12px', color: '#999999', margin: '30px 0 0' }
// Rendered as a text child, which React may HTML-escape: keep this CSS free of >, &, and quotes.
const darkModeCss = `
  @media (prefers-color-scheme: dark) {
    .dm-btn { background-color: #c26b3f !important; color: #ffffff !important; }
  }
  [data-ogsc] .dm-btn { background-color: #c26b3f !important; color: #ffffff !important; }
  [data-ogsb] .dm-btn { background-color: #c26b3f !important; color: #ffffff !important; }
`
