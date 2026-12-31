const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { io } = require('socket.io-client');

const PORT = 5000 + Math.floor(Math.random() * 1000);
const URL = `http://localhost:${PORT}`;
let server;
const clients = [];

test.before(() => new Promise((resolve, reject) => {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, HOST_GRACE_MS: 300 } });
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
const stateWhere = (c, ok) => new Promise((resolve) => {
  const on = (s) => ok(s) && (c.off('state', on), resolve(s));
  c.on('state', on);
});

test('un jugador crea la sala y queda como anfitrión', async () => {
  const ana = await connect();
  const res = await call(ana, 'player:create', { name: 'Ana' });
  assert.equal(res.ok, true);
  assert.equal(res.state.hostId, res.me.id);
  assert.equal(res.state.players.length, 1);
  assert.equal((await call(await connect(), 'player:create', { name: '' })).ok, false);
});

test('solo el anfitrión empieza y no se puede sacar a sí mismo', async () => {
  const ana = await connect();
  const { me, state: { code } } = await call(ana, 'player:create', { name: 'Ana' });
  const beto = await connect();
  const b = await call(beto, 'player:join', { code, name: 'Beto' });

  beto.emit('host:start');
  beto.emit('host:kick', { playerId: me.id });
  ana.emit('host:kick', { playerId: me.id });
  ana.emit('host:settings', { interval: 3 });
  const s = await stateWhere(ana, (x) => x.settings.interval === 3);
  assert.equal(s.status, 'lobby');
  assert.equal(s.players.length, 2);

  ana.emit('host:start');
  await stateWhere(beto, (x) => x.status === 'playing');
  ana.emit('host:kick', { playerId: b.me.id });
  await new Promise((resolve) => beto.once('kicked', resolve));
});

test('sin tele la ronda sigue y la siguiente arranca cuando eligen tabla', async () => {
  const ana = await connect();
  const { state: { code } } = await call(ana, 'player:create', { name: 'Ana' });
  ana.emit('host:start');
  await stateWhere(ana, (x) => x.status === 'playing');
  ana.emit('host:next');
  await stateWhere(ana, (x) => x.called.length === 1 && x.status === 'playing');
  ana.emit('host:end');
  const ended = await stateWhere(ana, (x) => x.status === 'ended');
  ana.emit('player:choice', { choice: 'keep', round: ended.round });
  const next = await stateWhere(ana, (x) => x.nextRoundIn != null);
  assert.ok(next.nextRoundIn <= 5000);
  assert.equal(next.code, code);
});

test('si el anfitrión se va, otro jugador toma la sala', async () => {
  const ana = await connect();
  const { state: { code } } = await call(ana, 'player:create', { name: 'Ana' });
  const beto = await connect();
  const b = await call(beto, 'player:join', { code, name: 'Beto' });
  ana.disconnect();
  const s = await stateWhere(beto, (x) => x.hostId === b.me.id);
  assert.equal(s.players.find((p) => p.name === 'Ana').connected, false);
});

test('el anfitrión que regresa a tiempo conserva la sala', async () => {
  const ana = await connect();
  const created = await call(ana, 'player:create', { name: 'Ana' });
  const beto = await connect();
  await call(beto, 'player:join', { code: created.state.code, name: 'Beto' });
  ana.disconnect();
  const back = await connect();
  const res = await call(back, 'player:join', { code: created.state.code, token: created.token });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const s = await new Promise((resolve) => { back.once('state', resolve); back.emit('host:settings', { verses: false }); });
  assert.equal(s.hostId, res.me.id);
});
