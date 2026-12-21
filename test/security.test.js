const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { io } = require('socket.io-client');

const PORT = 4000 + Math.floor(Math.random() * 1000);
const URL = `http://localhost:${PORT}`;
let server;
const clients = [];

test.before(() => new Promise((resolve, reject) => {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT } });
  server.stdout.on('data', (d) => String(d).includes('lista') && resolve());
  server.on('exit', reject);
}));
test.after(() => {
  for (const c of clients) c.disconnect();
  server.kill();
});

function connect() {
  const c = io(URL, { transports: ['websocket'], forceNew: true });
  clients.push(c);
  return new Promise((resolve) => c.on('connect', () => resolve(c)));
}
const call = (c, ev, msg) => new Promise((resolve) => c.emit(ev, msg, resolve));
const nextState = (c) => new Promise((resolve) => c.once('state', resolve));
const stateWhere = (c, ok) => new Promise((resolve) => {
  const on = (s) => ok(s) && (c.off('state', on), resolve(s));
  c.on('state', on);
});

test('el id público no sirve para entrar como otro jugador', async () => {
  const tv = await connect();
  const { code } = await call(tv, 'host:create');
  const ana = await connect();
  const joined = await call(ana, 'player:join', { code, name: 'Ana' });
  assert.ok(joined.token);
  assert.equal(joined.state.players[0].token, undefined);

  const intruso = await connect();
  const res = await call(intruso, 'player:join', { code, token: joined.me.id });
  assert.equal(res.ok, false);

  const otra = await connect();
  const back = await call(otra, 'player:join', { code, token: joined.token });
  assert.equal(back.me.id, joined.me.id);
});

test('cambiar de sala deja de contar al socket en la anterior', async () => {
  const tvA = await connect();
  const a = await call(tvA, 'host:create');
  const tvB = await connect();
  const b = await call(tvB, 'host:create');
  const p = await connect();
  await call(p, 'player:join', { code: a.code, name: 'Beto' });
  await call(p, 'player:join', { code: b.code, name: 'Beto' });
  // Si el socket siguiera contando en A, este estado nunca llegaría y la prueba vencería.
  await stateWhere(tvA, (s) => s.players.length === 1 && !s.players[0].connected);
});

test('expulsar saca al socket del canal de la sala', async () => {
  const tv = await connect();
  const { code } = await call(tv, 'host:create');
  const p = await connect();
  const joined = await call(p, 'player:join', { code, name: 'Caro' });
  let got = false;
  await new Promise((resolve) => { p.once('kicked', resolve); tv.emit('host:kick', { playerId: joined.me.id }); });
  p.on('state', () => (got = true));
  tv.emit('host:settings', { verses: false });
  await nextState(tv);
  assert.equal(got, false);
});

test('cantar lotería falsa en ráfaga se frena', async () => {
  const tv = await connect();
  const { code } = await call(tv, 'host:create');
  const p = await connect();
  await call(p, 'player:join', { code, name: 'Dani' });
  tv.emit('host:start');
  await nextState(tv);
  assert.equal((await call(p, 'player:claim')).reason, 'bad');
  assert.equal((await call(p, 'player:claim')).reason, 'wait');
});

test('cabeceras de seguridad y caché de cartas', async () => {
  const page = await fetch(`${URL}/`);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-powered-by'), null);
  const card = await fetch(`${URL}/cartas/1.jpg`);
  assert.match(card.headers.get('cache-control'), /max-age=604800/);
});

// Estos dos van al final porque bloquean la IP de prueba.
test('demasiados códigos equivocados bloquean la IP', async () => {
  const p = await connect();
  for (let i = 0; i < 30; i++) await call(p, 'player:join', { code: 'ZZZZ', name: 'X' });
  assert.match((await call(p, 'player:join', { code: 'ZZZZ', name: 'X' })).error, /Demasiados/);
});

test('crear salas sin parar se frena', async () => {
  const tv = await connect();
  let res;
  for (let i = 0; i < 10; i++) res = await call(tv, 'host:create');
  assert.equal(res.ok, false);
  assert.match(res.error, /Demasiados/);
});
