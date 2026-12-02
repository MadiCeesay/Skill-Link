import webpush from 'web-push';
import { PushSubscription } from './push.model.js';

// Web Push (installable app / browser notifications). Disabled unless VAPID keys are set.
export function pushService({ publicKey, privateKey, subject, sender = webpush } = {}) {
  const available = Boolean(publicKey && privateKey);
  if (available) sender.setVapidDetails(subject || 'mailto:support@skilllink.gm', publicKey, privateKey);
  return {
    available,
    publicKey: available ? publicKey : null,
    async subscribe(user, input, userAgent) {
      await PushSubscription.findOneAndUpdate(
        { endpoint: input.endpoint },
        { $set: { user, keys: input.keys, userAgent: userAgent?.slice(0, 300) } },
        { upsert: true, new: true },
      );
      return { subscribed: true };
    },
    async unsubscribe(user, endpoint) {
      await PushSubscription.deleteOne({ user, endpoint });
      return { subscribed: false };
    },
    // Sends to every device of the user. Dead subscriptions (404/410) are removed.
    async sendTo(user, payload) {
      if (!available) return { sent: 0 };
      const subs = await PushSubscription.find({ user }).lean();
      let sent = 0;
      await Promise.all(subs.map(async (s) => {
        try {
          await sender.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), { TTL: 60 * 60 * 24 });
          sent += 1;
        } catch (error) {
          if (error.statusCode === 404 || error.statusCode === 410) await PushSubscription.deleteOne({ _id: s._id });
          else console.warn('[push] not sent: ' + (error.statusCode || '') + ' ' + String(error.body || error.message).slice(0, 120));
        }
      }));
      return { sent };
    },
  };
}
