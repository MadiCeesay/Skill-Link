// Creates the key pair SkillLink uses to send push notifications.
// Run once: node scripts/generate-vapid-keys.mjs
// Put both lines in backend/.env AND in Render -> Environment. Keep the private key secret.
import webpush from 'web-push';
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log('VAPID_PUBLIC_KEY=' + publicKey);
console.log('VAPID_PRIVATE_KEY=' + privateKey);
console.log('VAPID_SUBJECT=mailto:your-email@example.com');
console.log('\nUse the same keys everywhere: changing them later means everyone must allow notifications again.');
