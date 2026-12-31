(() => {
  const $ = (id) => document.getElementById(id);
  papelPicado($('picado'));
  $('fan').innerHTML = [1, 23, 48].map((id) => `<div>${cardHTML(id)}</div>`).join('');

  const params = new URLSearchParams(location.search);
  let code = (params.get('sala') || '').toUpperCase();
  // Con un enlace de invitación solo hace falta el nombre.
  if (code) { $('codeIn').value = code; $('join').classList.add('invited'); }
  try { $('nameIn').value = sessionStorage.getItem('loteria-name') || ''; } catch {}

  const socket = io({ transports: ['websocket'] });
  let me = null, state = null, joined = false, lastN = -1, lastStatus = null, lastRound = -1, wasHost = false;
  let base = location.origin;
  publicBase().then((b) => { base = b; if (state) renderLobby(state); });
  const tokenKey = () => 'loteria-token-' + code;
  const inviteLink = () => `${base}/?sala=${code}`;

  // ---------- Voz ----------
  // Cada celular canta las cartas. El silencio se recuerda en este navegador.
  const cantor = createCantor();
  cantor.pick();
  let mutedPref = null;
  try { mutedPref = localStorage.getItem('loteria-mute'); } catch {}
  const isMuted = () => (mutedPref === null ? false : mutedPref === '1');
  function drawSound() {
    const on = cantor.supported && cantor.unlocked && !isMuted();
    cantor.muted = !on;
    $('soundBtn').textContent = on ? '🔊' : '🔇';
    $('soundBtn').classList.toggle('off', !on);
    $('soundBtn').setAttribute('aria-label', on ? 'Silenciar' : 'Activar sonido');
    $('soundBtn').dataset.on = on ? '1' : '0';
  }
  function setMuted(m) {
    mutedPref = m ? '1' : '0';
    try { localStorage.setItem('loteria-mute', mutedPref); } catch {}
    if (m) cantor.stop();
    drawSound();
  }
  $('soundBtn').onclick = () => {
    if (!cantor.supported) return toast('Este navegador no tiene voz 😕');
    if ($('soundBtn').dataset.on === '1') return setMuted(true);
    cantor.unlock();
    setMuted(false);
    cantor.speak('¡Sonido activado!', 1);
  };
  // El navegador solo deja hablar después de un toque; cualquiera sirve.
  document.addEventListener('click', () => {
    if (cantor.unlocked) return;
    cantor.unlock();
    drawSound();
  });
  drawSound();

  // ---------- Entrar ----------
  function enter(res) {
    try { sessionStorage.setItem(tokenKey(), res.token); sessionStorage.setItem('loteria-name', res.me.name); } catch {}
    joined = true;
    history.replaceState(null, '', '?sala=' + code);
    $('join').classList.add('hidden');
    $('top').classList.remove('hidden');
    me = res.me; render(res.state);
    keepAwake();
  }

  function showJoin(error) {
    joined = false; me = null; state = null; lastN = -1; lastStatus = null;
    for (const id of ['top', 'lobby', 'play']) $(id).classList.add('hidden');
    $('result').classList.remove('show');
    $('join').classList.remove('hidden', 'invited');
    $('err').textContent = error || '';
  }

  function join(auto) {
    const name = $('nameIn').value.trim();
    code = ($('codeIn').value || code).trim().toUpperCase();
    let token = null;
    try { token = sessionStorage.getItem(tokenKey()); } catch {}
    if (!auto && !name && !token) { $('err').textContent = 'Escribe tu nombre 🙂'; return; }
    if (!code) { $('err').textContent = 'Escribe el código de la sala o crea una nueva.'; $('codeIn').focus(); return; }
    socket.emit('player:join', { code, name, token }, (res) => {
      if (res.ok) return enter(res);
      if (!auto) { $('err').textContent = res.error; $('join').classList.remove('invited'); return; }
      if (joined) showJoin(res.error);
    });
  }

  function create() {
    const name = $('nameIn').value.trim();
    if (!name) { $('err').textContent = 'Escribe tu nombre 🙂'; return; }
    socket.emit('player:create', { name }, (res) => {
      if (!res.ok) { $('err').textContent = res.error; return; }
      code = res.state.code;
      enter(res);
    });
  }
  $('joinBtn').onclick = () => join(false);
  $('createBtn').onclick = create;
  $('nameIn').onkeydown = (e) => { if (e.key === 'Enter') ($('codeIn').value || code ? join(false) : create()); };
  $('codeIn').onkeydown = (e) => { if (e.key === 'Enter') join(false); };

  socket.on('connect', () => {
    $('banner').classList.add('hidden');
    // Si ya estabas en esta sala, vuelves directo con tu misma tabla.
    let token = null; try { token = code && sessionStorage.getItem(tokenKey()); } catch {}
    if (joined || token) join(true);
  });
  socket.on('disconnect', () => { if (joined) $('banner').classList.remove('hidden'); });
  socket.on('state', render);
  socket.on('me', (m) => { me = m; drawTabla(); });
  socket.on('room:closed', () => {
    try { sessionStorage.removeItem(tokenKey()); } catch {}
    cantor.stop();
    location.replace('/?cerrada=1');
  });
  if (params.has('cerrada')) $('err').textContent = 'El anfitrión cerró la sala.';
  socket.on('kicked', () => {
    try { sessionStorage.removeItem(tokenKey()); } catch {}
    showJoin('Te sacaron de la sala.');
  });
  socket.on('falseClaim', ({ name }) => {
    if (!me || name === me.name) return;
    toast(`🤥 ${name} gritó lotería… ¡pero no!`);
    cantor.speak(`¡Uy! ${name}, todavía no es lotería.`, 1);
  });

  // ---------- Invitar ----------
  async function share() {
    const url = inviteLink();
    if (navigator.share) {
      try { await navigator.share({ title: 'Lotería', text: '¡Vente a jugar lotería conmigo! 🎴', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('¡Enlace copiado! Pégalo en el chat de la familia.'); }
    catch { toast(url, 6000); }
  }
  $('shareBtn').onclick = share;
  $('shareBtn2').onclick = share;

  // ---------- Anfitrión ----------
  const emit = (ev, data) => socket.emit(ev, data);
  const syncMode = setupModePickers(socket);
  $('startBtn').onclick = () => emit('host:start');
  $('pauseBtn').onclick = () => emit(state.status === 'paused' ? 'host:resume' : 'host:pause');
  $('nextBtn').onclick = () => emit('host:next');
  $('endBtn').onclick = () => { if (confirm('¿Terminar esta ronda sin ganador?')) emit('host:end'); };
  const speedClick = (e) => e.target.dataset.s && emit('host:settings', { interval: +e.target.dataset.s });
  $('speedSeg').onclick = speedClick; $('speedSeg2').onclick = speedClick;
  $('verseSeg').onclick = (e) => e.target.dataset.v && emit('host:settings', { verses: e.target.dataset.v === '1' });
  $('easySeg').onclick = (e) => e.target.dataset.e && emit('host:settings', { easy: e.target.dataset.e === '1' });
  $('players').onclick = (e) => {
    const id = e.target.dataset.kick;
    if (id && confirm('¿Sacar a este jugador?')) emit('host:kick', { playerId: id });
  };
  document.querySelectorAll('.closeRoom').forEach((btn) => {
    btn.onclick = () => {
      if (confirm('¿Cerrar la sala para todos? Se perderán las tablas y el marcador.')) emit('host:close');
    };
  });
  const segOn = (el, a, v) => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset[a] === String(v)));

  // ---------- Jugar ----------
  // Tocar una carta = poner o quitar frijolito
  $('tabla').onclick = (e) => {
    const cell = e.target.closest('.cell');
    if (!cell || !state || !['playing', 'paused'].includes(state.status)) return;
    const id = +cell.dataset.id;
    socket.emit('player:mark', { cardId: id }, (res) => {
      if (res.ok) { me.marks = res.marks; drawTabla(); if (navigator.vibrate) navigator.vibrate(15); }
      else if (res.reason === 'not-called') {
        cell.classList.remove('shake'); void cell.offsetWidth; cell.classList.add('shake');
        toast(`${CARD_BY_ID[id].name} todavía no sale 😉`, 1600);
      }
    });
  };

  $('lotBtn').onclick = () => {
    socket.emit('player:claim', null, (res) => {
      if (res.ok) return;
      if (res.reason === 'bad') { toast('Mmm… todavía no tienes lotería. ¡Revisa tus frijolitos!', 3000); if (navigator.vibrate) navigator.vibrate([60, 60, 60]); }
    });
  };
  $('choices').onclick = (e) => {
    const choice = e.target.dataset.choice;
    if (choice && socket.connected) socket.emit('player:choice', { choice, round: state.round });
  };
  $('rerollBtn').onclick = () => socket.emit('player:reroll');

  function drawTabla() {
    if (!me) return;
    const hint = state && state.settings.easy ? new Set(state.called) : null;
    for (const button of $('choices').children) {
      button.setAttribute('aria-pressed', String(button.dataset.choice === me.choice));
    }
    const key = me.tabla.join(',');
    const preview = $('lobbyTabla');
    if (preview.dataset.cards !== key) {
      preview.innerHTML = tablaHTML(me.tabla, []);
      preview.dataset.cards = key;
    }
    const board = $('tabla');
    if (board.dataset.cards !== key) {
      board.innerHTML = tablaHTML(me.tabla, me.marks);
      board.dataset.cards = key;
    }
    for (const cell of board.children) {
      const id = Number(cell.dataset.id);
      const marked = me.marks.includes(id);
      if (cell.classList.contains('marked') !== marked) {
        cell.classList.toggle('marked', marked);
        cell.setAttribute('aria-pressed', String(marked));
      }
      cell.classList.toggle('hint', !marked && !!hint?.has(id));
    }
    $('meName').textContent = (state && state.hostId === me.id ? '👑 ' : '🎴 ') + me.name;
    // ¿Ya tienes con qué ganar? El botón late.
    $('lotBtn').classList.toggle('pulse', !!state && ['playing', 'paused'].includes(state.status) && hasWin());
  }

  function hasWin() {
    return !!LOTERIA_RULES.winningPattern(state.settings.mode, me.tabla, new Set(me.marks));
  }

  function renderLobby(s) {
    const link = inviteLink();
    $('code').textContent = s.code;
    $('url').textContent = link.replace(/^https?:\/\//, '');
    const qr = '/qr.svg?data=' + encodeURIComponent(link);
    if ($('qr').getAttribute('src') !== qr) $('qr').src = qr;
    const isHost = !!me && s.hostId === me.id;
    $('pcount').textContent = `(${s.players.length})`;
    $('players').innerHTML = s.players.map((p) => {
      const kick = isHost && p.id !== me.id ? `<button data-kick="${p.id}" aria-label="Sacar a ${esc(p.name)}">✕</button>` : '';
      return `<span class="chip ${p.connected ? '' : 'off'}">${p.id === s.hostId ? '👑' : '🎴'} ${esc(p.name)}${kick}</span>`;
    }).join('');
    const host = s.players.find((p) => p.id === s.hostId);
    $('waitMsg').textContent = host ? `Esperando a que ${host.name} empiece el juego…` : 'Esperando a que empiece el juego…';
    segOn($('speedSeg'), 's', s.settings.interval);
    segOn($('verseSeg'), 'v', s.settings.verses ? 1 : 0);
    segOn($('easySeg'), 'e', s.settings.easy ? 1 : 0);
  }

  function sing(s) {
    const n = s.called.length;
    const newRound = s.round !== lastRound;
    // Al entrar a media ronda no se canta lo que ya salió.
    const first = lastStatus === null;
    if (newRound) lastRound = s.round;
    if (first) return;
    if (newRound && n === 0 && s.status === 'playing' && s.settings.verses) cantor.speak('¡Se va y se corre, con la vieja del garrote!', 1);
    else if (n > lastN && n > 0) cantor.speak(announcement(CARD_BY_ID[s.called[n - 1]], s.settings.verses));
    if (s.status === 'won' && lastStatus !== 'won' && s.winner) {
      cantor.speak(me && s.winner.playerId === me.id ? '¡Lotería! ¡Ganaste!' : `¡Lotería! ¡Ganó ${s.winner.name}!`, 1);
    }
  }

  function render(s) {
    if (!s || !joined) return;
    if (s.round !== lastRound) lastN = Math.min(lastN, 0);
    state = s;
    const isHost = !!me && s.hostId === me.id;
    if (isHost && !wasHost && lastStatus !== null) toast('Ahora tú eres el anfitrión 👑', 3500);
    wasHost = isHost;
    document.body.classList.toggle('is-host', isHost);
    showNextRound(s);
    syncMode(s);
    sing(s);

    const n = s.called.length;
    const lobby = s.status === 'lobby';
    const active = ['playing', 'paused'].includes(s.status);
    $('lobby').classList.toggle('hidden', !lobby);
    $('play').classList.toggle('hidden', lobby);
    if (lobby) renderLobby(s);
    $('modeTxt').textContent = 'Se juega: ' + s.modeName;
    $('lotBtn').disabled = !active;
    $('pauseBtn').textContent = s.status === 'paused' ? '▶ Seguir' : '⏸ Pausar';
    for (const id of ['pauseBtn', 'nextBtn', 'endBtn']) $(id).disabled = !active;
    segOn($('speedSeg2'), 's', s.settings.interval);

    if (n === 0) {
      $('cur').innerHTML = '';
      $('curName').textContent = '¡Se va y se corre…!';
      $('curSub').textContent = '';
      $('prev').innerHTML = '';
    } else {
      const id = s.called[n - 1];
      if (n !== lastN) $('cur').innerHTML = `<div class="flip">${cardHTML(id)}</div>`;
      $('curName').textContent = CARD_BY_ID[id].name;
      $('curSub').textContent = `Carta ${n} de ${s.deckSize}` + (s.status === 'paused' ? ' · en pausa' : '');
      if (n !== lastN) $('prev').innerHTML = s.called.slice(Math.max(0, n - 3), n - 1).reverse().map((p) => `<div>${cardHTML(p)}</div>`).join('');
      if (n > lastN && me && me.tabla.includes(id) && navigator.vibrate) navigator.vibrate(40);
    }
    lastN = n;
    $('msg').textContent = s.status === 'paused' ? '⏸ El juego está en pausa' : '';

    // Resultado
    const done = s.status === 'won' || s.status === 'ended';
    $('result').classList.toggle('show', done);
    if (done && lastStatus !== s.status) {
      const w = s.winner;
      if (w && me && w.playerId === me.id) {
        $('resTitle').textContent = '¡GANASTE!';
        $('resText').textContent = `¡Lotería en ${w.cardCount} cartas! 🎉`;
        confetti($('result'));
        if (navigator.vibrate) navigator.vibrate([100, 50, 100, 50, 300]);
      } else if (w) {
        $('resTitle').textContent = '¡Lotería!';
        $('resText').textContent = `Ganó ${w.name}. ¡A la próxima!`;
      } else {
        $('resTitle').textContent = 'Fin de la ronda';
        $('resText').textContent = 'Elige tu tabla para la próxima ronda.';
      }
    }
    lastStatus = s.status;
    drawTabla();
  }

  // Que la pantalla no se apague mientras juegas
  let lock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => (lock = null); } } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && joined) keepAwake(); });
})();
