import * as React from 'react'

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Preview,
  Text,
} from '@react-email/components'

interface RecoveryEmailProps {
  confirmationUrl: string
}

export const RecoveryEmail = ({
  confirmationUrl,
}: RecoveryEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head>
      <style>{darkModeCss}</style>
    </Head>
    <Preview>Reset your password for Healing Broken Trust Portal</Preview>
    <Body style={main}>
      <Container style={container}>
        <Img src="https://images.squarespace-cdn.com/content/v1/60691accd867c646bbb350d5/07fa6d7d-a5d2-45b0-8289-9d4deaecf7bf/HBT+-+option+3.png?format=1500w" alt="Healing Broken Trust" height="56" style={{ margin: '0 0 28px' }} />
        <Heading style={h1}>Reset your password</Heading>
        <Text style={text}>
          We received a request to reset your password for Healing Broken Trust Portal. Click
          the button below to choose a new password.
        </Text>
        <Button className="dm-btn" style={button} href={confirmationUrl}>
          Reset Password
        </Button>
        <Text style={footer}>
          If you didn't request a password reset, you can safely ignore this
          email. Your password will not be changed.
        </Text>
      </Container>
    </Body>
  </Html>
)

export default RecoveryEmail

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
