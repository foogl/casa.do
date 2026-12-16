// Nur für den Emulator-Test: VAPID-Schlüssel erzeugen und eine Nachricht so verschicken wie server/src/push.js
import fs from 'node:fs';
import * as webpush from 'web-push';

const [cmd, file] = process.argv.slice(2);
if (cmd === 'keys') console.log(JSON.stringify(webpush.generateVAPIDKeys()));
else {
  const k = JSON.parse(fs.readFileSync('keys.json', 'utf8'));
  const { subscription, device } = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log('Gerät:', device, '· Dienst:', new URL(subscription.endpoint).host);
  const r = await webpush.sendNotification(subscription, JSON.stringify({ title: 'Neue Aufgabe für dich: Müll rausbringen', body: 'Von Anna · fällig Donnerstag', url: '/aufgaben?aufgabe=c1', tag: 'chore-c1' }), {
    TTL: 600, urgency: 'high', timeout: 10_000,
    vapidDetails: { subject: 'https://github.com/foogl/casadu', publicKey: k.publicKey, privateKey: k.privateKey },
  });
  console.log('Versand:', r.statusCode);
}
