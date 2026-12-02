import { Router } from 'express';
import { z } from 'zod';
import { success } from '../../utils/response.js';
import { ApiError } from '../../utils/ApiError.js';

const subscription = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'Push endpoint must use HTTPS'),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
}).strict();

export function pushRoutes(protect, push) {
  const r = Router();
  r.get('/push/public-key', (q, s) => success(s, { available: push.available, publicKey: push.publicKey }));
  r.post('/push/subscriptions', protect, async (q, s) => {
    if (!push.available) throw new ApiError(503, 'PUSH_UNAVAILABLE', 'Notifications are not switched on');
    const parsed = subscription.safeParse(q.body);
    if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid push subscription');
    success(s, await push.subscribe(q.auth.user._id, parsed.data, q.get('user-agent')), 201);
  });
  r.delete('/push/subscriptions', protect, async (q, s) => {
    const endpoint = z.string().url().max(1000).safeParse(q.body?.endpoint);
    if (!endpoint.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid push subscription');
    success(s, await push.unsubscribe(q.auth.user._id, endpoint.data));
  });
  return r;
}
