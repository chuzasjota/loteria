'use strict';
// Genera los audios fijos del cantor en public/audio/ con OpenAI TTS.
// Se corre una vez en la compu (no en Docker):
//   OPENAI_API_KEY=sk-... node scripts/generar-audios.js [--force]
// Los archivos que ya existen se saltan, salvo con --force.

const fs = require('fs');
const path = require('path');
const { CARDS } = require('../public/cards.js');
const { sintetizar, VOZ } = require('../voz.js');

const DIR = path.join(__dirname, '..', 'public', 'audio');
const FORCE = process.argv.includes('--force');
const CONCURRENCIA = 3;
const INTENTOS = 4;
const apiKey = process.env.OPENAI_API_KEY;

if (!apiKey) {
  console.error('Falta OPENAI_API_KEY (es la clave de platform.openai.com).');
  process.exit(1);
}

// Mismo texto que announcement() en la tele.
const pendientes = [
  ...CARDS.flatMap((c) => [
    [`carta-${c.id}.mp3`, `¡${c.name}!`],
    [`verso-${c.id}.mp3`, `${c.verse}... ¡${c.name}!`],
  ]),
  ['inicio.mp3', '¡Se va y se corre, con la vieja del garrote!'],
  ['ganador-generico.mp3', '¡Lotería! ¡Tenemos ganador!'],
  ['falsa-generica.mp3', '¡Uy! Todavía no es lotería.'],
  ['voz-activada.mp3', '¡Listo! La voz está activada.'],
];

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function generar([archivo, texto]) {
  for (let intento = 1; ; intento++) {
    try {
      const mp3 = await sintetizar(texto, { apiKey, timeoutMs: 30000 });
      fs.writeFileSync(path.join(DIR, archivo), mp3);
      return;
    } catch (err) {
      const reintentable = err.reintentable || err.name === 'TimeoutError';
      if (!reintentable || intento >= INTENTOS) throw err;
      await espera(2000 * 2 ** (intento - 1));
    }
  }
}

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  const cola = pendientes.filter(([archivo]) => FORCE || !fs.existsSync(path.join(DIR, archivo)));
  console.log(`Voz "${VOZ}": ${cola.length} audios por generar, ${pendientes.length - cola.length} ya existían.`);

  let hechos = 0;
  const fallidos = [];
  await Promise.all(Array.from({ length: CONCURRENCIA }, async () => {
    for (let item; (item = cola.shift());) {
      try {
        await generar(item);
        console.log(`  ✓ ${item[0]} (${++hechos})`);
      } catch (err) {
        fallidos.push(item[0]);
        console.error(`  ✗ ${item[0]}: ${err.message}`);
      }
    }
  }));

  // La tele lee esta lista para no pedir archivos que no existen.
  const archivos = pendientes.map(([a]) => a).filter((a) => fs.existsSync(path.join(DIR, a)));
  fs.writeFileSync(path.join(DIR, 'manifest.json'), JSON.stringify({ voz: VOZ, archivos }, null, 2) + '\n');
  console.log(`Listo: ${archivos.length} de ${pendientes.length} audios en public/audio/manifest.json.`);
  if (fallidos.length) {
    console.error(`Fallaron ${fallidos.length}; vuelve a correr el script para reintentarlos.`);
    process.exit(1);
  }
})();
