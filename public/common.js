// Utilidades compartidas por la tele, el control y los celulares.
const CARDS = window.LOTERIA_CARDS;
const CARD_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));

function cardHTML(id) {
  const card = CARD_BY_ID[id];
  if (!card) return '';
  // WebP pesa un tercio menos; el JPG queda para navegadores de tele viejos.
  return `<picture class="card-pic"><source srcset="/cartas/${card.id}.webp" type="image/webp">`
    + `<img class="card-art" src="/cartas/${card.id}.jpg" width="560" height="1003" alt="${card.name}" draggable="false"></picture>`;
}

// El cantor usa la voz en español del navegador. Los navegadores solo dejan
// hablar después de que la persona toca la pantalla, por eso hay que desbloquearlo.
function createCantor() {
  const synth = window.speechSynthesis;
  const cantor = { supported: !!synth, unlocked: false, muted: false, voice: null, voices: [], preferred: '', onvoices: null };
  const score = (v) => (/natural|premium|enhanced|neural|mejorada/i.test(v.name) ? 4 : 0) + (/^es[-_]mx/i.test(v.lang) ? 2 : 0);
  cantor.pick = () => {
    if (!synth) return;
    cantor.voices = synth.getVoices().filter(v => /^es([-_]|$)/i.test(v.lang)).sort((a, b) => score(b) - score(a));
    cantor.voice = cantor.voices.find(v => v.voiceURI === cantor.preferred) || cantor.voices[0] || null;
    if (cantor.onvoices) cantor.onvoices();
  };
  cantor.unlock = () => {
    cantor.unlocked = true;
    if (synth) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); }
  };
  cantor.stop = () => { if (synth) synth.cancel(); };
  cantor.speak = (text, rate = 0.95) => {
    if (!synth || !cantor.unlocked || cantor.muted) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = cantor.voice ? cantor.voice.lang : 'es-MX';
    if (cantor.voice) u.voice = cantor.voice;
    u.rate = rate; u.pitch = 1;
    // El aviso sale una vez; repetirlo en cada carta no ayuda.
    u.onerror = e => {
      if (['canceled', 'interrupted'].includes(e.error) || cantor.failed) return;
      cantor.failed = true;
      toast('No se pudo reproducir la voz.');
    };
    synth.speak(u);
  };
  if (synth) synth.onvoiceschanged = cantor.pick;
  return cantor;
}

function announcement(card, verses) {
  return verses ? `${card.verse}... ¡${card.name}!` : `¡${card.name}!`;
}

function papelPicado(el) {
  const colors = ['#e8453c', '#ff8a1f', '#f4bf1d', '#2fae66', '#13a8a0', '#3a78d4', '#8a56d6', '#e8458f'];
  const n = Math.ceil(window.innerWidth / 70) + 1;
  el.innerHTML = Array.from({ length: n }, (_, i) => `<span style="background:${colors[i % colors.length]}"></span>`).join('');
}

function toast(msg, ms = 2600) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function confetti(container, n = 90) {
  const colors = ['#e8453c', '#ff8a1f', '#f4bf1d', '#2fae66', '#13a8a0', '#3a78d4', '#8a56d6', '#e8458f'];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    s.className = 'confeti';
    s.style.left = Math.random() * 100 + '%';
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = Math.random() * 1.2 + 's';
    s.style.animationDuration = 2.4 + Math.random() * 2 + 's';
    s.style.transform = `rotate(${Math.random() * 360}deg)`;
    frag.appendChild(s);
  }
  container.appendChild(frag);
  setTimeout(() => container.querySelectorAll('.confeti').forEach((x) => x.remove()), 5500);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

async function publicBase() {
  try {
    const r = await fetch('/api/config');
    const j = await r.json();
    if (j.publicUrl) return j.publicUrl;
  } catch {}
  return location.origin;
}

function tablaHTML(tabla, marks, opts = {}) {
  const m = new Set(marks);
  const pat = new Set(opts.pattern || []);
  return tabla.map((id, i) => {
    const cls = ['cell'];
    if (m.has(id)) cls.push('marked');
    if (opts.pattern) cls.push(pat.has(i) ? 'win' : 'dim');
    return `<button class="${cls.join(' ')}" data-id="${id}" aria-pressed="${m.has(id)}" aria-label="${CARD_BY_ID[id].name}">${cardHTML(id)}</button>`;
  }).join('');
}

function setupModePickers(socket) {
  const pickers = document.querySelectorAll('.modePicker');
  for (const picker of pickers) {
    for (const [mode, name] of Object.entries(LOTERIA_RULES.names)) {
      picker.add(new Option(name, mode));
    }
    picker.onchange = () => socket.emit('host:settings', { mode: picker.value });
  }
  return state => {
    for (const picker of pickers) {
      picker.value = state.settings.mode;
      picker.disabled = ['playing', 'paused'].includes(state.status);
    }
  };
}

// La cuenta es informativa. Solo el servidor puede iniciar la ronda.
let countdownTimer;
function showNextRound(state) {
  const label = document.getElementById('nextRound');
  clearInterval(countdownTimer);
  label.hidden = !['won', 'ended'].includes(state.status);
  if (label.hidden) return;
  const online = state.players.filter(p => p.connected);
  const count = online.filter(p => p.ready).length;
  const ready = `${count} de ${online.length} listos`;
  if (state.nextRoundIn == null) {
    label.textContent = ready + ' · Esperando para jugar';
    return;
  }
  const end = Date.now() + state.nextRoundIn;
  function tick() {
    const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    label.textContent = ready + ' · Próxima ronda en ' + seconds + ' s';
    if (!seconds) clearInterval(countdownTimer);
  }
  countdownTimer = setInterval(tick, 250);
  tick();
}

// Eliminar credenciales persistentes de versiones anteriores.
try {
  for (const k of Object.keys(localStorage)) {
    if (k === 'loteria-host' || k === 'loteria-name' || k.startsWith('loteria-token-')) localStorage.removeItem(k);
  }
} catch {}
