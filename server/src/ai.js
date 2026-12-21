import Anthropic from '@anthropic-ai/sdk';
import { getSetting } from './settings.js';
import { decrypt } from './crypto.js';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
// Modelle, die server-seitige Ausweich-Modelle bei Ablehnung unterstützen
const FALLBACK_MODELS = /^claude-(opus-5-5|opus-5|fable-5-[12]|sonnet-5-5)$/;

export class AiError extends Error {}

export async function aiConfig() {
  const s = await getSetting('ai', null);
  if (!s || !s.provider || s.provider === 'none') return null;
  return { ...s, apiKey: decrypt(s.apiKey_enc) };
}

/** Liest JSON aus einer Modell-Antwort, auch wenn es in ```json … ``` steht */
function parseJson(text) {
  const t = String(text || '').trim();
  try { return JSON.parse(t); } catch { /* weiter */ }
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (m) { try { return JSON.parse(m[1]); } catch { /* weiter */ } }
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* weiter */ } }
  throw new AiError('Die KI hat keine gültige Antwort geliefert. Bitte nochmal versuchen.');
}

// ---------- Claude (Anthropic SDK) ----------
async function callAnthropic(cfg, { system, user, images, schema, maxTokens }) {
  if (!cfg.apiKey) throw new AiError('Für Claude fehlt der API-Schlüssel (Einstellungen → KI).');
  const client = new Anthropic({ apiKey: cfg.apiKey, timeout: 120_000, maxRetries: 2 });
  const model = cfg.model || DEFAULT_ANTHROPIC_MODEL;
  const content = [
    ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } })),
    { type: 'text', text: user },
  ];
  const base = { model, max_tokens: maxTokens, system, messages: [{ role: 'user', content }] };
  const full = {
    ...base,
    output_config: { effort: 'medium', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
    ...(FALLBACK_MODELS.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
  };
  let res;
  try {
    res = await client.beta.messages.create(full);
  } catch (e) {
    // Ältere Modelle kennen effort/format/fallbacks nicht: einfache Anfrage als Rückfall
    if (e instanceof Anthropic.BadRequestError) {
      try {
        res = await client.messages.create({ ...base, system: `${system}\n\nAntworte ausschließlich mit gültigem JSON.` });
      } catch (e2) {
        if (e2 instanceof Anthropic.APIError) throw new AiError(`Claude-Fehler (${e2.status ?? 'Verbindung'}): ${e2.message}`);
        throw e2;
      }
    } else if (e instanceof Anthropic.AuthenticationError) {
      throw new AiError('Der Claude-API-Schlüssel ist ungültig.');
    } else if (e instanceof Anthropic.RateLimitError) {
      throw new AiError('Claude ist gerade ausgelastet. Bitte gleich nochmal versuchen.');
    } else if (e instanceof Anthropic.APIError) {
      throw new AiError(`Claude-Fehler (${e.status ?? 'Verbindung'}): ${e.message}`);
    } else {
      throw new AiError(`KI nicht erreichbar: ${e.message}`);
    }
  }
  if (res.stop_reason === 'refusal') throw new AiError('Die KI hat diese Anfrage abgelehnt.');
  if (res.stop_reason === 'max_tokens') throw new AiError('Die Antwort der KI war zu lang und wurde abgeschnitten. Bitte die Anfrage kürzer fassen.');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return parseJson(text);
}

// ---------- OpenAI-kompatibel (OpenAI, Mistral, Ollama, LM Studio, vLLM …) ----------
async function callOpenAiCompatible(cfg, url, { system, user, images, maxTokens }) {
  if (!cfg.model) throw new AiError('Bitte in den Einstellungen ein Modell eintragen.');
  const content = images.length
    ? [{ type: 'text', text: user }, ...images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mediaType};base64,${img.data}` } }))]
    : user;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: `${system}\n\nAntworte ausschließlich mit gültigem JSON.` }, { role: 'user', content }],
    }),
    signal: AbortSignal.timeout(180_000),
  }).catch((e) => { throw new AiError(`KI-Server nicht erreichbar: ${e.message}`); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AiError(`KI-Fehler (${res.status}): ${data?.error?.message || data?.error || res.statusText}`);
  return parseJson(data.choices?.[0]?.message?.content);
}

// ---------- Gemini ----------
async function callGemini(cfg, { system, user, images }) {
  if (!cfg.apiKey) throw new AiError('Für Gemini fehlt der API-Schlüssel.');
  if (!cfg.model) throw new AiError('Bitte in den Einstellungen ein Gemini-Modell eintragen.');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [...images.map((img) => ({ inline_data: { mime_type: img.mediaType, data: img.data } })), { text: user }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
    signal: AbortSignal.timeout(180_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AiError(`Gemini-Fehler (${res.status}): ${data?.error?.message || res.statusText}`);
  return parseJson(data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join(''));
}

/**
 * Stellt eine Anfrage an die eingestellte KI und liefert ein JSON-Objekt.
 * images: [{ mediaType: 'image/jpeg', data: '<base64>' }]
 */
export async function aiJson({ system, user, images = [], schema = null, maxTokens = 8000 }) {
  const cfg = await aiConfig();
  if (!cfg) throw new AiError('Es ist noch keine KI eingerichtet (Einstellungen → KI).');
  const args = { system, user, images, schema, maxTokens };
  switch (cfg.provider) {
    case 'anthropic': return callAnthropic(cfg, args);
    case 'openai': return callOpenAiCompatible(cfg, 'https://api.openai.com/v1/chat/completions', args);
    case 'mistral': return callOpenAiCompatible(cfg, 'https://api.mistral.ai/v1/chat/completions', args);
    case 'google': return callGemini(cfg, args);
    case 'ollama':
    case 'openai-compatible': {
      if (!cfg.baseUrl) throw new AiError('Bitte die Adresse des KI-Servers eintragen.');
      let b = cfg.baseUrl.replace(/\/+$/, '');
      if (!/\/v1$/.test(b)) b += '/v1';
      return callOpenAiCompatible(cfg, `${b}/chat/completions`, args);
    }
    default: throw new AiError('Unbekannter KI-Anbieter');
  }
}
