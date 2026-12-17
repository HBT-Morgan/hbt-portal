import type { ComponentType } from 'react'
import { template as waitlistAvailable } from './waitlist-available'
import { template as purchaseConfirmed } from './purchase-confirmed'
import { template as paymentFailed } from './payment-failed'
import { template as workshopDateCancelled } from './workshop-date-cancelled'

export interface TemplateEntry {
  component: ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  displayName?: string
  previewData?: Record<string, any>
  /** Fixed recipient, overrides caller-provided recipientEmail when set. */
  to?: string
}

/**
 * Template registry, maps template names to their React Email components.
 * Import and register new templates here after creating them in this directory.
 *
 * Example:
 *   import { template as welcomeTemplate } from './welcome'
 *   // then add to TEMPLATES: 'welcome': welcomeTemplate
 */
export const TEMPLATES: Record<string, TemplateEntry> = {
  'waitlist-available': waitlistAvailable,
  'purchase-confirmed': purchaseConfirmed,
  'payment-failed': paymentFailed,
  'workshop-date-cancelled': workshopDateCancelled,
  // Add templates here as they are created, e.g.:
  // 'welcome': welcomeTemplate,
}
