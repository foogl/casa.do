// Live-Aktualisierung über Server-Sent Events: Wenn jemand etwas ändert,
// laden die anderen Geräte den betroffenen Bereich neu.
const clients = new Set();

export function broadcast(topic, by = null) {
  const msg = `data: ${JSON.stringify({ topic, by, at: Date.now() })}\n\n`;
  for (const c of clients) {
    try { c.write(msg); } catch { clients.delete(c); }
  }
}

export default async function liveRoutes(app) {
  app.get('/api/live', async (req, reply) => {
    if (!req.auth) return reply.code(401).send({ error: 'Nicht angemeldet' });
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 5000\n\n');
    clients.add(res);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* weg */ } }, 25_000);
    req.raw.on('close', () => { clearInterval(ping); clients.delete(res); });
  });
}
