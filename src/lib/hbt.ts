/** The HBT Portal serves exactly one organization. Never resolve it from hostnames or user input. */
export const HBT_ORG_SLUG = "healing-broken-trust";
export const PORTAL_NAME = "Healing Broken Trust Portal";
export const HBT_LOGO_URL =
  "https://images.squarespace-cdn.com/content/v1/60691accd867c646bbb350d5/07fa6d7d-a5d2-45b0-8289-9d4deaecf7bf/HBT+-+option+3.png?format=1500w";
export const DEFAULT_GHL_LOCATION_ID = "4LcQzJICNy5BxqBonnlY";

/** Scopes the GHL Private Integration Token needs. */
export const GHL_REQUIRED_SCOPES = [
  "locations.readonly",
  "contacts.readonly",
  "contacts.write",
  "calendars.readonly",
  "calendars/events.readonly",
  "calendars/events.write",
  "users.readonly",
  "locations/tags.readonly",
  "locations/tags.write",
  "locations/customFields.readonly",
  "locations/customFields.write",
] as const;

export const GHL_EVENTS = [
  { key: "free_tool_claimed", label: "Free Tool claimed" },
  { key: "portal_signup", label: "Free account sign-up" },
  { key: "portal_account_activated", label: "Account activated" },
  { key: "course_started", label: "Course started" },
  { key: "course_completed", label: "Course completed" },
  { key: "lesson_completed", label: "Lesson completed" },
  { key: "download_accessed", label: "Download accessed" },
  { key: "session_booked", label: "Session booked" },
  { key: "session_rescheduled", label: "Session rescheduled" },
  { key: "session_cancelled", label: "Session cancelled" },
  { key: "session_completed", label: "Session completed" },
  { key: "session_no_show", label: "Session no-show" },
  { key: "workshop_date_requested", label: "Workshop date requested" },
  { key: "mend_first_used", label: "Healing Guide first used" },
  { key: "website_lead_captured", label: "Website Healing Guide lead" },
  { key: "purchase_paid", label: "Purchase paid (Stripe)", defaultAdd: "purchased: {product_identifier}" },
  { key: "purchase_refunded", label: "Purchase refunded (Stripe)", defaultAdd: "refunded: {product_identifier}" },
] as const;

/** Shown on locked items that have no purchase link yet. */
export const DISCOVERY_CALL_URL = "https://healingbrokentrust.com/speak-with-someone-now";
export const WORKSHOP_BOOKING_URL = "https://api.leadconnectorhq.com/widget/booking/OX2w5j5K4BzxIV4DVYPr";
export const WORKSHOP_HOTEL_URL = "https://res.windsurfercrs.com/ibe/index.aspx?propertyID=17255&Rooms=1&Adults=2&requesttype=promo&open=BOOK+NOW";
export const WORKSHOP_HERO_URL = "https://cf.bstatic.com/xdata/images/hotel/max1024x768/159126715.jpg?k=6426e6963a4cadca3a6349d96c73b906a482e0188443c8f57d9dd904a93565a1&o=";
