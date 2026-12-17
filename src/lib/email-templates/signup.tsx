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

interface SignupEmailProps {
  siteUrl: string
  recipient: string
  confirmationUrl: string
}

export const SignupEmail = ({
  siteUrl,
  recipient,
  confirmationUrl,
}: SignupEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head>
      <style>{darkModeCss}</style>
    </Head>
    <Preview>Confirm your email for Healing Broken Trust Portal</Preview>
    <Body style={main}>
      <Container style={container}>
        <Img src="https://images.squarespace-cdn.com/content/v1/60691accd867c646bbb350d5/07fa6d7d-a5d2-45b0-8289-9d4deaecf7bf/HBT+-+option+3.png?format=1500w" alt="Healing Broken Trust" height="56" style={{ margin: '0 0 28px' }} />
        <Heading style={h1}>Confirm your email</Heading>
        <Text style={text}>
          Thanks for signing up for{' '}
          <Link href={siteUrl} style={link}>
            <strong>Healing Broken Trust Portal</strong>
          </Link>
          !
        </Text>
        <Text style={text}>
          Please confirm your email address (
          <Link href={`mailto:${recipient}`} style={link}>
            {recipient}
          </Link>
          ) by clicking the button below:
        </Text>
        <Button className="dm-btn" style={button} href={confirmationUrl}>
          Verify Email
        </Button>
        <Text style={footer}>
          If you didn't create an account, you can safely ignore this email.
        </Text>
      </Container>
    </Body>
  </Html>
)

export default SignupEmail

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
