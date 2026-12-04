// Prints a fresh VAPID key pair for auto-capture's phone notifications.
//
//   node scripts/vapid-keys.mjs
//
// Paste both into Netlify's environment (see .env.example). Generate once: a
// new pair silently orphans every device already subscribed, and each person
// would have to switch notifications off and on again.
import { generateVapidKeys } from '../netlify/lib/webpush.mjs';

const k = generateVapidKeys();
console.log('VAPID_PUBLIC_KEY=' + k.publicKey);
console.log('VAPID_PRIVATE_KEY=' + k.privateKey);
