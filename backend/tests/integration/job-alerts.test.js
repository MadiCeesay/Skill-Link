import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from '../helpers/mongo-memory.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase, ensureIndexes } from '../../src/config/database.js';
import { User } from '../../src/modules/users/user.model.js';
import { WorkerProfile } from '../../src/modules/workers/worker.model.js';
import { Category } from '../../src/modules/catalog/category.model.js';
import { Service } from '../../src/modules/catalog/service.model.js';
import { MediaAsset } from '../../src/modules/media/media.model.js';
import { Verification } from '../../src/modules/verifications/verification.model.js';
import { JobRequest } from '../../src/modules/jobRequests/job.model.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';
import { PushSubscription } from '../../src/modules/push/push.model.js';
import { FakeMediaProvider } from '../helpers/fake-media.provider.js';

let mongo, app, push, customer, plumber, farPlumber, electrician, unverified, admin, plumbing, electrical;
const settle = () => new Promise((r) => setTimeout(r, 80));
const api = (method, path, actor) => {
  const r = request(app)[method]('/api' + path);
  return actor ? r.set('Authorization', 'Bearer ' + actor.token) : r;
};
async function person(role, i) {
  const user = await User.create({ firstName: role + i, lastName: 'Alert', email: 'alert-' + i + '@example.test', phoneNumber: '+220720000' + i, password: 'Test-password123', role });
  const r = await api('post', '/auth/login').send({ email: user.email, password: 'Test-password123' });
  return { id: user.id, token: r.body.data.accessToken };
}
async function workerProfile(actor, service, area, approved = true) {
  await WorkerProfile.create({
    user: actor.id, professionTitle: 'Professional', bio: 'Reliable local repairs and installations for homes in the area.',
    services: [service._id], serviceAreas: [{ name: area, country: 'GM' }], serviceRadiusKm: 25, profileVisibility: 'PUBLIC',
    pricing: [{ service: service._id, type: 'FIXED', amountBututs: 50000 }],
  });
  if (approved) {
    const asset = await MediaAsset.create({ owner: actor.id, purpose: 'IDENTITY_DOCUMENT', provider: 'fake', storageKey: 'id/' + actor.id, resourceType: 'image', format: 'png', deliveryType: 'authenticated', mimeType: 'image/png', bytes: 100 });
    await Verification.create({ worker: actor.id, identityDocument: asset._id, status: 'APPROVED', reviewedAt: new Date(), reviewedBy: admin.id });
  }
}
const postJob = (service = plumbing, area = 'Bakau') => api('post', '/job-requests', customer).send({
  service: String(service._id), title: 'Fix a leaking kitchen tap',
  description: 'My kitchen tap keeps dripping after it is closed and needs repair.',
  serviceArea: { name: area, country: 'GM' }, budget: { type: 'OPEN_TO_QUOTES' },
});

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: mongo.getUri(), JWT_ACCESS_SECRET: 'alerts-access-test-secret-not-production-1', JWT_REFRESH_SECRET: 'alerts-refresh-test-secret-not-production-2', FRONTEND_ORIGIN: 'http://localhost:5173' });
  push = { available: true, publicKey: 'test-public-key', sendTo: vi.fn(async () => ({ sent: 1 })), subscribe: vi.fn(async () => ({ subscribed: true })), unsubscribe: vi.fn(async () => ({ subscribed: false })) };
  app = createApp(config, { mediaProvider: new FakeMediaProvider(), pushService: push, authLimit: 10000, globalLimit: 10000, marketWriteLimit: 10000 });
  await connectDatabase(config.MONGODB_URI); await ensureIndexes();
  admin = await person('ADMIN', 1); customer = await person('CUSTOMER', 2); plumber = await person('WORKER', 3);
  farPlumber = await person('WORKER', 4); electrician = await person('WORKER', 5); unverified = await person('WORKER', 6);
  const home = await Category.create({ name: 'Home', nameKey: 'home', slug: 'home' });
  plumbing = await Service.create({ category: home._id, name: 'Plumbing', nameKey: 'plumbing', slug: 'plumbing' });
  electrical = await Service.create({ category: home._id, name: 'Electrician', nameKey: 'electrician', slug: 'electrician' });
  await workerProfile(plumber, plumbing, 'Bakau');
  await workerProfile(farPlumber, plumbing, 'Basse');
  await workerProfile(electrician, electrical, 'Bakau');
  await workerProfile(unverified, plumbing, 'Bakau', false);
});
beforeEach(async () => { await Promise.all([JobRequest.deleteMany({}), Notification.deleteMany({})]); push.sendTo.mockClear(); });
afterAll(async () => { await disconnectDatabase(); await mongo?.stop(); });

describe('new job alerts', () => {
  it('alerts only verified workers who offer the service in that area, with a push to their phone', async () => {
    const r = await postJob();
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const alerts = await Notification.find({ type: 'NEW_MATCHING_JOB' }).lean();
    expect(alerts.map((n) => String(n.recipient))).toEqual([plumber.id]);
    expect(alerts[0]).toMatchObject({ title: 'New job in your area', message: 'A customer posted a plumbing job in Bakau: Fix a leaking kitchen tap' });
    await settle();
    expect(push.sendTo).toHaveBeenCalledWith(alerts[0].recipient, expect.objectContaining({
      title: 'New job in your area', url: '/work/opportunities/' + r.body.data.jobRequest.id,
    }));
  });
  it('shows the alert on the worker notifications page with its own text', async () => {
    await postJob();
    const r = await api('get', '/notifications/me?page=1&limit=10', plumber);
    expect(r.body.data.notifications[0]).toMatchObject({ type: 'NEW_MATCHING_JOB', message: expect.stringContaining('plumbing job in Bakau') });
  });
  it('does not alert anyone when no worker matches', async () => {
    await postJob(electrical, 'Farafenni');
    expect(await Notification.countDocuments({ type: 'NEW_MATCHING_JOB' })).toBe(0);
  });
});

describe('push subscriptions', () => {
  it('reports the public key and lets a signed-in user subscribe', async () => {
    expect((await api('get', '/push/public-key')).body.data).toEqual({ available: true, publicKey: 'test-public-key' });
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BExamplePublicKey123', auth: 'authsecret12' } };
    expect((await api('post', '/push/subscriptions').send(sub)).status).toBe(401);
    expect((await api('post', '/push/subscriptions', plumber).send(sub)).status).toBe(201);
    expect(push.subscribe).toHaveBeenCalled();
    expect((await api('post', '/push/subscriptions', plumber).send({ ...sub, endpoint: 'http://insecure.example/x' })).status).toBe(400);
  });
  it('stores subscriptions per device without duplicates', async () => {
    const { pushService } = await import('../../src/modules/push/push.service.js');
    const real = pushService({});
    const sub = { endpoint: 'https://push.example/device-1', keys: { p256dh: 'BExamplePublicKey123', auth: 'authsecret12' } };
    await real.subscribe(plumber.id, sub, 'iPhone');
    await real.subscribe(plumber.id, sub, 'iPhone');
    expect(await PushSubscription.countDocuments({ endpoint: sub.endpoint })).toBe(1);
  });
});
