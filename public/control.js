(() => {
  const $ = (id) => document.getElementById(id);
  papelPicado($('picado'));
  const q = new URLSearchParams(location.search);
  const code = (q.get('sala') || '').toUpperCase();
  const storageKey = 'loteria-control-' + code;
  let key = new URLSearchParams(location.hash.slice(1)).get('key');
  history.replaceState(null, '', location.pathname + '?sala=' + encodeURIComponent(code));
  try {
    if (key) sessionStorage.setItem(storageKey, key);
    else key = sessionStorage.getItem(storageKey);
  } catch {}
  $('code').textContent = code;
  const socket = io({ transports: ['websocket'] });
  let state = null;

  socket.on('connect', () => socket.emit('host:attach', { code, hostKey: key }, (res) => {
    if (!res.ok) { document.querySelector('.wrap').innerHTML = '<h1>Ese control ya no sirve</h1><p>Vuelve a escanear el código desde la tele.</p>'; return; }
    render(res.state);
  }));
  document.querySelectorAll('.closeRoom').forEach(btn => {
    btn.onclick = () => {
      if (confirm('¿Cerrar la sala para todos? Se perderán las tablas y el marcador.')) socket.emit('host:close');
    };
  });
  socket.on('room:closed', () => {
    try { sessionStorage.removeItem(storageKey); } catch {}
    socket.disconnect();
    document.querySelector('.wrap').innerHTML = '<h1>Sala cerrada</h1><p>Escanea el nuevo código si quieres controlar otra sala.</p>';
  });
  socket.on('state', render);
  socket.on('falseClaim', ({ name }) => toast(`🤥 ${name} gritó lotería falsa`));

  const emit = (e, d) => socket.emit(e, d);
  $('startBtn').onclick = () => emit('host:start');
  $('pauseBtn').onclick = () => emit(state.status === 'paused' ? 'host:resume' : 'host:pause');
  $('nextBtn').onclick = () => emit('host:next');
  $('endBtn').onclick = () => { if (confirm('¿Terminar la ronda sin ganador?')) emit('host:end'); };
  const syncMode = setupModePickers(socket);
  $('speedSeg').onclick = (e) => e.target.dataset.s && emit('host:settings', { interval: +e.target.dataset.s });
  $('verseSeg').onclick = (e) => e.target.dataset.v && emit('host:settings', { verses: e.target.dataset.v === '1' });
  $('easySeg').onclick = (e) => e.target.dataset.e && emit('host:settings', { easy: e.target.dataset.e === '1' });
  $('players').onclick = (e) => {
    const id = e.target.dataset.kick;
    if (id && confirm('¿Sacar a este jugador?')) emit('host:kick', { playerId: id });
  };

  const segOn = (el, a, v) => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset[a] === String(v)));

  function render(s) {
    state = s;
    showNextRound(s);
    const st = s.status, active = st === 'playing' || st === 'paused', done = st === 'won' || st === 'ended';
    $('startBtn').classList.toggle('hidden', st !== 'lobby');
    $('pauseBtn').classList.toggle('hidden', !active);
    $('nextBtn').classList.toggle('hidden', !active);
    $('endBtn').classList.toggle('hidden', !active);
    $('pauseBtn').textContent = st === 'paused' ? '▶ Seguir' : '⏸ Pausar';
    $('gameOptions').hidden = done;
    $('modeLabel').textContent = done ? 'Próxima ronda' : 'Para ganar';
    syncMode(s);
    segOn($('speedSeg'), 's', s.settings.interval);
    segOn($('verseSeg'), 'v', s.settings.verses ? 1 : 0);
    segOn($('easySeg'), 'e', s.settings.easy ? 1 : 0);

    const n = s.called.length;
    $('cur').innerHTML = n ? cardHTML(s.called[n - 1]) : '';
    $('curName').textContent = n ? CARD_BY_ID[s.called[n - 1]].name : (st === 'lobby' ? 'Sala de espera' : '—');
    const label = { lobby: 'Esperando jugadores', playing: 'Cantando', paused: 'En pausa', won: `¡Ganó ${s.winner?.name || ''}!`, ended: 'Ronda terminada' }[st];
    $('sub').textContent = `${label} · ${n}/${s.deckSize} cartas · ${s.modeName}`;

    $('players').innerHTML = s.players.length ? s.players.map((p) =>
      `<div class="pl"><span>${p.connected ? '🟢' : '⚪'} ${esc(p.name)} · ${p.marks}/16 ${p.wins ? '· 🏆 ' + p.wins : ''}</span>
       ${done ? (p.ready ? '✓ Listo' : '') : `<button class="x" data-kick="${p.id}">✕</button>`}</div>`).join('') : '<em>Nadie todavía</em>';
  }
})();
