(() => {
  const $ = (id) => document.getElementById(id);
  papelPicado($('picado'));
  window.addEventListener('resize', () => papelPicado($('picado')));

  const socket = io({ transports: ['websocket'] });
  let state = null, base = location.origin;
  let lastCalledCount = -1, lastRound = -1, lastStatus = null, voiceOk = false;

  // ---------- Voz ----------
  const synth = window.speechSynthesis;
  let voice = null;
  const voices = $('voices');
  let preferred = '';
  try { preferred = localStorage.getItem('loteria-voice') || ''; } catch {}
  function voiceScore(v) {
    const quality = /natural|premium|enhanced|neural|mejorada/i.test(v.name);
    return (quality ? 4 : 0) + (/^es[-_]mx/i.test(v.lang) ? 2 : 0);
  }
  function pickVoice() {
    const list = synth.getVoices().filter(v => /^es([-_]|$)/i.test(v.lang))
      .sort((a,b) => voiceScore(b) - voiceScore(a));
    voices.replaceChildren(new Option(list.length ? 'Automática · ' + list[0].name : 'Automática', ''));
    for (const v of list) voices.add(new Option(v.name + ' · ' + v.lang, v.voiceURI));
    voice = list.find(v => v.voiceURI === preferred) || list[0] || null;
    voices.value = voice?.voiceURI === preferred ? preferred : '';
  }
  if (synth) {
    pickVoice();
    synth.onvoiceschanged = pickVoice;
    voices.onchange = () => {
      preferred = voices.value;
      try { localStorage.setItem('loteria-voice', preferred); } catch {}
      pickVoice();
    };
    $('preview').onclick = () => { unlockVoice(); speak(announcement(CARD_BY_ID[1], state?.settings.verses ?? true)); };
  } else {
    voices.parentElement.textContent = 'Este navegador no admite voz.';
  }
  function announcement(card, verses) {
    return verses ? `${card.verse}... ¡${card.name}!` : `¡${card.name}!`;
  }
  function speak(text, rate = 0.95) {
    if (!synth || !voiceOk) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice ? voice.lang : 'es-MX';
    if (voice) u.voice = voice;
    u.rate = rate; u.pitch = 1;
    u.onerror = e => {
      if (!['canceled', 'interrupted'].includes(e.error)) toast('No se pudo reproducir la voz. Prueba otra voz.');
    };
    synth.speak(u);
  }
  function unlockVoice() {
    voiceOk = true;
    $('voiceBtn').classList.add('hidden');
    if (synth) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); }
  }
  $('voiceBtn').onclick = () => { unlockVoice(); speak('¡Listo! La voz está activada.'); };

  // ---------- Conexión ----------
  const saved = () => { try { return JSON.parse(sessionStorage.getItem('loteria-host') || 'null'); } catch { return null; } };
  const save = (v) => { try { sessionStorage.setItem('loteria-host', JSON.stringify(v)); } catch {} };

  function onHosted(res) {
    if (!res.ok) { toast(res.error || 'No se pudo crear la sala.', 8000); return; }
    save({ code: res.code, hostKey: res.hostKey });
    const join = `${base}/?sala=${res.code}`;
    $('code').textContent = res.code;
    $('code2').textContent = res.code;
    $('url').textContent = join.replace(/^https?:\/\//, '');
    $('qr').src = $('qrMini').src = '/qr.svg?data=' + encodeURIComponent(join);
    $('ctrlQr').removeAttribute('src');
    socket.emit('host:qr', null, (url) => {
      if (url) $('ctrlQr').src = url;
      else toast('No se pudo generar el QR del control.');
    });
    render(res.state);
  }
  function createRoom() { socket.emit('host:create', null, onHosted); }

  socket.on('connect', async () => {
    base = await publicBase();
    const s = saved();
    if (s) socket.emit('host:attach', s, (res) => (res.ok ? onHosted(res) : createRoom()));
    else createRoom();
  });
  document.querySelectorAll('.closeRoom').forEach(btn => {
    btn.onclick = () => {
      if (confirm('¿Cerrar la sala para todos? Se perderán las tablas y el marcador.')) socket.emit('host:close');
    };
  });
  socket.on('room:closed', () => {
    socket.disconnect();
    if (synth) synth.cancel();
    save(null);
    document.body.innerHTML = '<main style="text-align:center;padding-top:30vh"><h1>Sala cerrada</h1><a class="btn green" href="/tv.html">Crear otra sala</a></main>';
  });
  socket.on('state', render);
  socket.on('falseClaim', ({ name }) => {
    toast(`🤥 ¡${name} gritó lotería… pero todavía no!`, 3500);
    speak(`¡Uy! ${name}, todavía no es lotería.`);
  });

  // ---------- Acciones ----------
  const emit = (ev, data) => socket.emit(ev, data);
  $('startBtn').onclick = () => { unlockVoice(); emit('host:start'); };
  $('pauseBtn').onclick = () => { unlockVoice(); emit(state.status === 'paused' ? 'host:resume' : 'host:pause'); };
  $('nextBtn').onclick = () => { unlockVoice(); emit('host:next'); };
  $('endBtn').onclick = () => { if (confirm('¿Terminar esta ronda sin ganador?')) emit('host:end'); };
  $('newRoomBtn').onclick = () => { if (confirm('¿Crear una sala nueva? Los jugadores tendrán que volver a entrar.')) { sessionStorage.removeItem('loteria-host'); location.reload(); } };
  const showCtrl = () => $('ctrlBox').classList.add('show');
  $('ctrlBtn1').onclick = showCtrl; $('ctrlBtn2').onclick = showCtrl;
  $('ctrlClose').onclick = () => $('ctrlBox').classList.remove('show');

  const syncMode = setupModePickers(socket);
  const speedClick = (e) => { const s = e.target.dataset.s; if (s) emit('host:settings', { interval: +s }); };
  $('speedSeg').onclick = speedClick; $('speedSeg2').onclick = speedClick;
  $('verseSeg').onclick = (e) => { if (e.target.dataset.v) emit('host:settings', { verses: e.target.dataset.v === '1' }); };
  $('easySeg').onclick = (e) => { if (e.target.dataset.e) emit('host:settings', { easy: e.target.dataset.e === '1' }); };

  document.addEventListener('keydown', (e) => {
    if (!state) return;
    if (e.code === 'Space' && ['playing', 'paused'].includes(state.status)) { e.preventDefault(); $('pauseBtn').click(); }
    if (e.code === 'ArrowRight') $('nextBtn').click();
  });

  // ---------- Pintar ----------
  function segOn(el, attr, val) {
    el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset[attr] === String(val)));
  }

  function render(s) {
    if (!s) return;
    const prev = state;
    state = s;
    showNextRound(s);
    const inGame = ['playing', 'paused', 'won', 'ended'].includes(s.status);
    $('lobby').classList.toggle('hidden', inGame);
    $('game').classList.toggle('hidden', !inGame);

    syncMode(s);
    segOn($('speedSeg'), 's', s.settings.interval);
    segOn($('speedSeg2'), 's', s.settings.interval);
    segOn($('verseSeg'), 'v', s.settings.verses ? 1 : 0);
    segOn($('easySeg'), 'e', s.settings.easy ? 1 : 0);

    // Jugadores (sala de espera)
    $('pcount').textContent = s.players.length ? `(${s.players.length})` : '';
    $('lobbyPlayers').innerHTML = s.players.length
      ? s.players.map((p) => `<span class="chip ${p.connected ? '' : 'off'}">🎴 ${esc(p.name)}</span>`).join('')
      : '<span class="empty">Todavía no entra nadie… ¡escaneen el código!</span>';
    $('startBtn').disabled = s.players.length === 0;

    if (inGame) renderGame(s, prev);

    // Ganador
    const showWin = s.status === 'won' || s.status === 'ended';
    $('winner').classList.toggle('show', showWin);
    if (showWin) renderWinner(s, lastStatus !== s.status);
    if (inGame && !voiceOk && s.status === 'playing') $('voiceBtn').classList.remove('hidden');
    lastStatus = s.status;
  }

  function renderGame(s, prev) {
    const called = s.called;
    const n = called.length;
    $('modeLabel').textContent = `Se juega: ${s.modeName}`;
    $('count').textContent = n ? `Carta ${n} de ${s.deckSize}` : `Ronda ${s.round}`;
    $('pausedBadge').classList.toggle('hidden', s.status !== 'paused');
    $('pauseBtn').textContent = s.status === 'paused' ? '▶ Seguir' : '⏸ Pausar';

    const newRound = s.round !== lastRound;
    if (newRound) { lastRound = s.round; lastCalledCount = 0; }

    if (n === 0) {
      $('bigWrap').innerHTML = `<div class="waiting">¡Se va y se corre…!</div>`;
      $('verse').textContent = s.settings.verses ? 'con la vieja del garrote 🎶' : '';
      if (newRound && s.settings.verses && s.status === 'playing') speak('¡Se va y se corre, con la vieja del garrote!', 1);
    } else {
      const id = called[n - 1];
      const c = CARD_BY_ID[id];
      if (n !== lastCalledCount) $('bigWrap').innerHTML = `<div class="big flip">${cardHTML(id)}</div>`;
      $('verse').textContent = s.settings.verses ? `“${c.verse}”` : '';
      if (n > lastCalledCount) speak(announcement(c, s.settings.verses));
    }
    lastCalledCount = n;

    // Tablero de cartas cantadas (en orden de la baraja, para revisar fácil)
    const on = new Set(called);
    const last = called[n - 1];
    const board = $('board');
    if (!board.children.length) board.innerHTML = CARDS.map((c) => `<div class="m" data-id="${c.id}">${cardHTML(c.id)}</div>`).join('');
    for (const el of board.children) {
      const id = +el.dataset.id;
      el.classList.toggle('on', on.has(id));
      el.classList.toggle('last', id === last);
    }

    // Jugadores con avance
    $('strip').innerHTML = s.players.map((p) => {
      const pct = Math.round((p.marks / 16) * 100);
      return `<span class="chip ${p.connected ? '' : 'off'}">${esc(p.name)}
        <span class="bar"><i style="width:${pct}%"></i></span>${p.wins ? `<span class="wins">🏆 ${p.wins}</span>` : ''}</span>`;
    }).join('');
  }

  function renderWinner(s, isNew) {
    const w = s.winner;
    if (w) {
      $('winTitle').textContent = '¡LOTERÍA!';
      $('winWho').textContent = `🎉 ¡Ganó ${w.name}! (en ${w.cardCount} cartas)`;
      $('winTabla').className = 'tabla';
      $('winTabla').innerHTML = tablaHTML(w.tabla, w.marks, { pattern: w.pattern });
      if (isNew) { confetti($('winner')); speak(`¡Lotería! ¡Ganó ${w.name}!`, 1); }
    } else {
      $('winTitle').textContent = 'Fin de la ronda';
      $('winWho').textContent = 'Nadie ganó esta vez';
      $('winTabla').className = '';
      $('winTabla').innerHTML = '';
    }
    const sorted = [...s.players].sort((a, b) => b.wins - a.wins);
    $('score').innerHTML = sorted.map((p) => `<span class="chip">${esc(p.name)} <span class="wins">🏆 ${p.wins}</span></span>`).join('');
  }
})();
