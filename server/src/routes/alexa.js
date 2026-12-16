// Alexa: Amazon ruft POST /alexa auf. Angenommen wird nur, was Amazon signiert hat und vom eingetragenen Skill kommt.
// Ein Alexa-Konto gehört nach der Verknüpfung (Einmal-Code aus den Einstellungen) zu genau einem Mitglied.
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one } from '../db.js';
import { blind, safeEqual } from '../crypto.js';
import { requireAdmin, requireBrowser, withInternalToken } from '../auth.js';
import { getSetting, setSetting } from '../settings.js';
import { verifyAlexaRequest, AlexaVerifyError } from '../alexa/verify.js';
import { interactionModel } from '../alexa/model.js';
import { learnedGroceries } from './shopping.js';
import { answer } from '../alexa/skill.js';

const CODE_MS = 10 * 60_000;
const codes = new Map(); // Mitglied → { code, until }; bewusst nur im Arbeitsspeicher
let wrong = { n: 0, reset: 0 };

const NOT_LINKED = 'Dieses Alexa-Konto ist noch nicht mit casadu verbunden. Öffne in casadu die Einstellungen, dann KI und Verbindungen, und erzeuge dort einen Alexa-Code. Sag danach: Verbinde mit Code, und die sechs Ziffern.';

/** Antwort im Alexa-Format. Ohne ask/elicit endet das Gespräch, außer der Skill wurde mit "öffne" gestartet. */
function speak({ say, ask, elicit, end, more }, body) {
  const open = !end && (!!ask || !!elicit || body.session?.new === false);
  const followUp = open && !ask && !elicit;
  // Im laufenden Gespräch direkt auf den nächsten Wert warten: Nach "Noch etwas?" reicht "Eier"
  const next = followUp && more;
  const fresh = next && { name: body.request.intent.name, confirmationStatus: 'NONE', slots: { [more]: { name: more, confirmationStatus: 'NONE' } } };
  return {
    version: '1.0',
    response: {
      outputSpeech: { type: 'PlainText', text: `${say}${followUp ? ' Noch etwas?' : ''}`.slice(0, 6000) },
      ...(open ? { reprompt: { outputSpeech: { type: 'PlainText', text: ask || (elicit ? say : 'Noch etwas?') } } } : {}),
      ...(elicit || next ? { directives: [{ type: 'Dialog.ElicitSlot', slotToElicit: elicit || more, updatedIntent: fresh || body.request.intent }] } : {}),
      shouldEndSession: !open,
    },
  };
}

async function link(spoken, account) {
  const now = Date.now();
  if (wrong.reset < now) wrong = { n: 0, reset: now + 15 * 60_000 };
  for (const [u, c] of codes) if (c.until < now) codes.delete(u);
  const code = String(spoken || '').replace(/\D/g, '');
  const hit = code.length === 6 && [...codes].find(([, c]) => safeEqual(c.code, code));
  if (!hit) {
    if (++wrong.n >= 10) codes.clear();
    return { say: 'Der Code stimmt nicht oder ist abgelaufen. Sag noch einmal: Verbinde mit Code, und dann die sechs Ziffern einzeln.', ask: 'Wie lautet der Code?' };
  }
  codes.delete(hit[0]);
  const u = await one('SELECT display_name FROM users WHERE id = $1 AND NOT disabled', [hit[0]]);
  if (!u) return { say: NOT_LINKED };
  await q('INSERT INTO alexa_links (user_id, account) VALUES ($1, $2) ON CONFLICT (account) DO UPDATE SET user_id = EXCLUDED.user_id, created_at = now(), last_used = NULL', [hit[0], account]);
  return { say: `Verbunden. Hallo ${u.display_name.split(' ')[0]}! Frag mich zum Beispiel: Was steht heute an?`, ask: 'Was kann ich tun?' };
}

export default async function alexaRoutes(app) {
  // Eigener Bereich: Die Signatur gilt für den unveränderten Rohtext
  app.register(async (pub) => {
    pub.removeAllContentTypeParsers();
    pub.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 128 * 1024 }, (req, body, done) => done(null, body));
    pub.post('/alexa', async (req, reply) => {
      const skillId = await getSetting('alexa_skill_id', null);
      if (!skillId) return reply.code(404).send({ error: 'Nicht gefunden' });
      let body;
      try { body = await verifyAlexaRequest(req.headers, req.body, skillId); } catch (e) {
        req.log.warn(`Alexa-Anfrage abgelehnt: ${e instanceof AlexaVerifyError ? e.message : 'Zertifikat nicht prüfbar'}`);
        return reply.code(400).send({ error: 'Ungültige Anfrage' });
      }
      if (!['LaunchRequest', 'IntentRequest'].includes(body.request.type)) return { version: '1.0', response: {} };
      try {
        const account = blind(body.context?.System?.user?.userId || body.session?.user?.userId);
        if (!account) return speak({ say: NOT_LINKED, end: true }, body);
        const name = body.request.intent?.name;
        if (name === 'LinkIntent') return speak(await link(body.request.intent.slots?.Code?.value, account), body);
        const l = await one('SELECT l.id, l.user_id FROM alexa_links l JOIN users u ON u.id = l.user_id WHERE l.account = $1 AND NOT u.disabled', [account]);
        if (!l) return speak(/Stop|Cancel|No/.test(name || '') ? { say: 'Okay.', end: true } : { say: NOT_LINKED, ask: 'Sag: Verbinde mit Code, und dann die sechs Ziffern.' }, body);
        await q('UPDATE alexa_links SET last_used = now() WHERE id = $1', [l.id]);
        return speak(await withInternalToken(l.user_id, (token) => answer(body.request, {
          api: async (method, url, data) => {
            const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...(data ? { 'content-type': 'application/json' } : {}) }, payload: data ? JSON.stringify(data) : undefined });
            if (r.statusCode >= 400) throw new Error(`${method} ${url.split('?')[0].replace(/[0-9a-f-]{36}/g, ':id')} → ${r.statusCode}`);
            return r.json();
          },
        })), body);
      } catch (e) {
        req.log.error(e);
        return speak({ say: 'Da ist in casadu etwas schiefgelaufen. Bitte versuch es noch einmal.', end: true }, body);
      }
    });
  });

  // ---- Einstellungen (nur im Browser angemeldet) ----
  app.get('/api/alexa', { preHandler: requireBrowser }, async (req) => {
    const skillId = await getSetting('alexa_skill_id', null);
    const links = (await q('SELECT id, created_at, last_used FROM alexa_links WHERE user_id = $1 ORDER BY created_at', [req.auth.user.id])).rows;
    return { ready: !!skillId, skillId: req.auth.user.role === 'admin' ? skillId || '' : undefined, links: links.map((l) => ({ id: l.id, createdAt: l.created_at, lastUsed: l.last_used })) };
  });

  app.put('/api/alexa', { preHandler: requireAdmin }, async (req, reply) => {
    const p = z.object({ skillId: z.string().trim().regex(/^(amzn1\.ask\.skill\.[0-9a-f-]{36})?$/) }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Das ist keine Skill-ID. Sie beginnt mit amzn1.ask.skill.' });
    await setSetting('alexa_skill_id', p.data.skillId || null);
    return { ok: true };
  });

  app.get('/api/alexa/model', { preHandler: requireAdmin }, async (req) => interactionModel((await learnedGroceries(req.auth.user.id)).map((g) => g.name)));

  app.post('/api/alexa/code', { preHandler: requireBrowser }, async (req, reply) => {
    if (!(await getSetting('alexa_skill_id', null))) return reply.code(400).send({ error: 'Alexa ist noch nicht eingerichtet' });
    // Erste Ziffer nie 0: Alexa liefert den Code als Zahl
    let code;
    do code = String(crypto.randomInt(100000, 1000000)); while ([...codes.values()].some((c) => c.code === code));
    codes.set(req.auth.user.id, { code, until: Date.now() + CODE_MS });
    return { code, minutes: CODE_MS / 60_000 };
  });

  app.delete('/api/alexa/links/:id', { preHandler: requireBrowser }, async (req) => {
    await q('DELETE FROM alexa_links WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.user.id]);
    return { ok: true };
  });
}
