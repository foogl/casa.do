import { z } from 'zod';
import { requireAdmin } from '../auth.js';
import { getSetting, setSetting } from '../settings.js';
import { encrypt } from '../crypto.js';
import { sendMail, mailLayout } from '../mail.js';
import { aiSchema } from './setup.js';

export const AI_PROVIDERS = [
  { id: 'anthropic', name: 'Claude (Anthropic)', needsKey: true, defaultModel: 'claude-opus-5-5' },
  { id: 'openai', name: 'ChatGPT (OpenAI)', needsKey: true, defaultModel: '' },
  { id: 'google', name: 'Gemini (Google)', needsKey: true, defaultModel: '' },
  { id: 'mistral', name: 'Mistral', needsKey: true, defaultModel: '' },
  { id: 'ollama', name: 'Ollama (lokal)', needsKey: false, needsUrl: true, defaultModel: 'llama3.1', defaultUrl: 'http://<ip>:11434' },
  { id: 'openai-compatible', name: 'Lokal / OpenAI-kompatibel (LM Studio, vLLM …)', needsKey: false, needsUrl: true, defaultModel: '' },
];

export default async function settingsRoutes(app) {
  app.get('/api/settings', { preHandler: requireAdmin }, async () => {
    const smtp = await getSetting('smtp', null);
    const ai = await getSetting('ai', null);
    return {
      household: await getSetting('household', { name: 'Zuhause' }),
      domain: await getSetting('domain', null),
      smtp: smtp ? { host: smtp.host, port: smtp.port, user: smtp.user, from: smtp.from, hasPass: !!smtp.pass_enc } : null,
      ai: ai ? { provider: ai.provider, model: ai.model, baseUrl: ai.baseUrl, hasKey: !!ai.apiKey_enc } : null,
      aiProviders: AI_PROVIDERS,
    };
  });

  app.put('/api/settings/household', { preHandler: requireAdmin }, async (req, reply) => {
    const p = z.object({ name: z.string().min(1).max(80) }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Name fehlt' });
    await setSetting('household', { name: p.data.name.trim() });
    return { ok: true };
  });

  app.put('/api/settings/smtp', { preHandler: requireAdmin }, async (req, reply) => {
    if (req.body === null || req.body?.remove) {
      await setSetting('smtp', null);
      return { ok: true };
    }
    const p = z.object({
      host: z.string().min(1).max(200),
      port: z.coerce.number().int().min(1).max(65535),
      user: z.string().max(200).optional().default(''),
      pass: z.string().max(500).optional(),
      from: z.string().min(3).max(200),
    }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Angaben unvollständig' });
    const old = await getSetting('smtp', null);
    const { pass, ...rest } = p.data;
    await setSetting('smtp', { ...rest, pass_enc: pass ? encrypt(pass) : (old?.pass_enc ?? null) });
    return { ok: true };
  });

  app.post('/api/settings/smtp/test', { preHandler: requireAdmin }, async (req, reply) => {
    try {
      await sendMail({
        to: req.auth.user.email,
        subject: 'Testmail von casa.do',
        html: mailLayout('Mail-Versand funktioniert ✓', '<p>Einladungen werden ab jetzt per Mail verschickt.</p>'),
      });
      return { ok: true, to: req.auth.user.email };
    } catch (e) {
      return reply.code(400).send({ error: `Versand fehlgeschlagen: ${e.message}` });
    }
  });

  app.put('/api/settings/ai', { preHandler: requireAdmin }, async (req, reply) => {
    const p = aiSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    if (p.data.provider === 'none') {
      await setSetting('ai', null);
      return { ok: true };
    }
    const old = await getSetting('ai', null);
    const { apiKey, ...rest } = p.data;
    const keepKey = !apiKey && old?.provider === p.data.provider ? old.apiKey_enc : null;
    await setSetting('ai', { ...rest, apiKey_enc: apiKey ? encrypt(apiKey) : keepKey });
    return { ok: true };
  });
}
