const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { io } = require('socket.io-client');
const { crearVoz } = require('../voz.js');

// ---------- voz.js con fetch simulado ----------
function fetchFalso({ status = 200, bytes = 4 } = {}) {
  const llamadas = [];
  const fn = async (url, opts) => {
    llamadas.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: status < 400, status, arrayBuffer: async () => new Uint8Array(bytes).buffer };
  };
  fn.llamadas = llamadas;
  return fn;
}

test('sin clave no se llama a la API', async () => {
  const fetch = fetchFalso();
  const voz = crearVoz({ apiKey: '', fetch });
  assert.equal(voz.activa, false);
  assert.equal(await voz.preparar('¡Ganó Ana!'), null);
  assert.equal(fetch.llamadas.length, 0);
});

test('pide gpt-4o-mini-tts en mp3 con la voz configurada', async () => {
  const fetch = fetchFalso();
  const voz = crearVoz({ apiKey: 'sk-prueba', voz: 'ash', fetch });
  await voz.preparar('¡Ganó Ana!');
  const [{ url, opts, body }] = fetch.llamadas;
  assert.match(url, /\/audio\/speech$/);
  assert.equal(opts.headers.Authorization, 'Bearer sk-prueba');
  assert.equal(body.model, 'gpt-4o-mini-tts');
  assert.equal(body.voice, 'ash');
  assert.equal(body.response_format, 'mp3');
  assert.ok(body.instructions);
  assert.ok(voz.obtener('¡Ganó Ana!'));
});

test('el mismo texto no se genera dos veces', async () => {
  const fetch = fetchFalso();
  const voz = crearVoz({ apiKey: 'sk-prueba', fetch });
  await Promise.all([voz.preparar('¡Ganó  Ana!'), voz.preparar(' ¡Ganó Ana! ')]);
  await voz.preparar('¡Ganó Ana!');
  assert.equal(fetch.llamadas.length, 1);
});

test('la caché no se pasa del tope de entradas ni de bytes', async () => {
  const voz = crearVoz({ apiKey: 'sk-prueba', fetch: fetchFalso({ bytes: 4 }), maxEntradas: 3, maxBytes: 1000 });
  for (const n of ['A', 'B', 'C']) await voz.preparar(n);
  voz.obtener('A'); // A pasa a ser la más reciente
  await voz.preparar('D');
  assert.deepEqual(voz.tamano, { entradas: 3, bytes: 12 });
  assert.equal(voz.obtener('B'), null);
  assert.ok(voz.obtener('A'));

  const chica = crearVoz({ apiKey: 'sk-prueba', fetch: fetchFalso({ bytes: 4 }), maxBytes: 10 });
  for (const n of ['A', 'B', 'C', 'D']) await chica.preparar(n);
  assert.ok(chica.tamano.bytes <= 10);
});

test('si los límites no dejan, no se llama a la API', async () => {
  const fetch = fetchFalso();
  const voz = crearVoz({ apiKey: 'sk-prueba', fetch });
  assert.equal(await voz.preparar('¡Ganó Ana!', () => false), null);
  assert.equal(fetch.llamadas.length, 0);
});

test('un error de la API no truena ni muestra la clave', async (t) => {
  const logs = [];
  t.mock.method(console, 'error', (...a) => logs.push(a.join(' ')));
  const voz = crearVoz({ apiKey: 'sk-secreta', fetch: fetchFalso({ status: 500 }) });
  assert.equal(await voz.preparar('¡Ganó Ana!'), null);
  const caida = crearVoz({ apiKey: 'sk-secreta', fetch: async () => { throw new Error('sin red'); } });
  assert.equal(await caida.preparar('¡Ganó Ana!'), null);
  assert.equal(logs.length, 2);
  assert.ok(logs.every((l) => !l.includes('sk-secreta')));
});

// ---------- Servidor con una API de OpenAI falsa ----------
let api, apiUrl;
const pedidos = [];
test.before(() => new Promise((resolve) => {
  api = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      pedidos.push({ auth: req.headers.authorization, input: JSON.parse(body).input });
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' }).end(Buffer.from('ID3-falso'));
    });
  }).listen(0, () => {
    apiUrl = `http://localhost:${api.address().port}/v1`;
    resolve();
  });
}));
const servidores = [];
const clientes = [];
test.after(() => {
  for (const c of clientes) c.disconnect();
  for (const s of servidores) s.kill();
  api.close();
});

function arrancar(apiKey, baseUrl = apiUrl) {
  const port = 5000 + Math.floor(Math.random() * 1000);
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: port, OPENAI_API_KEY: apiKey, OPENAI_BASE_URL: baseUrl },
  });
  servidores.push(srv);
  return new Promise((resolve, reject) => {
    srv.stdout.on('data', (d) => String(d).includes('lista') && resolve(`http://localhost:${port}`));
    srv.on('exit', reject);
  });
}
async function conectar(url) {
  const c = io(url, { transports: ['websocket'], forceNew: true });
  clientes.push(c);
  await new Promise((r) => c.on('connect', r));
  return c;
}
const llamar = (c, ev, msg) => new Promise((r) => c.emit(ev, msg, r));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test('la ruta de audio valida los parámetros', async () => {
  const url = await arrancar('');
  for (const ruta of [
    'jugador/0123456789abcdef01/otro.mp3',
    'jugador/xyz/ganador.mp3',
    'jugador/0123456789abcdef0/ganador.mp3',
    'jugador/0123456789abcdef01/ganador.wav',
    'jugador/..%2F..%2Fserver.js/ganador.mp3',
    'jugador/0123456789abcdef01/ganador.mp3',
  ]) {
    assert.equal((await fetch(`${url}/audio/${ruta}`)).status, 404, ruta);
  }
});

test('sin clave el servidor no llama a la API y la ruta da 404', async () => {
  const url = await arrancar('');
  assert.equal((await (await fetch(`${url}/api/config`)).json()).vozJugadores, false);
  const tv = await conectar(url);
  const { code } = await llamar(tv, 'host:create');
  const p = await conectar(url);
  const { me } = await llamar(p, 'player:join', { code, name: 'Ana' });
  await esperar(200);
  assert.equal(pedidos.length, 0);
  assert.equal((await fetch(`${url}/audio/jugador/${me.id}/ganador.mp3`)).status, 404);
});

test('con clave genera el nombre del jugador y lo sirve', async () => {
  pedidos.length = 0;
  const url = await arrancar('sk-prueba');
  assert.equal((await (await fetch(`${url}/api/config`)).json()).vozJugadores, true);
  const tv = await conectar(url);
  const { code } = await llamar(tv, 'host:create');
  const p = await conectar(url);
  const { me } = await llamar(p, 'player:join', { code, name: 'Beto', voz: true });
  await esperar(300);
  assert.deepEqual(pedidos.map((x) => x.input).sort(), ['¡Lotería! ¡Ganó Beto!', '¡Uy! Beto, todavía no es lotería.']);
  assert.equal(pedidos[0].auth, 'Bearer sk-prueba');

  assert.equal((await fetch(`${url}/audio/jugador/${me.id}/ganador.mp3`)).status, 404);
  const msg = { id: me.id, tipo: 'ganador' };
  assert.equal(await llamar(p, 'host:audio', msg), null);
  const otra = await conectar(url);
  await llamar(otra, 'host:create');
  assert.equal(await llamar(otra, 'host:audio', msg), null);
  assert.equal((await llamar(tv, 'host:audio', msg)).toString(), 'ID3-falso');
  const { me: sinVoz } = await llamar(otra, 'player:join', { code, name: 'Ana' });
  await esperar(200);
  assert.equal(pedidos.length, 2);
  assert.equal(await llamar(tv, 'host:audio', { ...msg, id: sinVoz.id }), null);
  const config = await (await fetch(`${url}/api/config`)).text();
  assert.ok(!config.includes('sk-prueba'));
});

test('las generaciones tienen tope por hora', async () => {
  pedidos.length = 0;
  const url = await arrancar('sk-prueba');
  const tv = await conectar(url);
  const salas = [(await llamar(tv, 'host:create')).code];
  const tv2 = await conectar(url);
  salas.push((await llamar(tv2, 'host:create')).code);
  // 45 jugadores = 90 frases; el tope por sala y por IP es de 80.
  const ps = await Promise.all(Array.from({ length: 5 }, () => conectar(url)));
  for (let i = 0; i < 45; i++) {
    await llamar(ps[i % 5], 'player:join', { code: salas[i < 40 ? 0 : 1], voz: true, name: `Jugador ${i}` });
  }
  await esperar(500);
  assert.equal(pedidos.length, 80);
});

test('la clave no viaja por http a otro servidor', async () => {
  pedidos.length = 0;
  const url = await arrancar('sk-prueba', apiUrl.replace('localhost', 'ejemplo.invalid'));
  assert.equal((await (await fetch(`${url}/api/config`)).json()).vozJugadores, false);
});
