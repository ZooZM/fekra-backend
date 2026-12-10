// inbox/lead-follow-up.constants.ts
// The dashboard follow-up: a person sends it, one chat at a time, with Meta's HUMAN_AGENT tag.

const HOUR_MS = 60 * 60 * 1000;

/** Before this the n8n recovery job follows up automatically (inside Meta's 24-hour window). */
export const FOLLOW_UP_AFTER_MS = 24 * HOUR_MS;

/**
 * HUMAN_AGENT is valid for 7 days after the customer's last message. One hour is kept, so a
 * send started at the end of the list window does not reach Meta too late.
 */
export const HUMAN_AGENT_WINDOW_MS = 7 * 24 * HOUR_MS - HOUR_MS;

/**
 * Suggestions the dashboard shows; the agent may edit one before sending. A fixed list for testing:
 * it will move to per-client settings.
 */
export const FOLLOW_UP_MESSAGES = [
  'Hi! Just checking in: do you still need help with your request?',
  'Hello again! Is there anything else you would like to know before you decide?',
  'Hi, we are still here if you have any questions. Would you like us to continue?',
  'مرحباً! حابين نطمن، لسه محتاج مساعدة في طلبك؟',
] as const;
