# Installable app and push notifications

SkillLink is a Progressive Web App: it can be added to a phone's home screen, opens full
screen with its own icon, and can show notifications even when it is closed.

## Pieces
- `frontend/public/manifest.webmanifest` and `public/icons/*` — name, icon, colours, full screen.
- `frontend/public/sw.js` — service worker: shows pushes, opens the right page on tap. No page caching.
- `frontend/src/api/push.js` and `components/PushCard.jsx` — "Turn on notifications" on the
  dashboard and My account. iPhones are first asked to add SkillLink to the Home Screen.
- `backend/src/modules/push/*` — stores each device's subscription; sends with `web-push` (VAPID).

## Switching it on
1. `node scripts/generate-vapid-keys.mjs` once.
2. Put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` in `backend/.env` and on Render.
   Use the same keys everywhere; new keys mean everyone must allow notifications again.

## What is pushed
Every new in-app notification (offers, bookings, payments, messages, reviews) plus
**"New job in your area"**: when a customer posts a job, every verified worker whose
service and service area match it (up to 100) is notified, by push and, when SMS is on, by SMS.
Tapping a notification opens the job, booking or conversation.

## Devices
- Android (Chrome, Samsung Internet, Firefox) and desktop browsers: works in the browser.
- iPhone/iPad (iOS 16.4+): only after **Share → Add to Home Screen** and opening from the icon.

Delivery runs in the background; failures never affect the action. Dead subscriptions are removed.
