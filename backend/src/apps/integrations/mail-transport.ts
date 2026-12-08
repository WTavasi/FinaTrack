/** Where rendered email goes. Development: Mailpit. Later: a provider, through the egress proxy. */
export interface MailTransport {
  send(mail: RenderedMail): Promise<void>;
}

export interface RenderedMail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export const SEND_TIMEOUT_MS = 2500;

const LOCAL_MAILPIT = /^http:\/\/(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}:\d{2,5}$/;

/**
 * ADR-0026: development only. Mailpit catches every message and shows it at
 * http://127.0.0.1:8025; nothing leaves the machine. Its address must be on a private range.
 */
export class MailpitTransport implements MailTransport {
  constructor(
    private readonly baseUrl: string,
    private readonly from: string,
  ) {
    if (!LOCAL_MAILPIT.test(baseUrl)) throw new Error('MAILPIT_URL must be a private-range http address');
  }

  async send(mail: RenderedMail): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/v1/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ From: { Email: this.from, Name: 'FinaTrack' }, To: [{ Email: mail.to }], Subject: mail.subject, Text: mail.text }),
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`mail_transport_status_${response.status}`);
  }
}
