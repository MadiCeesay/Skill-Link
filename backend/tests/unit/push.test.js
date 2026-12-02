import { describe, it, expect, vi } from 'vitest';
import { notificationPath } from '../../src/modules/notifications/notification.service.js';

vi.mock('../../src/modules/push/push.model.js', () => {
  const rows = [];
  return {
    PushSubscription: {
      rows,
      find: () => ({ lean: async () => rows.filter((r) => r.user === 'u1') }),
      deleteOne: vi.fn(async ({ _id }) => { const i = rows.findIndex((r) => r._id === _id); if (i >= 0) rows.splice(i, 1); }),
      findOneAndUpdate: vi.fn(async () => ({})),
    },
  };
});
const { PushSubscription } = await import('../../src/modules/push/push.model.js');
const { pushService } = await import('../../src/modules/push/push.service.js');

describe('push notifications', () => {
  it('is switched off without VAPID keys', async () => {
    const push = pushService({});
    expect(push.available).toBe(false);
    expect(push.publicKey).toBeNull();
    expect(await push.sendTo('u1', { title: 'x' })).toEqual({ sent: 0 });
  });
  it('sends to every device and removes dead ones', async () => {
    PushSubscription.rows.push(
      { _id: 'a', user: 'u1', endpoint: 'https://push.example/a', keys: { p256dh: 'k', auth: 'a' } },
      { _id: 'b', user: 'u1', endpoint: 'https://push.example/b', keys: { p256dh: 'k', auth: 'a' } },
    );
    const sender = {
      setVapidDetails: vi.fn(),
      sendNotification: vi.fn(async (sub) => { if (sub.endpoint.endsWith('/b')) throw Object.assign(new Error('gone'), { statusCode: 410 }); }),
    };
    const push = pushService({ publicKey: 'pub', privateKey: 'priv', sender });
    expect(sender.setVapidDetails).toHaveBeenCalledWith('mailto:support@skilllink.gm', 'pub', 'priv');
    const result = await push.sendTo('u1', { title: 'New job in your area', body: 'Plumbing in Bakau', url: '/work/opportunities/1' });
    expect(result).toEqual({ sent: 1 });
    expect(JSON.parse(sender.sendNotification.mock.calls[0][1])).toMatchObject({ title: 'New job in your area', url: '/work/opportunities/1' });
    expect(PushSubscription.rows.map((r) => r._id)).toEqual(['a']);
  });
  it('opens the right page for each notification', () => {
    expect(notificationPath({ relatedResourceType: 'JobRequest', relatedResourceId: 'j1' }, 'WORKER')).toBe('/work/opportunities/j1');
    expect(notificationPath({ relatedResourceType: 'Booking', relatedResourceId: 'b1' }, 'CUSTOMER')).toBe('/app/bookings/b1');
    expect(notificationPath({ relatedResourceType: 'DirectProposal', relatedResourceId: 'p1' }, 'WORKER')).toBe('/work/proposals');
    expect(notificationPath({ relatedResourceType: 'Other', relatedResourceId: 'x' }, 'CUSTOMER')).toBe('/app/notifications');
  });
});
