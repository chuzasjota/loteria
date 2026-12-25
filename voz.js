'use strict';
// Voz del cantor con OpenAI TTS. La usan el servidor (nombres de jugadores)
// y scripts/generar-audios.js (cartas), para que todo suene con la misma voz.

const VOZ = process.env.TTS_VOICE || 'coral';
const INSTRUCCIONES = process.env.TTS_INSTRUCTIONS ||
  'Eres el cantor de una lotería mexicana de feria. Acento mexicano, alegre, con energía y picardía; ' +
  'alarga un poco el nombre de la carta y recita el verso con ritmo.';
// Solo para pruebas o un proxy propio; por defecto, la API de OpenAI.
const API = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
// La clave solo viaja cifrada; http únicamente hacia la propia máquina.
const API_SEGURA = /^https:\/\//.test(API) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(API);

class ErrorTTS extends Error {
  constructor(status, reintentable) {
    super(`OpenAI TTS respondió ${status}`);
    this.status = status;
    this.reintentable = reintentable;
  }
}

// Devuelve el MP3 como Buffer. Nunca incluye la clave en errores ni logs.
async function sintetizar(texto, { apiKey, voz = VOZ, instrucciones = INSTRUCCIONES, fetch = globalThis.fetch, timeoutMs = 8000 }) {
  if (!API_SEGURA) throw new Error('OPENAI_BASE_URL debe usar https');
  const res = await fetch(`${API}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: voz, input: texto, instructions: instrucciones, response_format: 'mp3' }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new ErrorTTS(res.status, res.status === 429 || res.status >= 500);
  return Buffer.from(await res.arrayBuffer());
}

const normalizar = (texto) => String(texto).normalize('NFC').replace(/\s+/g, ' ').trim();

// Caché en memoria (el contenedor es de solo lectura) con tope de entradas y de bytes.
// Map conserva el orden de inserción: lo primero es lo menos usado.
function crearVoz({ apiKey = process.env.OPENAI_API_KEY, voz = VOZ, fetch, maxEntradas = 500, maxBytes = 20 * 1024 * 1024, timeoutMs } = {}) {
  if (apiKey && !API_SEGURA) {
    console.error('Voz desactivada: OPENAI_BASE_URL debe usar https.');
    apiKey = '';
  }
  const cache = new Map();
  const enCurso = new Map();
  let bytes = 0;
  const clave = (texto) => `${voz}|${normalizar(texto)}`;

  function guardar(k, mp3) {
    if (mp3.length > maxBytes) return;
    cache.set(k, mp3);
    bytes += mp3.length;
    for (const [viejo, b] of cache) {
      if (cache.size <= maxEntradas && bytes <= maxBytes) break;
      cache.delete(viejo);
      bytes -= b.length;
    }
  }

  return {
    activa: !!apiKey,
    get tamano() { return { entradas: cache.size, bytes }; },

    obtener(texto) {
      const k = clave(texto);
      const mp3 = cache.get(k);
      if (mp3) { cache.delete(k); cache.set(k, mp3); }
      return mp3 || null;
    },

    // Genera en segundo plano. `puedeGenerar` decide los límites de gasto y solo
    // se consulta cuando de verdad hay que llamar a la API.
    preparar(texto, puedeGenerar = () => true) {
      const k = clave(texto);
      if (!apiKey || cache.has(k)) return Promise.resolve(cache.get(k) || null);
      if (enCurso.has(k)) return enCurso.get(k);
      if (!puedeGenerar()) return Promise.resolve(null);
      const p = sintetizar(normalizar(texto), { apiKey, voz, fetch, timeoutMs })
        .then((mp3) => { guardar(k, mp3); return mp3; })
        .catch((err) => { console.error('No se pudo generar la voz:', err.message); return null; })
        .finally(() => enCurso.delete(k));
      enCurso.set(k, p);
      return p;
    },
  };
}

module.exports = { crearVoz, sintetizar, normalizar, ErrorTTS, VOZ, INSTRUCCIONES };
