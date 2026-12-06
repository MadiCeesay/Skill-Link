import {
  notificationService,
  notifying,
} from './modules/notifications/notification.service.js';
import { notificationRoutes } from './modules/notifications/notification.routes.js';
import { DisabledEmailProvider } from './providers/email/disabled.provider.js';
import { operationsService } from './modules/admin/operations.service.js';
import { operationsRoutes } from './modules/admin/operations.routes.js';
import { lifecycleService } from './modules/bookings/lifecycle.service.js';
import { lifecycleRoutes } from './modules/bookings/lifecycle.routes.js';
import { paymentRoutes } from './modules/payments/payment.routes.js';
import { paymentService } from './modules/payments/payment.service.js';
import { MockPaymentProvider } from './providers/payments/mock.provider.js';
import { ModemPayProvider } from './providers/payments/modempay.provider.js';
import { SmsToProvider, DisabledSmsProvider } from './providers/sms/smsto.provider.js';
import { TwilioVerifyProvider } from './providers/verify/twilio-verify.provider.js';
import { pushService } from './modules/push/push.service.js';
import { pushRoutes } from './modules/push/push.routes.js';
import { conversationService } from './modules/conversations/conversation.service.js';
import { conversationRoutes } from './modules/conversations/conversation.routes.js';
import { availabilityRoutes } from './modules/availability/availability.routes.js';
import { availabilityService } from './modules/availability/availability.service.js';
import { bookingRoutes } from './modules/bookings/booking.routes.js';
import { bookingService } from './modules/bookings/booking.service.js';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { authService } from './modules/auth/auth.service.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { ApiError } from './utils/ApiError.js';
import { success } from './utils/response.js';
import { authenticate } from './middleware/authenticate.js';
import { catalogRoutes } from './modules/catalog/catalog.routes.js';
import { workerRoutes } from './modules/workers/worker.routes.js';
import { workerService } from './modules/workers/worker.service.js';
import { mediaRoutes } from './modules/media/media.routes.js';
import { mediaService } from './modules/media/media.service.js';
import { verificationRoutes } from './modules/verifications/verification.routes.js';
import { verificationService } from './modules/verifications/verification.service.js';
import { CloudinaryMediaProvider } from './providers/media/cloudinary.provider.js';
import { UnavailableMediaProvider } from './providers/media/unavailable.provider.js';
import { discoveryRoutes } from './modules/discovery/discovery.routes.js';
import { discoveryService } from './modules/discovery/discovery.service.js';
import { matchingService } from './modules/matching/matching.service.js';
import { jobRoutes } from './modules/jobRequests/job.routes.js';
import { jobService } from './modules/jobRequests/job.service.js';
import { quoteRoutes } from './modules/quotes/quote.routes.js';
import { quoteService } from './modules/quotes/quote.service.js';
import { GeminiProvider, UnavailableAiProvider } from './providers/ai/gemini.provider.js';
import { jobAssistantService } from './modules/assistant/job-assistant.service.js';
import { assistantRoutes } from './modules/assistant/job-assistant.routes.js';
import { ElevenLabsTranscriber, UnavailableTranscriber } from './providers/ai/elevenlabs.provider.js';
export function createApp(config, options = {}) {
  const app = express();
  app.set('env', config.NODE_ENV);
  app.disable('x-powered-by');
  if (config.TRUST_PROXY_HOPS > 0)
    app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || origin === config.FRONTEND_ORIGIN)
          return callback(null, true);
        callback(
          new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Origin is not allowed'),
        );
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      exposedHeaders: ['Retry-After', 'RateLimit', 'RateLimit-Policy', 'X-SkillLink-Rate-Limit'],
    }),
  );
  if (config.NODE_ENV === 'development')
    app.use(
      morgan(':method :url :status :response-time ms', {
        skip: (req) => req.url.includes('?'),
      }),
    );
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: options.globalLimit ?? 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler(_req, res, _next, settings) {
        res.set('X-SkillLink-Rate-Limit', 'global');
        res.status(settings.statusCode).json(settings.message);
      },
      message: {
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many requests' },
      },
    }),
  );
  // Modem Pay webhooks need the exact raw body to check the signature, so this route
  // is registered before the JSON parser. The service is attached further down.
  app.post('/api/payments/modempay/webhook', express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
    await app.locals.payments.handleWebhook(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '', req.get('x-modem-signature'));
    success(res, { received: true });
  });
  app.use(express.json({ limit: '16kb' }));
  app.get('/api/health', (_req, res) => success(res, { status: 'ok' }));
  app.get('/api/ready', (_req, res) => {
    if (mongoose.connection.readyState !== 1)
      return res
        .status(503)
        .json({
          success: false,
          error: { code: 'NOT_READY', message: 'Service is not ready' },
        });
    return success(res, { status: 'ready' });
  });
  const provider =
    options.mediaProvider ??
    (config.MEDIA_PROVIDER === 'cloudinary'
      ? new CloudinaryMediaProvider(config)
      : new UnavailableMediaProvider());
  const media = mediaService(provider);
  const matching = matchingService(config.DISCOVERY_MAX_RADIUS_KM ?? 200);
  if (config.SMS_PROVIDER === 'smsto' && !config.SMSTO_API_KEY && !options.smsProvider)
    throw new Error('SMS_PROVIDER=smsto needs SMSTO_API_KEY');
  const smsProvider = options.smsProvider ?? (config.SMS_PROVIDER === 'smsto'
    ? new SmsToProvider({ apiKey: config.SMSTO_API_KEY, senderId: config.SMSTO_SENDER_ID })
    : new DisabledSmsProvider());
  // Sign-in codes: Twilio Verify (SMS and WhatsApp), or the SMS provider used for alerts.
  const verifyProvider = options.verifyProvider ?? (config.PHONE_CODE_PROVIDER === 'twilio'
    ? new TwilioVerifyProvider({ accountSid: config.TWILIO_ACCOUNT_SID, authToken: config.TWILIO_AUTH_TOKEN, serviceSid: config.TWILIO_VERIFY_SERVICE_SID })
    : null);
  const auth = authService(config, { sms: smsProvider, verify: verifyProvider });
  const protect = authenticate(auth);
  const push = options.pushService ?? pushService({
    publicKey: config.VAPID_PUBLIC_KEY, privateKey: config.VAPID_PRIVATE_KEY, subject: config.VAPID_SUBJECT,
  });
  const notifications = notificationService(
    options.emailProvider ?? new DisabledEmailProvider(),
    smsProvider,
    config.FRONTEND_ORIGIN,
    push,
  );
  app.use('/api', pushRoutes(protect, push));
  const effects = (service, names) => notifying(service, names, notifications);
  app.use('/api', notificationRoutes(protect, notifications));
  app.use('/api', operationsRoutes(protect, operationsService(), options));
  const quotes = effects(quoteService(matching, media), [
    'submit',
    'change',
    'accept',
  ]);
  app.use(
    '/api',
    lifecycleRoutes(
      protect,
      effects(lifecycleService(media), [
        'start',
        'complete',
        'confirm',
        'dispute',
        'resolve',
        'review',
        'moderate',
      ]),
      options,
    ),
  );
  if (config.PAYMENT_PROVIDER === 'modempay' && !config.MODEMPAY_SECRET_KEY && !options.paymentProvider)
    throw new Error('PAYMENT_PROVIDER=modempay needs MODEMPAY_SECRET_KEY');
  if (config.PAYMENT_PROVIDER === 'modempay' && /^pk_/.test(config.MODEMPAY_SECRET_KEY || '') && !options.paymentProvider)
    throw new Error('PAYMENT_PROVIDER=modempay: MODEMPAY_SECRET_KEY is the public key (pk_...). Use the secret key (sk_test_...).');
  const paymentProvider = options.paymentProvider ?? (config.PAYMENT_PROVIDER === 'modempay'
    ? new ModemPayProvider({
        secretKey: config.MODEMPAY_SECRET_KEY,
        webhookSecret: config.MODEMPAY_WEBHOOK_SECRET,
        amountUnit: config.MODEMPAY_AMOUNT_UNIT,
        frontendOrigin: config.FRONTEND_ORIGIN,
        callbackUrl: config.PUBLIC_API_URL ? config.PUBLIC_API_URL.replace(/\/$/, '') + '/api/payments/modempay/webhook' : undefined,
      })
    : new MockPaymentProvider());
  const payments = effects(
    paymentService(config, paymentProvider),
    ['checkout', 'verifyProviderPayment', 'handleWebhook'],
  );
  app.locals.payments = payments;
  app.use('/api', paymentRoutes(protect, payments, options));
  // Voice-note transcripts: switched off unless ELEVENLABS_API_KEY is set.
  const transcriber = options.transcriber ?? (config.ELEVENLABS_API_KEY
    ? new ElevenLabsTranscriber({ apiKey: config.ELEVENLABS_API_KEY, model: config.ELEVENLABS_MODEL })
    : new UnavailableTranscriber());
  const conversations = effects(conversationService(media, bookingService(config, matching, media), {
    transcriber,
    // Looked up at call time: the Socket.IO server replaces app.locals.publish after startup.
    publish: (...args) => app.locals.publish(...args),
    fetchImpl: options.mediaFetch,
    background: options.transcribeInBackground,
  }), ['send']);
  app.locals.services = { auth, conversations };
  app.locals.publish = async () => {};
  app.use(
    '/api',
    conversationRoutes(
      protect,
      conversations,
      (...args) => app.locals.publish(...args),
      options,
    ),
  );
  app.use('/api', availabilityRoutes(protect, availabilityService()));
  app.use(
    '/api',
    bookingRoutes(
      protect,
      effects(bookingService(config, matching, media), [
        'fromQuote',
        'propose',
        'decide',
        'sendQuote',
        'acceptQuote',
        'cancel',
      ]),
      options,
    ),
  );
  app.use('/api', discoveryRoutes(discoveryService(media), config));
  app.use(
    '/api',
    jobRoutes(
      protect,
      effects(jobService(media, matching), ['create', 'cancel']),
      quotes,
      options,
    ),
  );
  app.use('/api', quoteRoutes(protect, quotes, options));
  // AI job assistant: switched off unless GEMINI_API_KEY is set.
  const ai = options.aiProvider ?? (config.GEMINI_API_KEY
    ? new GeminiProvider({ apiKey: config.GEMINI_API_KEY, model: config.GEMINI_MODEL, thinkingLevel: config.GEMINI_THINKING })
    : new UnavailableAiProvider());
  app.use('/api', assistantRoutes(protect, jobAssistantService(ai, media, options.mediaFetch), options));
  app.use('/api/auth', authRoutes(auth, options));
  app.use('/api', catalogRoutes(protect));
  app.use('/api', workerRoutes(protect, workerService(media)));
  app.use('/api/media', mediaRoutes(protect, media, options));
  app.use(
    '/api',
    verificationRoutes(
      protect,
      effects(verificationService(media), ['review']),
    ),
  );
  app.use((_req, _res, next) =>
    next(new ApiError(404, 'NOT_FOUND', 'Route not found')),
  );
  app.use(errorHandler);
  return app;
}
