'use strict';
// Lotería familiar — servidor de juego en tiempo real.
// Un jugador crea la sala desde / y comparte el enlace; cada celular canta las cartas.
// La TV (/tv.html) sigue disponible como cantor opcional.

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { CARDS } = require('./public/cards.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS) || 40;
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 300;
// Una familia entera comparte la IP del Wi-Fi de la casa.
const MAX_CONN_PER_IP = Number(process.env.MAX_CONN_PER_IP) || 100;
// Detrás de un proxy (Nginx Proxy Manager) la IP real llega en X-Forwarded-For.
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
// Tiempo que se espera a que el anfitrión regrese antes de pasarle la sala a otro jugador.
const HOST_GRACE_MS = Number(process.env.HOST_GRACE_MS) || 30 * 1000;

const app = express();
const server = http.createServer(app);
// Los mensajes del juego pesan unos cuantos bytes; no hace falta aceptar el MB por defecto.
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000, maxHttpBufferSize: 4096 });

app.disable('x-powered-by');
app.set('trust proxy', TRUST_PROXY ? 1 : false);
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // El enlace del control remoto lleva la llave del anfitrión.
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src https://fonts.gstatic.com",
      "img-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders: (res, file) => {
    if (/\.(jpg|webp|png)$/.test(file)) res.set('Cache-Control', 'public, max-age=604800');
    // Que los celulares no se queden con una versión vieja del juego después de actualizar.
    else if (/\.(html|js|css)$/.test(file)) res.set('Cache-Control', 'no-cache');
  },
}));
app.get('/api/config', (req, res) => res.json({ publicUrl: PUBLIC_URL }));
// Generar el QR es lo más caro que se puede pedir por HTTP: se guarda y se limita por IP.
const qrCache = new Map();
app.get('/qr.svg', async (req, res) => {
  const data = String(req.query.data || '').slice(0, 400);
  if (!data) return res.status(400).end();
  let svg = qrCache.get(data);
  if (!svg) {
    if (!allow(`qr:${req.ip}`, 30, MIN)) return res.status(429).end();
    try {
      svg = await QRCode.toString(data, {
        type: 'svg', margin: 1, errorCorrectionLevel: 'M',
        color: { dark: '#2b1d0e', light: '#ffffff' },
      });
    } catch {
      return res.status(500).end();
    }
    if (qrCache.size >= 500) qrCache.clear();
    qrCache.set(data, svg);
  }
  res.type('image/svg+xml').set('Cache-Control', 'no-store').send(svg);
});

const rules = require('./public/rules.js');

// ---------- Utilidades ----------
const rooms = new Map();

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const newTabla = () => shuffle(CARDS.map((c) => c.id)).slice(0, 16);
const newId = () => crypto.randomBytes(9).toString('hex');
const newToken = () => crypto.randomBytes(18).toString('base64url');

function sameSecret(a, b) {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function clientIp(socket) {
  const fwd = TRUST_PROXY && socket.handshake.headers['x-forwarded-for'];
  // El proxy agrega la IP real al final; lo anterior lo puede inventar el cliente.
  return fwd ? fwd.split(',').pop().trim() : socket.handshake.address;
}

// Límites de uso: cuenta eventos por clave dentro de una ventana fija.
const hits = new Map();
function limited(key, limit) {
  const h = hits.get(key);
  return !!h && Date.now() < h.reset && h.count >= limit;
}
function hit(key, windowMs) {
  const now = Date.now();
  let h = hits.get(key);
  if (!h || now >= h.reset) hits.set(key, (h = { count: 0, reset: now + windowMs }));
  h.count++;
}
function allow(key, limit, windowMs) {
  if (limited(key, limit)) return false;
  hit(key, windowMs);
  return true;
}
const MIN = 60 * 1000;
const TOO_MANY = 'Demasiados intentos. Espera unos minutos.';

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join('');
  while (rooms.has(c));
  return c;
}

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 18);
}

function createRoom() {
  const room = {
    code: newCode(),
    hostKey: crypto.randomBytes(12).toString('hex'),
    players: new Map(),
    deck: [],
    called: [],
    status: 'lobby', // lobby | playing | paused | won | ended
    autoPaused: false,
    settings: { interval: 7, mode: 'llena', verses: true, easy: false },
    round: 0,
    winner: null,
    nextRoundAt: null,
    timer: null,
    bcastTimer: null,
    hostSockets: new Set(),
    hostPlayerId: null, // si la sala la creó un jugador, él es el anfitrión
    hostTimer: null,
    lastActivity: Date.now(),
  };
  rooms.set(room.code, room);
  return room;
}

function publicState(room) {
  return {
    code: room.code,
    hostId: room.hostPlayerId,
    status: room.status,
    settings: room.settings,
    modeName: rules.names[room.settings.mode],
    round: room.round,
    called: room.called,
    deckSize: CARDS.length,
    winner: room.winner,
    nextRoundIn: room.nextRoundAt ? Math.max(0, room.nextRoundAt - Date.now()) : null,
    players: [...room.players.values()].map((p) => ({
      id: p.id, name: p.name, wins: p.wins, connected: p.sockets.size > 0, ready: !!p.choice, marks: p.marks.size,
    })),
  };
}

const meState = (p) => ({ id: p.id, name: p.name, tabla: p.tabla, choice: p.choice || null, marks: [...p.marks], wins: p.wins });

function broadcast(room) {
  clearTimeout(room.bcastTimer);
  room.bcastTimer = null;
  io.to(`room:${room.code}`).emit('state', publicState(room));
}
function broadcastSoon(room) {
  if (!room.bcastTimer) room.bcastTimer = setTimeout(() => broadcast(room), 150);
}
const sendMe = (p) => io.to(`p:${p.id}`).emit('me', meState(p));

function clearTimer(room) {
  clearTimeout(room.timer);
  room.timer = null;
}
function schedule(room, ms) {
  clearTimer(room);
  room.timer = setTimeout(() => {
    room.timer = null;
    if (room.status !== 'playing') return;
    callNext(room);
    if (room.status === 'playing') schedule(room);
  }, ms ?? room.settings.interval * 1000);
}

function callNext(room) {
  if (room.called.length >= room.deck.length) {
    room.status = 'ended';
    clearTimer(room);
  } else {
    room.called.push(room.deck[room.called.length]);
  }
  room.lastActivity = Date.now();
  broadcast(room);
}

const anyoneOnline = (room) => [...room.players.values()].some((p) => p.sockets.size);

// Sin quien cante (la tele, o nadie conectado en una sala de jugadores) se pausa
// solo y sigue cuando regresa alguien.
function autoPause(room) {
  if (room.status !== 'playing') return;
  clearTimer(room);
  room.status = 'paused';
  room.autoPaused = true;
  broadcast(room);
}
function autoResume(room) {
  if (!room.autoPaused || room.status !== 'paused') return;
  room.autoPaused = false;
  room.status = 'playing';
  schedule(room, 2500);
}

// Si el anfitrión se va, otro jugador conectado toma su lugar para que la sala no se atore.
function checkHost(room) {
  const host = room.players.get(room.hostPlayerId);
  if (!host || host.sockets.size) {
    clearTimeout(room.hostTimer);
    room.hostTimer = null;
    return;
  }
  if (room.hostTimer) return;
  room.hostTimer = setTimeout(() => {
    room.hostTimer = null;
    const next = [...room.players.values()].find((p) => p.sockets.size);
    if (!next || rooms.get(room.code) !== room) return;
    room.hostPlayerId = next.id;
    broadcast(room);
  }, HOST_GRACE_MS);
}

// Solo una elección explícita inicia la cuenta. Sin anfitrión o jugadores
// conectados se suspende el arranque y se conservan las preferencias.
function updateNextRound(room) {
  if (!['won', 'ended'].includes(room.status)) return;
  const online = [...room.players.values()].filter(p => p.sockets.size);
  if (!(room.hostSockets.size || room.hostPlayerId) || !online.some(p => p.choice)) {
    clearTimer(room);
    room.nextRoundAt = null;
    return;
  }
  const delay = online.every(p => p.choice) ? 5000 : 20000;
  const deadline = Date.now() + delay;
  if (room.nextRoundAt && room.nextRoundAt <= deadline) return;
  clearTimer(room);
  room.nextRoundAt = deadline;
  room.timer = setTimeout(() => startRound(room), delay);
}

function startRound(room) {
  room.nextRoundAt = null;
  clearTimer(room);
  room.round++;
  room.deck = shuffle(CARDS.map((c) => c.id));
  room.called = [];
  room.winner = null;
  room.autoPaused = false;
  for (const p of room.players.values()) {
    if (p.choice === 'new') p.tabla = newTabla();
    p.choice = null;
    p.marks = new Set();
    sendMe(p);
  }
  room.status = 'playing';
  broadcast(room);
  schedule(room, 4000); // tiempo para "¡Se va y se corre…!"
}

function winningPattern(room, player) {
  const calledSet = new Set(room.called);
  const marks = new Set([...player.marks].filter(id => calledSet.has(id)));
  return rules.winningPattern(room.settings.mode, player.tabla, marks);
}

// ---------- Sockets ----------
const conns = new Map();
io.use((socket, next) => {
  const ip = clientIp(socket);
  const n = conns.get(ip) || 0;
  if (n >= MAX_CONN_PER_IP) return next(new Error(TOO_MANY));
  conns.set(ip, n + 1);
  socket.once('disconnect', () => {
    const left = conns.get(ip) - 1;
    if (left > 0) conns.set(ip, left); else conns.delete(ip);
  });
  next();
});

io.on('connection', (socket) => {
  const ack = (fn, v) => typeof fn === 'function' && fn(v);
  const ip = clientIp(socket);

  // Nadie toca la pantalla 20 veces por segundo; lo que pase de ahí se descarta.
  socket.use(([, ...args], next) => {
    if (allow(`ev:${socket.id}`, 20, 1000)) return next();
    ack(args.at(-1), { ok: false, error: TOO_MANY });
  });
  // Un error en una sala no debe tumbar el proceso y con él todas las demás salas.
  const on = (event, fn) => socket.on(event, (...args) => {
    try {
      fn(...args);
    } catch (err) {
      console.error(`Error en ${event}:`, err);
    }
  });

  const playerCtx = () => {
    const d = socket.data;
    if (!d || d.role !== 'player') return null;
    const room = rooms.get(d.code);
    const player = room && room.players.get(d.playerId);
    return player ? { room, player } : null;
  };
  // Anfitrión: la tele o el control con la llave, o el jugador que creó la sala.
  const hostRoom = () => {
    const d = socket.data;
    if (d && d.role === 'host') return rooms.get(d.code) || null;
    const ctx = playerCtx();
    return ctx && ctx.room.hostPlayerId === ctx.player.id ? ctx.room : null;
  };

  // Saca al socket de la sala y el rol que tenía antes (al desconectarse o al cambiar de sala).
  function leave() {
    const d = socket.data || {};
    socket.data = {};
    const room = rooms.get(d.code);
    if (!room) return;
    socket.leave(`room:${room.code}`);
    if (d.role === 'host') {
      socket.leave(`host:${room.code}`);
      room.hostSockets.delete(socket.id);
      if (room.nextRoundAt && !room.hostSockets.size) {
        updateNextRound(room);
        broadcast(room);
      }
      // Sin tele no hay cantor, salvo que la sala sea de jugadores.
      if (room.hostSockets.size === 0 && !room.hostPlayerId) autoPause(room);
    } else if (d.role === 'player') {
      socket.leave(`p:${d.playerId}`);
      const p = room.players.get(d.playerId);
      if (p) {
        p.sockets.delete(socket.id);
        updateNextRound(room);
        checkHost(room);
        if (room.hostPlayerId && !anyoneOnline(room)) autoPause(room);
        broadcastSoon(room);
      }
    }
  }

  function attachHost(room) {
    const d = socket.data;
    if (d?.role !== 'host' || d.code !== room.code) leave();
    socket.data = { role: 'host', code: room.code };
    room.hostSockets.add(socket.id);
    updateNextRound(room);
    socket.join(`room:${room.code}`);
    socket.join(`host:${room.code}`);
    room.lastActivity = Date.now();
    autoResume(room);
  }

  function newPlayer(room, rawName) {
    let name = cleanName(rawName);
    const taken = new Set([...room.players.values()].map((p) => p.name.toLowerCase()));
    let n = 2;
    const base = name;
    while (taken.has(name.toLowerCase())) name = `${base} ${n++}`;
    const player = { id: newId(), token: newToken(), name, tabla: newTabla(), marks: new Set(), wins: 0, sockets: new Set() };
    room.players.set(player.id, player);
    return player;
  }

  function attachPlayer(room, player) {
    const d = socket.data;
    if (d?.role !== 'player' || d.code !== room.code || d.playerId !== player.id) leave();
    socket.data = { role: 'player', code: room.code, playerId: player.id };
    player.sockets.add(socket.id);
    updateNextRound(room);
    checkHost(room);
    socket.join(`room:${room.code}`);
    socket.join(`p:${player.id}`);
    room.lastActivity = Date.now();
    if (room.hostPlayerId) autoResume(room);
  }

  // --- Anfitrión (TV o control remoto) ---
  on('host:create', (_, cb) => {
    if (rooms.size >= MAX_ROOMS) return ack(cb, { ok: false, error: 'El servidor está lleno. Intenta más tarde.' });
    if (!allow(`create:${ip}`, 10, 60 * MIN)) return ack(cb, { ok: false, error: TOO_MANY });
    const room = createRoom();
    attachHost(room);
    ack(cb, { ok: true, code: room.code, hostKey: room.hostKey, state: publicState(room) });
  });

  on('host:attach', (msg, cb) => {
    if (limited(`fail:${ip}`, 30)) return ack(cb, { ok: false, error: TOO_MANY });
    const room = rooms.get(String(msg?.code || '').toUpperCase());
    if (!room || !sameSecret(msg?.hostKey, room.hostKey)) {
      hit(`fail:${ip}`, 10 * MIN);
      return ack(cb, { ok: false });
    }
    attachHost(room);
    ack(cb, { ok: true, code: room.code, hostKey: room.hostKey, state: publicState(room) });
    broadcast(room);
  });

  // El QR privado viaja solo por el socket del anfitrión, sin caché HTTP.
  on('host:qr', (_, cb) => {
    const room = hostRoom();
    const base = PUBLIC_URL || socket.handshake.headers.origin;
    if (!room || !base || !allow('control:' + ip, 30, MIN)) return ack(cb, null);
    const link = `${base}/control.html?sala=${room.code}#key=${room.hostKey}`;
    QRCode.toDataURL(link, { margin: 2 })
      .then((url) => ack(cb, hostRoom() === room ? url : null))
      .catch(() => ack(cb, null));
  });

  on('host:start', () => {
    const room = hostRoom();
    if (!room) return;
    if (room.status === 'lobby') startRound(room);
  });

  on('host:pause', () => {
    const room = hostRoom();
    if (!room || room.status !== 'playing') return;
    clearTimer(room);
    room.status = 'paused';
    room.autoPaused = false;
    broadcast(room);
  });

  on('host:resume', () => {
    const room = hostRoom();
    if (!room || room.status !== 'paused') return;
    room.status = 'playing';
    room.autoPaused = false;
    broadcast(room);
    schedule(room, 1500);
  });

  on('host:next', () => {
    const room = hostRoom();
    if (!room || (room.status !== 'playing' && room.status !== 'paused')) return;
    callNext(room);
    if (room.status === 'playing') schedule(room);
  });

  on('host:close', () => {
    const room = hostRoom();
    if (!room) return;
    clearTimer(room);
    clearTimeout(room.bcastTimer);
    clearTimeout(room.hostTimer);
    rooms.delete(room.code);
    const channel = 'room:' + room.code;
    io.to(channel).emit('room:closed');
    for (const id of io.sockets.adapter.rooms.get(channel) || []) {
      const member = io.sockets.sockets.get(id);
      if (member.data.code !== room.code) continue;
      member.leave('host:' + room.code);
      if (member.data.playerId) member.leave('p:' + member.data.playerId);
      member.data = {};
      member.leave(channel);
    }
  });

  on('host:end', () => {
    const room = hostRoom();
    if (!room || (room.status !== 'playing' && room.status !== 'paused')) return;
    clearTimer(room);
    room.status = 'ended';
    broadcast(room);
  });

  on('host:settings', (s) => {
    const room = hostRoom();
    if (!room || !s) return;
    const st = room.settings;
    if (Number.isFinite(+s.interval)) st.interval = Math.min(20, Math.max(3, Math.round(+s.interval)));
    if (typeof s.verses === 'boolean') st.verses = s.verses;
    if (typeof s.easy === 'boolean') st.easy = s.easy;
    const canChangeMode = !['playing', 'paused'].includes(room.status);
    if (canChangeMode && typeof s.mode === 'string' && Object.hasOwn(rules.names, s.mode)) st.mode = s.mode;
    broadcast(room);
  });

  on('host:kick', (msg) => {
    const room = hostRoom();
    const p = room && room.players.get(msg?.playerId);
    if (!p || p.id === room.hostPlayerId) return;
    io.to(`p:${p.id}`).emit('kicked');
    for (const sid of p.sockets) {
      const s = io.sockets.sockets.get(sid);
      if (!s) continue;
      s.leave(`room:${room.code}`);
      s.leave(`p:${p.id}`);
      s.data = {};
    }
    room.players.delete(p.id);
    updateNextRound(room);
    broadcast(room);
  });

  // --- Jugadores ---
  // Quien crea la sala entra como jugador y queda de anfitrión: no hace falta tele.
  on('player:create', (msg, cb) => {
    if (!cleanName(msg?.name)) return ack(cb, { ok: false, error: 'Escribe tu nombre.' });
    if (rooms.size >= MAX_ROOMS) return ack(cb, { ok: false, error: 'El servidor está lleno. Intenta más tarde.' });
    if (!allow(`create:${ip}`, 10, 60 * MIN)) return ack(cb, { ok: false, error: TOO_MANY });
    const room = createRoom();
    const player = newPlayer(room, msg.name);
    room.hostPlayerId = player.id;
    attachPlayer(room, player);
    ack(cb, { ok: true, token: player.token, me: meState(player), state: publicState(room) });
  });

  on('player:join', (msg, cb) => {
    if (limited(`fail:${ip}`, 30)) return ack(cb, { ok: false, error: TOO_MANY });
    const code = String(msg?.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      hit(`fail:${ip}`, 10 * MIN);
      return ack(cb, { ok: false, error: 'No existe esa sala. Revisa el código.' });
    }

    // El token es secreto; el id de jugador es público y no sirve para entrar.
    let player = msg?.token ? [...room.players.values()].find((p) => sameSecret(msg.token, p.token)) : null;
    if (!player) {
      if (!cleanName(msg?.name)) return ack(cb, { ok: false, error: 'Escribe tu nombre.' });
      if (room.players.size >= MAX_PLAYERS) return ack(cb, { ok: false, error: 'La sala está llena.' });
      player = newPlayer(room, msg.name);
    }

    attachPlayer(room, player);
    ack(cb, { ok: true, token: player.token, me: meState(player), state: publicState(room) });
    broadcast(room);
  });

  on('player:choice', (msg) => {
    const ctx = playerCtx();
    if (!ctx) return;
    const { room, player } = ctx;
    if (!['won', 'ended'].includes(room.status) || msg?.round !== room.round) return;
    if (!['keep', 'new'].includes(msg.choice)) return;
    player.choice = msg.choice;
    updateNextRound(room);
    sendMe(player);
    broadcast(room);
  });

  on('player:reroll', (_, cb) => {
    const ctx = playerCtx();
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.status !== 'lobby') return ack(cb, { ok: false });
    player.tabla = newTabla();
    player.marks = new Set();
    sendMe(player);
    ack(cb, { ok: true });
  });

  on('player:mark', (msg, cb) => {
    const ctx = playerCtx();
    if (!ctx) return ack(cb, { ok: false });
    const { room, player } = ctx;
    const id = Number(msg?.cardId);
    if (!['playing', 'paused'].includes(room.status) || !player.tabla.includes(id)) return ack(cb, { ok: false });
    if (player.marks.has(id)) {
      player.marks.delete(id);
    } else {
      if (!room.called.includes(id)) return ack(cb, { ok: false, reason: 'not-called' });
      player.marks.add(id);
    }
    ack(cb, { ok: true, marks: [...player.marks] });
    for (const sid of player.sockets) if (sid !== socket.id) io.to(sid).emit('me', meState(player));
    broadcastSoon(room);
  });

  on('player:claim', (_, cb) => {
    const ctx = playerCtx();
    if (!ctx) return ack(cb, { ok: false });
    const { room, player } = ctx;
    if (!['playing', 'paused'].includes(room.status)) return ack(cb, { ok: false, reason: 'no-game' });
    if (!allow(`claim:${player.id}`, 1, 2000)) return ack(cb, { ok: false, reason: 'wait' });
    const pattern = winningPattern(room, player);
    if (!pattern) {
      ack(cb, { ok: false, reason: 'bad' });
      io.to(`room:${room.code}`).emit('falseClaim', { name: player.name });
      return;
    }
    clearTimer(room);
    player.wins++;
    room.status = 'won';
    room.winner = {
      playerId: player.id, name: player.name, tabla: player.tabla,
      marks: [...player.marks], pattern, cardCount: room.called.length,
    };
    ack(cb, { ok: true });
    broadcast(room);
  });

  on('disconnect', () => {
    hits.delete(`ev:${socket.id}`);
    leave();
  });
});

// Limpia salas abandonadas.
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.hostSockets.size > 0 || [...room.players.values()].some((p) => p.sockets.size > 0);
    if (!anyone && now - room.lastActivity > ROOM_TTL_MS) {
      clearTimer(room);
      clearTimeout(room.hostTimer);
      rooms.delete(code);
    }
  }
  for (const [key, h] of hits) if (now >= h.reset) hits.delete(key);
}, 30 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`🎴 Lotería lista en http://localhost:${PORT}`);
  console.log(`   Tele (cantor opcional):  http://localhost:${PORT}/tv.html`);
  if (PUBLIC_URL) console.log(`   URL pública:    ${PUBLIC_URL}`);
});
