// Twilio Verify: sends sign-in codes by SMS or WhatsApp and checks them.
// Twilio creates the code, so SkillLink never sees it. See backend/docs/phone-signin.md.
const VERIFY_API = 'https://verify.twilio.com/v2/Services/';

export class TwilioVerifyProvider {
  name = 'twilio';
  channels = ['sms', 'whatsapp'];

  constructor({ accountSid, authToken, serviceSid, fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
    if (!accountSid || !authToken || !serviceSid) throw new Error('Twilio Verify needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SERVICE_SID');
    this.base = VERIFY_API + encodeURIComponent(serviceSid);
    this.auth = 'Basic ' + Buffer.from(accountSid + ':' + authToken).toString('base64');
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async post(path, fields) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetch(this.base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: this.auth },
        body: new URLSearchParams(fields).toString(),
        signal: controller.signal,
      });
      const body = await response.json().catch(() => null);
      return { status: response.status, body };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Sends a code. Twilio falls back from WhatsApp to SMS when WhatsApp can't deliver. */
  async start(to, channel) {
    const { status, body } = await this.post('/Verifications', { To: to, Channel: channel });
    if (status >= 300) throw new Error('HTTP ' + status + ' ' + (body?.code ?? '') + ' ' + String(body?.message || '').slice(0, 160));
    return { channel: body?.channel || channel };
  }

  /** Returns 'approved', 'wrong' or 'expired'. */
  async check(to, code) {
    const { status, body } = await this.post('/VerificationCheck', { To: to, Code: code });
    if (status === 404) return 'expired';
    if (status >= 300) {
      // 60202: too many attempts for this code.
      if (body?.code === 60202) return 'expired';
      throw new Error('HTTP ' + status + ' ' + (body?.code ?? '') + ' ' + String(body?.message || '').slice(0, 160));
    }
    return body?.status === 'approved' ? 'approved' : 'wrong';
  }
}
