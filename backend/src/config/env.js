import 'dotenv/config';
import { z } from 'zod';
const optionalCredential = z.preprocess(v => v === '' ? undefined : v, z.string().min(1).max(256).optional());
const duration = z.string().regex(/^[1-9]\d*(s|m|h|d)$/);
export function seconds(value) {
  const units = { s: 1, m: 60, h: 3600, d: 86400 };
  return Number(value.slice(0, -1)) * units[value.at(-1)];
}
export function loadConfig(input = process.env) {
  const schema = z.object({
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    EMAIL_PROVIDER: z.literal('disabled').default('disabled'),
    COMMISSION_BASIS_POINTS: z.coerce.number().int().min(0).max(10000).default(1000),
    BOOKING_RESERVATION_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    DISCOVERY_DEFAULT_RADIUS_KM: z.coerce.number().int().min(1).max(500).default(25),
    DISCOVERY_MAX_RADIUS_KM: z.coerce.number().int().min(1).max(500).default(200),
    MEDIA_PROVIDER: z.enum(['disabled', 'cloudinary']).default('disabled'),
    CLOUDINARY_CLOUD_NAME: optionalCredential,
    CLOUDINARY_API_KEY: optionalCredential,
    CLOUDINARY_API_SECRET: optionalCredential,
    // Push notifications (installable app). Generate with: node scripts/generate-vapid-keys.mjs
    VAPID_PUBLIC_KEY: optionalCredential,
    VAPID_PRIVATE_KEY: optionalCredential,
    VAPID_SUBJECT: z.preprocess(v => v === '' ? undefined : v, z.string().max(200).optional()),
    // SMS alerts for important events (offers, bookings, completion). 'disabled' sends none.
    SMS_PROVIDER: z.enum(['disabled', 'smsto']).default('disabled'),
    SMSTO_API_KEY: optionalCredential,
    SMSTO_SENDER_ID: z.preprocess(v => v === '' ? undefined : v, z.string().max(11).optional()),
    // Phone sign-in codes. 'sms' uses SMS_PROVIDER above (SMS only); 'twilio' uses Twilio Verify
    // for both SMS and WhatsApp codes.
    PHONE_CODE_PROVIDER: z.enum(['sms', 'twilio']).default('sms'),
    TWILIO_ACCOUNT_SID: optionalCredential,
    TWILIO_AUTH_TOKEN: optionalCredential,
    TWILIO_VERIFY_SERVICE_SID: optionalCredential,
    // Demo numbers (comma-separated, +220...) that get their code on screen when no SMS
    // provider is set, even in production. Every other number is refused.
    PHONE_DEMO_NUMBERS: z.preprocess(v => v === '' ? undefined : v, z.string().max(2000).optional()),
    // Payments: 'mock' records a chosen result (demos, tests); 'modempay' uses Modem Pay checkout.
    PAYMENT_PROVIDER: z.enum(['mock', 'modempay']).default('mock'),
    MODEMPAY_SECRET_KEY: optionalCredential,
    MODEMPAY_WEBHOOK_SECRET: optionalCredential,
    // How Modem Pay reads amounts: whole dalasi (GMD) or bututs.
    MODEMPAY_AMOUNT_UNIT: z.enum(['GMD', 'BUTUT']).default('GMD'),
    // Public address of this API, so Modem Pay can send webhooks (e.g. https://skilllink-api.onrender.com).
    PUBLIC_API_URL: z.preprocess(v => v === '' ? undefined : v, z.string().url().optional()),
    // Optional: switches on the AI job description assistant (Google Gemini).
    GEMINI_API_KEY: optionalCredential,
    // Optional: switches on automatic voice-note transcripts (ElevenLabs Scribe).
    ELEVENLABS_API_KEY: optionalCredential,
    ELEVENLABS_MODEL: z.string().regex(/^[a-z0-9][a-z0-9_.-]{2,63}(,[a-z0-9][a-z0-9_.-]{2,63}){0,3}$/).default('scribe_v2,scribe_v1'),
    // One model, or a comma-separated list where later models are backups when the first is busy.
    // How long Gemini 3 thinks before answering: low (fast, default), medium, high or off.
    GEMINI_THINKING: z.enum(['off', 'minimal', 'low', 'medium', 'high']).default('low'),
    GEMINI_MODEL: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,63}(,[a-z0-9][a-z0-9.-]{2,63}){0,3}$/).default('gemini-3.8-flash,gemini-3.5-flash-lite,gemini-3.5-flash'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES_IN: duration.default('15m'),
    JWT_REFRESH_EXPIRES_IN: duration.default('7d'),
    FRONTEND_ORIGIN: z.string().refine(v => {
      try { const url = new URL(v); return ['http:', 'https:'].includes(url.protocol) && url.origin === v; }
      catch { return false; }
    }, 'Use an exact HTTP(S) origin without a path or trailing slash'),
  });
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new Error('Invalid environment configuration: ' + [...new Set(parsed.error.issues.map(i => i.path.join('.')))].join(', '));
  const c = parsed.data;
  if (c.JWT_ACCESS_SECRET === c.JWT_REFRESH_SECRET) throw new Error('JWT secrets must be different');
  if (seconds(c.JWT_ACCESS_EXPIRES_IN) > 3600 || seconds(c.JWT_REFRESH_EXPIRES_IN) > 30 * 86400 || seconds(c.JWT_REFRESH_EXPIRES_IN) <= seconds(c.JWT_ACCESS_EXPIRES_IN)) {
    throw new Error('Access lifetime must be <= 1h; refresh lifetime must exceed access lifetime and be <= 30d');
  }
  if (c.NODE_ENV === 'production' && !c.FRONTEND_ORIGIN.startsWith('https://')) throw new Error('Production frontend origin must use HTTPS');
  const mediaCredentials = [c.CLOUDINARY_CLOUD_NAME, c.CLOUDINARY_API_KEY, c.CLOUDINARY_API_SECRET].filter(Boolean).length;
  if ((mediaCredentials > 0 && mediaCredentials !== 3) || (c.MEDIA_PROVIDER === 'cloudinary' && mediaCredentials !== 3)) throw new Error('Invalid environment configuration: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET');
  if (c.DISCOVERY_DEFAULT_RADIUS_KM > c.DISCOVERY_MAX_RADIUS_KM) throw new Error('Invalid environment configuration: DISCOVERY_DEFAULT_RADIUS_KM, DISCOVERY_MAX_RADIUS_KM');
  return Object.freeze(c);
}
