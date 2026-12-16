// Cloudflare Worker: Weiterleitung für den Alexa-Skill.
// Wofür: Vertraut Amazon dem Zertifikat deiner eigenen Domain nicht, trägst du in der Alexa Developer Console
// stattdessen die workers.dev-Adresse dieses Workers als Endpoint ein. casadu prüft Amazons Signatur weiterhin selbst,
// deshalb werden Inhalt und Kopfzeilen unverändert durchgereicht.
const TARGET = 'https://casadu.example.org/alexa'; // ← deine casadu-Adresse

export default {
  async fetch(request) {
    if (request.method !== 'POST') return new Response('Not found', { status: 404 });
    return fetch(new Request(TARGET, request));
  },
};
