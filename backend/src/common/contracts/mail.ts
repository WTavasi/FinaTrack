import { z } from 'zod';

// ADR-0026: the emails identity may ask integrations to send. Integrations renders the text;
// identity sends only these fields, encrypted in queue.mail_outbox.

const to = z.email().max(254);
const name = z.string().min(1).max(60);

export const mailMessage = z.discriminatedUnion('template', [
  z.strictObject({ template: z.literal('signup-code'), to, name, code: z.string().regex(/^\d{6}$/) }),
  // Sent instead of a code when the address already has an account (no enumeration, §5.7).
  z.strictObject({ template: z.literal('account-exists'), to }),
  z.strictObject({ template: z.literal('new-device'), to, name, deviceName: name }),
  z.strictObject({ template: z.literal('sign-in-locked'), to, name }),
  // DESIGN.md §5.4: the account email is told whenever a device or a factor changes.
  z.strictObject({ template: z.literal('device-removed'), to, name, deviceName: name }),
  z.strictObject({ template: z.literal('recovery-codes-changed'), to, name }),
  // DESIGN.md §5.5 and ADR-0027: a code for the forgotten-password path, and the notice that
  // recovery was used. Nothing is sent for an address with no account.
  z.strictObject({ template: z.literal('recovery-code'), to, name, code: z.string().regex(/^\d{6}$/) }),
  z.strictObject({
    template: z.literal('recovery-used'),
    to,
    name,
    deviceName: name,
    method: z.enum(['recovery-code', 'email', 'device']),
  }),
]);

export type MailMessage = z.infer<typeof mailMessage>;
