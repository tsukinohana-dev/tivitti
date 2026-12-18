// =====================================================================
// TI VITTI — INTERFACCIA
// ---------------------------------------------------------------------
// Disegna lo stato e traduce i click in chiamate all'engine.
// Tutta la logica di gioco sta in engine.js: qui c'è solo "presentazione".
// ME è l'indice del giocatore su questo schermo, BOT quello dell'avversario
// (l'IA, oppure l'altro giocatore in LAN: in LAN chi entra nella partita è 1).
//
// Animazioni: render() ridisegna tutto da zero. Per far "volare" una carta
// ci segniamo PRIMA dell'azione la posizione di partenza (queueAnim), poi
// dopo il render animiamo il nuovo elemento da lì al suo posto (tecnica FLIP:
// First, Last, Invert, Play).
// =====================================================================

const E = TivittiEngine;
const AI = TivittiAI;
const REC = TivittiRecorder; // registra le tue partite per analizzarle (recorder.js)
const LAN = TivittiLAN;      // partite contro un amico sulla stessa rete (lan.js + server.js)
const TUT = TivittiTutorial; // tutorial guidato della prima volta (tutorial.js)
let ME = 0, BOT = 1;
// Partita LAN in corso: { room, nicks, settings, remote: coda delle mosse ricevute }.
let lanGame = null;
const oppName = () => (lanGame ? lanGame.nicks[BOT] : 'IA');
const oppTo = () => (lanGame ? 'a ' + lanGame.nicks[BOT] : "all'IA");

const AI_DELAY = 800;        // ms tra un'azione e l'altra dell'IA
const FLIP_MS = 540;         // durata del giro della carta
const FLY_MS = 380;          // durata del volo verso centro/avversario
const AUTO_DRAW_DELAY = 420; // pausa prima di girare da sola la carta successiva
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';      // volo: arrivo deciso
const FLIP_EASE = 'cubic-bezier(0.3, 0.7, 0.25, 1)'; // giro: più disteso, si vede ruotare
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Semi disegnati in SVG (24×24, colore = currentColor).
const SUIT_SVG = {
  coppe:
    '<path d="M5.5 3h13c0 5.2-2.8 8.4-6.5 8.4S5.5 8.2 5.5 3z"/>' +
    '<rect x="11" y="11" width="2" height="5.5"/>' +
    '<path d="M6.5 21c0-2.4 2.4-4.6 5.5-4.6s5.5 2.2 5.5 4.6z"/>',
  denari:
    '<circle cx="12" cy="12" r="9.5"/>' +
    '<circle cx="12" cy="12" r="6" fill="none" stroke="var(--suit, #fff)" stroke-width="1.4"/>' +
    '<circle cx="12" cy="12" r="2.2" fill="var(--suit, #fff)"/>',
  spade:
    '<path d="M12 1.5l2.2 3.2V15.5H9.8V4.7z"/>' +
    '<rect x="5.5" y="15.5" width="13" height="2.2" rx="1.1"/>' +
    '<rect x="10.9" y="17.7" width="2.2" height="3"/>' +
    '<circle cx="12" cy="21.8" r="1.6"/>',
  bastoni:
    '<path d="M6.5 21.5L16.8 3.5" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" fill="none"/>' +
    '<circle cx="9.6" cy="16" r="2.3"/><circle cx="13.6" cy="9.1" r="2.3"/>' +
    '<ellipse cx="17" cy="3.6" rx="2.6" ry="2.2"/>',
};
const SHORT = { 1: 'A', 8: 'F', 9: 'C', 10: 'R' };

let state, level, busy = false;
// Scelte del menù (ricordate tra una visita e l'altra).
const saved = (k, fallback, ok) => { try { const v = localStorage.getItem(k); return ok(v) ? v : fallback; } catch { return fallback; } };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
let modeId = saved('tivitti.mode', 'classica', (v) => v in E.MODES);
let levelId = saved('tivitti.level', 'medio', (v) => v in AI.LEVELS);
let rewardId = saved('tivitti.reward', 'extra', (v) => v in E.REWARDS);
let playId = saved('tivitti.play', 'bot', (v) => v === 'bot' || v === 'lan'); // contro il bot o in LAN
let nick = saved('tivitti.nick', '', (v) => typeof v === 'string');
let menuOpen = false;
let drawToken = 0, drawStart = 0;
let callStart = 0, callOpenUntil = 0, callToken = 0; // finestra del "ti vitti"
let exp = 0;            // esperienza della sessione (prototipo del sistema EXP)
let gameId = 0;         // cambia a ogni nuova partita: ferma i turni IA rimasti a metà
let pendingAnim = null; // { fromRect, toKey, flip }
const $ = (id) => document.getElementById(id);

// --- Elementi grafici ----------------------------------------------------

const icon = (suit) => `<svg viewBox="0 0 24 24" aria-hidden="true">${SUIT_SVG[suit]}</svg>`;

// Una carta scoperta ha due facce (fronte e retro) per poterla girare in 3D.
function cardEl(card, { big = false, label = '', key = null } = {}) {
  const el = document.createElement('div');
  el.className = 'card' + (big ? ' big' : '');
  if (key) el.dataset.key = key;
  if (!card) {
    el.classList.add('empty');
    el.innerHTML = label;
  } else if (card === 'back') {
    el.classList.add('back');
  } else {
    // Figure (8, 9, 10): lettera grande + valore numerico piccolo sotto.
    const v = card.value >= 8 ? `${SHORT[card.value]}<small>${card.value}</small>` : (SHORT[card.value] || card.value);
    el.classList.add('faceup', card.suit);
    el.setAttribute('aria-label', E.cardName(card));
    // Scheda in stile fumetto: etichetta col valore, riquadro colorato con
    // l'icona del seme, fascia nera col nome (solo sulla carta grande).
    el.innerHTML =
      `<div class="face front">` +
        `<span class="tag">${v}</span>` +
        `<span class="art">${icon(card.suit)}</span>` +
        `<span class="name">${E.cardName(card)}</span>` +
      `</div><div class="face back"></div>`;
  }
  return el;
}

function makeClickable(el, fn, label) {
  el.classList.add('clickable');
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  if (label) el.setAttribute('aria-label', label);
  el.addEventListener('click', fn);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
  });
  return el;
}

// Pila: la carta in cima, con sotto (sfalsata) quella precedente.
function pile(topCard, underCard, { key, label = '', big = false, fresh = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'pile' + (big ? ' big' : '');
  if (underCard) {
    const u = cardEl(underCard, { big });
    u.classList.add('under');
    wrap.append(u);
  }
  const top = cardEl(topCard, { big, label, key });
  if (fresh) top.classList.add('fresh');
  wrap.append(top);
  return { wrap, top };
}

// hint: riga dei comandi sotto la didascalia. Se è una stringa (anche vuota)
// la riga c'è sempre, così lo slot non cambia altezza quando compare il tasto.
function slot(title, el, hint) {
  const s = document.createElement('div');
  s.className = 'slot';
  const caption = document.createElement('span');
  caption.className = 'caption label';
  caption.innerHTML = title;
  s.append(el, caption);
  if (hint !== undefined) {
    const h = document.createElement('span');
    h.className = 'hint-line';
    h.innerHTML = hint || '&nbsp;';
    s.append(h);
  }
  return s;
}

// Barretta che si svuota in `ms`, partita all'istante `start` (performance.now).
// Se non è attiva resta al suo posto, vuota: niente salti di layout.
function setTimer(bar, active, ms, start) {
  bar.classList.toggle('idle', !active);
  bar.innerHTML = active
    ? `<div style="animation-duration:${ms}ms;animation-delay:${start - performance.now()}ms"></div>`
    : '';
}

// --- Animazioni ------------------------------------------------------------

function rectOf(key) {
  const el = document.querySelector(`[data-key="${key}"]`);
  return el ? el.getBoundingClientRect() : null;
}

function queueAnim(fromKey, toKey, flip) {
  const fromRect = rectOf(fromKey);
  if (fromRect) pendingAnim = { fromRect, toKey, flip };
}

function runPendingAnim() {
  if (!pendingAnim) return;
  const { fromRect, toKey, flip } = pendingAnim;
  pendingAnim = null;
  const el = document.querySelector(`[data-key="${toKey}"]`);
  if (!el) return;
  if (REDUCED) {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
    return;
  }
  const to = el.getBoundingClientRect();
  const dx = fromRect.left - to.left;
  const dy = fromRect.top - to.top;
  const s = fromRect.width / to.width;
  const p = 'perspective(900px)';
  el.style.zIndex = 20;
  const anim = el.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scale(${s}) ${p} rotateY(${flip ? 180 : 0}deg)` },
      { transform: `translate(${dx * 0.35}px, ${dy * 0.35}px) scale(1.08) ${p} rotateY(${flip ? 60 : 0}deg)`, offset: 0.45 },
      { transform: `translate(0, 0) scale(1) ${p} rotateY(0deg)` },
    ],
    { duration: flip ? FLIP_MS : FLY_MS, easing: flip ? FLIP_EASE : EASE }
  );
  anim.onfinish = () => (el.style.zIndex = '');
}

// --- Render --------------------------------------------------------------

// Tre zone per giocatore: coperte → in gioco → usate.
// La carta in gioco è state.drawn (solo per chi è di turno).
const playingCard = (p) => (state.current === p && state.drawn ? state.drawn : null);
function usedPile(p, opts) {
  const arr = state.players[p].faceUp, n = arr.length;
  return pile(arr[n - 1] || null, arr[n - 2] || null, opts);
}

function render() {
  const myTurn = state.current === ME && !busy && state.phase !== 'over';
  const placing = myTurn && state.phase === 'place';
  const me = state.players[ME], bot = state.players[BOT];

  // IA (in alto): coperte, in gioco, usate. Le usate sono un bersaglio per te.
  const botCov = pile(bot.covered.length ? 'back' : null, bot.covered.length > 1 ? 'back' : null,
    { key: 'bot-covered', label: 'vuoto' });
  const botPlay = pile(playingCard(BOT), null, { key: 'bot-play', fresh: !!playingCard(BOT) });
  const botUsed = usedPile(BOT, { key: 'bot-used', label: 'vuoto' });
  if (placing && bot.faceUp.length) botUsed.top.classList.add('target-card');
  $('ai-row').classList.toggle('target', placing);
  $('ai-row').replaceChildren(
    // Niente riga dei suggerimenti sotto le carte avversarie: così il divisore
    // col nome sta subito sotto. Il tasto per appoggiare va nella didascalia.
    slot(`coperte <b>${bot.covered.length}</b>`, botCov.wrap),
    slot('in gioco', botPlay.wrap),
    slot(`usate <b>${bot.faceUp.length}</b>${placing ? ' <kbd>←</kbd><kbd>A</kbd>' : ''}`, botUsed.wrap),
  );

  // Centro: una scala per seme, con sotto la carta precedente della scala.
  $('center').replaceChildren(...state.suits.map((suit) => {
    const v = state.center[suit];
    const p = pile(v ? { suit, value: v } : null, v > 1 ? { suit, value: v - 1 } : null,
      { key: 'center-' + suit, label: `<span class="ghost ${suit}">${icon(suit)}</span>` });
    if (placing && state.drawn.suit === suit) p.top.classList.add('target-card');
    return slot(`<span class="suit-name">${suit}</span>`, p.wrap);
  }), Object.assign(document.createElement('span'), { className: 'hint label', innerHTML: 'Centro <kbd>↑</kbd> <kbd>W</kbd>' }));
  $('center').classList.toggle('target', placing);

  // Tu (in basso): coperte (clic = gira), in gioco (con il tempo), usate.
  const myCov = pile(me.covered.length ? 'back' : null, me.covered.length > 1 ? 'back' : null,
    { key: 'me-covered', label: me.faceUp.length ? 'rimescola' : 'vuoto' });
  if (myTurn && state.phase === 'draw') {
    // Coperto vuoto: si clicca lo stesso (si rimescolano le usate).
    makeClickable(myCov.top, act.draw, 'Gira una carta');
    myCov.top.classList.add('ready');
  }
  const myPlay = pile(playingCard(ME), null, { key: 'me-play', big: true, fresh: !!playingCard(ME), label: 'in gioco' });
  const playSlot = slot('in gioco', myPlay.wrap, placing ? '<kbd>→</kbd> <kbd>D</kbd> salta' : '');
  // Barretta sempre presente: parte a flip concluso (delay positivo) e, se la
  // pagina viene ridisegnata a metà, riparte dal punto giusto (delay negativo).
  const bar = document.createElement('div');
  bar.className = 'timer';
  setTimer(bar, placing, level.window, drawStart);
  playSlot.append(bar);
  // Scorciatoia: clic sulla carta stessa = lasciala e passa subito.
  if (placing) makeClickable(myPlay.top, act.skip, 'Lascia e passa');
  const myUsed = usedPile(ME, { key: 'me-used', label: 'vuoto' });
  $('me-row').replaceChildren(
    slot(`coperte <b>${me.covered.length}</b>`, myCov.wrap, myTurn && state.phase === 'draw' ? '<kbd>↓</kbd> <kbd>S</kbd> gira' : ''),
    playSlot,
    slot(`usate <b>${me.faceUp.length}</b>`, myUsed.wrap, ''),
  );
  // Il nome di ciascuno compare una volta sola, su un divisore tra lui e il centro.
  const myName = (lanGame ? lanGame.nicks[ME] : nick.trim()) || 'Tu';
  $('opp-name').innerHTML = `<span>${lanGame ? oppName() : `IA · ${level.label}`}</span>`;
  $('me-name').innerHTML = `<span>${myName}${myName !== 'Tu' ? ' <small>(tu)</small>' : ''}</span>`;
  $('opp-name').classList.toggle('active', state.current === BOT && state.phase !== 'over');
  $('me-name').classList.toggle('active', state.current === ME && state.phase !== 'over');

  // Stato e pulsante "ti vitti".
  let status;
  if (state.phase === 'over') {
    status = state.winner === ME ? 'Hai vinto!' : state.winner === BOT ? (lanGame ? `Ha vinto ${oppName()}.` : "L'IA ha vinto.") : 'Pareggio.';
  } else if (lanGame && lanGame.left) status = `${oppName()} ha lasciato la partita.`;
  else if (state.current === BOT || busy) status = lanGame ? `Turno di ${oppName()}…` : "Turno dell'IA…";
  else if (state.phase === 'draw') status = 'Tocca a te: gira una carta!';
  else status = TUT.active ? 'Dove la metti?' : 'Dove la metti? Il tempo scorre!';
  $('status').textContent = status;
  $('status').dataset.turn = state.phase === 'over' ? 'over' : state.current === ME && !busy ? 'me' : 'bot';
  const canCall = myTurn && state.phase === 'draw' && callOpen();
  $('tivitti').disabled = !canCall;
  setTimer($('call-timer'), canCall, level.callWindow, callStart);
  $('exp').innerHTML = `EXP <b>${exp}</b>`;
  $('mode-label').innerHTML = `${(E.MODES[state.mode] || { label: 'Tutorial' }).label} · ${E.REWARDS[state.reward].short} · ` +
    (lanGame ? `online contro <b>${oppName()}</b>` : `IA <b>${level.label}</b>`);

  // Cronaca (ultime righe, dalla più recente).
  $('log').replaceChildren(...state.log.slice(-40).reverse().map((t) => {
    const d = document.createElement('div');
    d.textContent = t;
    if (t.includes('TI VITTI')) d.className = 'hit';
    return d;
  }));

  runPendingAnim();
  if (state.phase === 'over' && REC.recording()) REC.end(state);
  $('rec').hidden = !REC.recording();

  TUT.afterRender();

  // Rete di sicurezza: se il mazzo si rompe (doppioni o carte perse) lo diciamo subito.
  const broken = E.checkIntegrity(state);
  if (broken) console.error('[Ti vitti] Mazzo rotto:', broken);
}

function banner(text, sub = '') {
  const b = $('banner');
  b.innerHTML = `<div class="banner-card"><strong>${text}</strong><small>${sub}</small></div>`;
  b.classList.remove('show');
  void b.offsetWidth; // riavvia l'animazione CSS
  b.classList.add('show');
  clearTimeout(banner.t);
  banner.t = setTimeout(() => b.classList.remove('show'), 1500);
}

// Avviso leggero: una scritta che sale dal basso e sparisce, senza coprire il tavolo.
// Per le cose secondarie (turno extra, rivincita…); il banner grande resta per il ti vitti.
function toast(text, sub = '') {
  const t = $('toast');
  t.innerHTML = `<strong>${text}</strong>${sub ? `<small>${sub}</small>` : ''}`;
  t.classList.remove('show');
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 1800);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Dove vola la carta per una mossa valida.
function targetKey(move, player) {
  if (move.type === 'center') return 'center-' + move.suit;
  if (move.type === 'opponent') return player === ME ? 'bot-used' : 'me-used';
  return player === ME ? 'me-used' : 'bot-used'; // scartata: va tra le proprie usate
}

// --- Azioni umane ---------------------------------------------------------

// Ogni carta girata ha una finestra di tempo che parte A FLIP CONCLUSO:
// se non la sposti, finisce tra le tue usate e il turno passa da solo.
// drawToken invalida i timer vecchi.
// Se l'unica carta rimasta è quella usata, non c'è nulla da pescare:
// niente animazione di pescaggio, la carta torna in gioco così com'è.
const onlyOneLeft = (p) => state.players[p].covered.length === 0 && state.players[p].faceUp.length === 1;

function drawFor(p) {
  const prefix = p === ME ? 'me' : 'bot';
  const still = onlyOneLeft(p);
  if (!still) queueAnim(prefix + '-covered', prefix + '-play', true);
  E.draw(state);
  return still;
}

// Finestra del "ti vitti": si apre all'inizio di ogni tuo turno e dura
// level.callWindow. Si chiude prima se giri una carta o se chiami.
const callOpen = () => performance.now() < callOpenUntil;

function openCallWindow() {
  REC.callWindowOpened(state);
  callStart = performance.now();
  callOpenUntil = callStart + level.callWindow;
  const token = ++callToken;
  setTimeout(() => { if (token === callToken) render(); }, level.callWindow + 20);
}

function closeCallWindow() {
  callOpenUntil = 0;
  callToken++;
}

// EXP: 10 punti base, moltiplicati da ×1 (all'ultimo istante) a ×3 (subito).
function expForCall(reactionMs) {
  const speed = Math.max(0, 1 - reactionMs / level.callWindow);
  const mult = Math.round((1 + 2 * speed) * 10) / 10;
  return { mult, gain: Math.round(10 * mult) };
}

function humanDraw() {
  closeCallWindow();
  if (lanGame) LAN.send({ t: 'draw' });
  const still = drawFor(ME);
  const flipMs = REDUCED || still ? 0 : FLIP_MS;
  drawStart = performance.now() + flipMs;
  REC.humanDraw(state);
  const token = ++drawToken;
  setTimeout(() => {
    if (token === drawToken && state.phase === 'place' && state.current === ME) {
      humanPlay({ type: 'discard' }, 'timeout');
    }
  }, flipMs + level.window);
  render();
}

function humanPlay(move, how = lastInput) {
  drawToken++; // la carta è stata piazzata: il suo timer non deve più scattare
  const legal = move.type !== 'discard' && E.isLegal(state, move);
  queueAnim('me-play', targetKey(legal ? move : { type: 'discard' }, ME), false);
  REC.humanPlay(state, move, how, how === 'timeout' ? level.window : performance.now() - drawStart);
  if (lanGame) LAN.send({ t: 'play', move });
  const { result, extraTurn } = E.play(state, move);
  if (result !== 'played') REC.turnChanged(state);
  if (result === 'mistake' && move.type !== 'discard') banner('Mossa non valida', 'la carta va tra le tue usate');
  else if (extraTurn) toast('Turno extra!', 'grazie al ti vitti');
  render();
  if (state.phase === 'over') return;
  if (state.current === BOT) {
    if (lanGame) { lanGame.oppTurnStarted = false; render(); } // ora muove l'altro: aspettiamo le sue mosse
    else botTurn();
  } else if (result !== 'played') {
    openCallWindow(); // turno extra: è un turno nuovo
    render();
  } else {
    // Hai giocato la carta: la prossima si gira da sola.
    // (Dopo un turno extra invece aspetta il tuo clic: è un turno nuovo.)
    const g = gameId;
    setTimeout(() => {
      if (g === gameId && state.current === ME && state.phase === 'draw' && !busy) humanDraw();
    }, AUTO_DRAW_DELAY);
  }
}

function humanCall() {
  if (!callOpen()) return;
  const reaction = performance.now() - callStart;
  closeCallWindow();
  // Con "+1 carta" la carta vola dal tuo coperto alle usate dell'avversario.
  const willGive = state.reward === 'card' && state.pendingMistake && state.pendingMistake.player === BOT;
  if (willGive) queueAnim('me-covered', 'bot-used', true);
  if (lanGame) LAN.send({ t: 'call' });
  const r = E.callTiVitti(state, ME);
  REC.humanCall(r, reaction);
  if (r.success) {
    const { mult, gain } = expForCall(reaction);
    exp += gain;
    state.log.push(`Reazione ${(reaction / 1000).toFixed(2)} s: +${gain} EXP (×${mult}).`);
    banner('Ti vitti!', `${r.reward === 'card' ? '1 carta ' + oppTo() : 'turno extra'} · +${gain} EXP (×${mult})`);
  } else {
    banner('Chiamata a vuoto', 'ricevi 1 carta');
  }
  render();
}

// --- Turno dell'IA (passo-passo, con pause) --------------------------------

async function botTurn() {
  const myGame = gameId;
  const stale = () => myGame !== gameId;
  busy = true;
  render();
  await wait(AI_DELAY);
  if (stale()) return;

  // Prima di girare, l'IA controlla se hai sbagliato.
  const yourMistake = state.pendingMistake;
  const aiCalls = !TUT.active && AI.wantsToCall(state, BOT, level);
  REC.botCheck(yourMistake, aiCalls);
  if (aiCalls) {
    if (state.reward === 'card') queueAnim('bot-covered', 'me-used', true);
    const r = E.callTiVitti(state, BOT);
    banner('Ti vitti!', `ti ha beccato (${E.cardName(r.mistake.card)}): ${r.reward === 'card' ? 'prendi 1 carta' : "l'IA avrà un turno extra"}`);
    render();
    await wait(1600);
    if (stale()) return;
  }

  while (state.phase !== 'over' && state.current === BOT) {
    drawFor(BOT);
    render();
    await wait(AI_DELAY);
    if (stale()) return;
    const move = TUT.active ? TUT.botMove(state) : AI.chooseMove(state, level);
    queueAnim('bot-play', targetKey(move, BOT), false);
    REC.botPlay(state, move);
    const { result, extraTurn } = E.play(state, move);
    if (result !== 'played') REC.turnChanged(state);
    if (extraTurn) toast('Turno extra', "l'IA rigioca");
    render();
    await wait(AI_DELAY);
    if (stale()) return;
  }
  busy = false;
  if (state.current === ME && state.phase === 'draw') openCallWindow();
  render();
  TUT.event('bot');
}

// --- Avvio ---------------------------------------------------------------

function stopGame() {
  if (state && state.phase !== 'over') REC.abandon(state); // partita lasciata a metà
  if (lanGame) lanGame.dead = true; // le mosse remote ancora in coda vengono ignorate
  gameId++;     // i turni IA a metà si fermano
  drawToken++;  // il timer della carta in gioco non scatta più
  closeCallWindow();
  busy = false;
}

function newGame() {
  stopGame();
  lanGame = null;
  ME = 0; BOT = 1;
  state = E.newGame({ mode: modeId, reward: rewardId });
  level = AI.LEVELS[levelId];
  REC.start(state, { mode: modeId, level: levelId, reward: rewardId });
  const m = E.MODES[modeId];
  state.log.push(`Nuova partita ${m.label} (${E.deckSize(m)} carte, ti vitti: ${E.REWARDS[rewardId].short}) contro IA ${level.label}. Inizia ${state.current === ME ? 'tu' : "l'IA"}.`);
  closeCallWindow();
  if (state.current === ME) openCallWindow();
  render();
  if (state.current === BOT) botTurn();
}

// --- Partita in LAN ---------------------------------------------------------
// Tutti e due i browser creano la stessa partita (stesso seme) e applicano le
// stesse mosse. Le mie le invio io (humanDraw/humanPlay/humanCall), quelle
// dell'avversario arrivano qui e le applico con le stesse animazioni dell'IA.

function startLanGame(d) {
  stopGame();
  ME = d.you; BOT = 1 - d.you;
  const names = [];
  names[ME] = 'Tu'; names[BOT] = d.nicks[BOT];
  lanGame = { room: d.room, nicks: d.nicks, settings: d.settings, queue: [], running: false, oppTurnStarted: false, nextSeq: 0 };
  state = E.newGame({ seed: d.seed, firstPlayer: d.first, mode: d.settings.mode, reward: d.settings.reward, names });
  level = AI.LEVELS[d.settings.pace];
  modeId = d.settings.mode; rewardId = d.settings.reward;
  REC.start(state, { mode: d.settings.mode, level: 'lan-' + d.settings.pace, reward: d.settings.reward });
  const m = E.MODES[d.settings.mode];
  state.log.push(`Partita online ${m.label} (${E.deckSize(m)} carte, ti vitti: ${E.REWARDS[d.settings.reward].short}, ${level.window / 1000} s per carta) contro ${d.nicks[BOT]}. Inizia ${state.current === ME ? 'tu' : d.nicks[BOT]}.`);
  closeMenu();
  closeCallWindow();
  if (state.current === ME) openCallWindow();
  render();
  banner('Si gioca!', `contro ${d.nicks[BOT]} · ${state.current === ME ? 'inizi tu' : 'inizia ' + d.nicks[BOT]}`);
}

// Le mosse dell'avversario arrivano in ordine (seq) e le applico una alla volta,
// con una piccola pausa per far vedere le animazioni.
function onRemoteAction({ seq, action }) {
  if (!lanGame || lanGame.dead) return;
  if (seq < lanGame.nextSeq || lanGame.queue.some((q) => q.seq === seq)) return; // doppione
  lanGame.queue.push({ seq, action });
  lanGame.queue.sort((a, b) => a.seq - b.seq);
  if (!lanGame.running) runRemoteQueue(lanGame);
}

async function runRemoteQueue(g) {
  g.running = true;
  // Applico solo mosse consecutive: se ne manca una, aspetto che arrivi.
  while (g.queue.length && g.queue[0].seq === g.nextSeq && !g.dead && g === lanGame) {
    const { action } = g.queue.shift();
    g.nextSeq++;
    try { applyRemote(action); } catch (err) {
      // Non dovrebbe mai succedere: vorrebbe dire che i due schermi non sono più uguali.
      console.error('[Ti vitti LAN] mossa non applicabile', action, err);
      toast('Partita non sincronizzata', 'tornate al menù e ricominciate');
    }
    await wait(action.t === 'call' ? 900 : 260);
  }
  g.running = false;
}

function applyRemote(a) {
  if (state.phase === 'over' || state.current !== BOT) {
    console.error('[Ti vitti LAN] mossa ricevuta fuori turno', a);
    return;
  }
  // Primo gesto del suo turno: aveva un mio errore da punire? (per il registro)
  if (!lanGame.oppTurnStarted) {
    lanGame.oppTurnStarted = true;
    REC.botCheck(state.pendingMistake, a.t === 'call');
  }
  if (a.t === 'call') {
    const give = state.reward === 'card' && state.pendingMistake && state.pendingMistake.player === ME;
    if (give) queueAnim('bot-covered', 'me-used', true);
    const r = E.callTiVitti(state, BOT);
    if (r.success) banner('Ti vitti!', `${oppName()} ti ha beccato (${E.cardName(r.mistake.card)}): ${r.reward === 'card' ? 'prendi 1 carta' : `${oppName()} avrà un turno extra`}`);
    else banner('Chiamata a vuoto', `${oppName()} prende 1 carta`);
  } else if (a.t === 'draw') {
    drawFor(BOT);
  } else if (a.t === 'play') {
    const legal = a.move.type !== 'discard' && E.isLegal(state, a.move);
    queueAnim('bot-play', targetKey(legal ? a.move : { type: 'discard' }, BOT), false);
    REC.botPlay(state, a.move);
    const { result, extraTurn } = E.play(state, a.move);
    if (result !== 'played') REC.turnChanged(state);
    if (extraTurn) toast('Turno extra', `${oppName()} rigioca`);
    if (result !== 'played' && state.current === BOT) lanGame.oppTurnStarted = false; // turno extra: nuovo turno
    if (state.current === ME && state.phase === 'draw') openCallWindow(); // tocca a me
  }
  render();
}

function onOpponentLeft({ nick: who }) {
  if (!lanGame) return;
  const playing = state.phase !== 'over';
  if (playing) REC.abandon(state);
  lanGame.left = true;
  lanGame.dead = true;
  drawToken++;
  closeCallWindow();
  render();
  banner(`${who} è uscito`, playing ? 'partita interrotta' : 'niente rivincita');
}

// "Nuova partita" in LAN = proponi la rivincita (parte quando la vuole anche l'altro).
function askRematch() {
  if (!lanGame || lanGame.left) return openMenu();
  LAN.rematch();
  toast('Rivincita', `aspetta che anche ${oppName()} prema «Nuova partita»`);
}

// --- Menù principale ------------------------------------------------------

const MODE_INFO = {
  classica: 'Il Ti vitti completo: quattro scale dall\'Asso al Re.',
  flash: 'Solo coppe e bastoni: due scale da guardare, metà partita.',
  sprint: 'Quattro semi ma solo dall\'Asso al 5: quasi ogni carta ha una mossa.',
  lampo: 'Dall\'Asso al 4: mosse a raffica e più scelte. Si chiude in circa un minuto.',
};

const REWARD_INFO = {
  extra: 'Finito il tuo turno rigiochi subito. Quanto rende dipende dalla carta che giri dopo.',
  card: 'Passi 1 carta del tuo mazzetto a chi ha sbagliato, poi giochi il tuo turno normale.',
};
// Punti di vittoria in più per chi fa "ti vitti", misurati con la simulazione
// (vedi il commento su REWARDS in engine.js).
const REWARD_VALUE = {
  extra: { classica: 0.6, flash: 1.8, sprint: 5.1, lampo: 6.7 },
  card: { classica: 3.6, flash: 6.6, sprint: 5.5, lampo: 6.4 },
};
const strength = (v) => (v < 2 ? 'debole' : v < 5 ? 'medio' : 'forte');

// Passi del menù. Il percorso dipende dalle scelte:
//   contro il bot: come giochi → modalità → ti vitti → difficoltà → Gioca
//   LAN, crea:     come giochi → partite LAN → modalità → ti vitti → tempo → Crea
//   LAN, entra:    come giochi → partite LAN (scegli quella di un amico) → Entra
let lanChoice = 'create'; // 'create' oppure l'id della partita in cui entrare
let lanWaiting = false;   // ho creato una partita e aspetto l'avversario
let lanError = '';
let myRoom = null;        // id della partita che ho creato (per il link d'invito)
// Link d'invito: ?partita=<id>. Chi lo apre si ritrova nel menù con quella partita scelta.
const inviteLink = () => `${location.origin}${location.pathname}?partita=${myRoom}`;
const invited = new URLSearchParams(location.search).get('partita');
if (invited) { playId = 'lan'; lanChoice = invited; }

const PACE_LABEL = { facile: 'Rilassato', medio: 'Normale', difficile: 'Veloce' };
const roomText = (r) => `${E.MODES[r.mode].label} · ${E.REWARDS[r.reward].short} · ${String(AI.LEVELS[r.pace].window / 1000).replace('.', ',')} s per carta`;

const STEP_DEFS = {
  play: {
    title: 'Come vuoi giocare?', short: 'Gioco',
    get: () => playing(), set: (id) => { playId = id; remember('tivitti.play', id); },
    value: () => (playing() === 'lan' ? 'Online' : 'Contro il bot'),
    items: () => [
      { id: 'bot', name: 'Contro il bot', html: '<span class="choice-head"><strong>Contro il bot</strong></span><span class="choice-deck">Allenamento</span><span class="choice-text">Giochi contro l\'IA, con tre livelli di difficoltà.</span>' },
      { id: 'lan', name: 'Online', disabled: !LAN.available,
        html: '<span class="choice-head"><strong>Online</strong></span><span class="choice-deck">Contro un amico</span>' +
          (LAN.available
            ? '<span class="choice-text">Crea una partita e manda il link a un amico, oppure entra in una già aperta.</span>'
            : '<span class="choice-text">Non disponibile in questa versione: serve il server di gioco (<code>node server.js</code>, vedi ONLINE.md).</span>') },
    ],
  },
  lobby: {
    title: 'Partite online', short: 'Online',
    get: () => lanChoice, set: (id) => { lanChoice = id; },
    value: () => (lanChoice === 'create' ? 'Crea' : 'Entra da ' + (LAN.rooms.find((r) => r.id === lanChoice)?.nick || '…')),
    items: () => [
      { id: 'create', name: 'Crea una partita', html: '<span class="choice-head"><strong>Crea una partita</strong></span><span class="choice-deck">Scegli tu le regole</span><span class="choice-text">Comparirà in questa lista e avrai un link da mandare a un amico.</span>' },
      ...LAN.rooms.map((r) => ({
        id: r.id, name: `Entra nella partita di ${r.nick}`,
        html: `<span class="choice-head"><strong>${r.nick}</strong><em>ti aspetta</em></span><span class="choice-deck">${roomText(r)}</span><span class="choice-text">Entra e si comincia subito.</span>`,
      })),
    ],
  },
  mode: {
    title: 'Scegli la modalità', short: 'Modalità',
    get: () => modeId, set: (id) => { modeId = id; remember('tivitti.mode', id); },
    value: () => E.MODES[modeId].label,
    items: () => Object.values(E.MODES).map((m) => ({
      id: m.id,
      name: `${m.label}: ${E.deckSize(m)} carte, ${m.minutes}`,
      html:
        `<span class="choice-head"><strong>${m.label}</strong><em>${m.minutes}</em></span>` +
        `<span class="choice-suits">${m.suits.map((s) => `<span class="pip ${s}">${icon(s)}</span>`).join('')}</span>` +
        `<span class="choice-deck">${m.suits.length} semi × ${m.maxValue === 10 ? 'Asso–Re' : 'Asso–' + m.maxValue} · ${E.deckSize(m)} carte</span>` +
        `<span class="choice-text">${MODE_INFO[m.id]}</span>`,
    })),
  },
  reward: {
    title: 'Quando fai «ti vitti»…', short: 'Ti vitti',
    get: () => rewardId, set: (id) => { rewardId = id; remember('tivitti.reward', id); },
    value: () => E.REWARDS[rewardId].short,
    items: () => Object.values(E.REWARDS).map((r) => ({
      id: r.id,
      name: r.label,
      html:
        `<span class="choice-head"><strong>${r.label}</strong></span>` +
        `<span class="choice-deck">Effetto in ${E.MODES[modeId].label}: ${strength(REWARD_VALUE[r.id][modeId])}</span>` +
        `<span class="choice-text">${REWARD_INFO[r.id]}</span>`,
    })),
  },
  level: {
    title: 'Scegli la difficoltà', short: 'Difficoltà',
    get: () => levelId, set: (id) => { levelId = id; remember('tivitti.level', id); },
    value: () => AI.LEVELS[levelId].label,
    items: () => Object.entries(AI.LEVELS).map(([id, l]) => ({
      id,
      name: l.label,
      html:
        `<span class="choice-head"><strong>${l.label}</strong><em>${String(l.window / 1000).replace('.', ',')} s</em></span>` +
        `<span class="choice-deck">per decidere ogni carta</span>` +
        `<span class="choice-text">L'IA si perde il ${Math.round(l.miss * 100)}% delle mosse e si accorge del ${Math.round(l.catch * 100)}% dei tuoi errori.</span>`,
    })),
  },
  // Online la "difficoltà" è solo il tempo per carta, uguale per entrambi.
  pace: {
    title: 'Quanto tempo per ogni carta?', short: 'Tempo',
    get: () => levelId, set: (id) => { levelId = id; remember('tivitti.level', id); },
    value: () => PACE_LABEL[levelId],
    items: () => Object.entries(AI.LEVELS).map(([id, l]) => ({
      id,
      name: `${PACE_LABEL[id]}: ${l.window / 1000} secondi`,
      html:
        `<span class="choice-head"><strong>${PACE_LABEL[id]}</strong><em>${String(l.window / 1000).replace('.', ',')} s</em></span>` +
        `<span class="choice-deck">per carta e per il ti vitti</span>` +
        `<span class="choice-text">Uguale per tutti e due.</span>`,
    })),
  },
};

function flow() {
  if (playing() !== 'lan') return ['play', 'mode', 'reward', 'level'];
  return lanChoice === 'create' ? ['play', 'lobby', 'mode', 'reward', 'pace'] : ['play', 'lobby'];
}
// Senza server LAN si gioca per forza contro il bot (ma la preferenza resta salvata).
const playing = () => (LAN.available ? playId : 'bot');
const STEPS = new Proxy([], { get: (_, k) => (k === 'length' ? flow().length : STEP_DEFS[flow()[k]]) });
let menuStep = 0;

// Gruppo di pulsanti a scelta singola (radio): clic o numero = scegli e vai
// avanti, frecce = spostati senza andare avanti.
function radioGroup(box, items, current, onPick, onConfirm) {
  box.replaceChildren(...items.map((it, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'choice' + (it.id === current ? ' on' : '');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', it.id === current);
    b.tabIndex = it.id === current ? 0 : -1;
    b.disabled = !!it.disabled;
    b.dataset.id = it.id;
    b.setAttribute('aria-label', it.name);
    b.innerHTML = `<kbd class="choice-key">${i + 1}</kbd>` + it.html;
    b.addEventListener('click', () => { onPick(it.id); onConfirm(); });
    b.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation(); // le frecce qui servono a muoversi, non al gioco
      const enabled = items.filter((x) => !x.disabled);
      const j = enabled.findIndex((x) => x.id === current);
      onPick(enabled[(j + d + enabled.length) % enabled.length].id);
      renderMenu();
      box.querySelector('.on')?.focus();
    });
    return b;
  }));
}

function goToStep(i) {
  menuStep = Math.max(0, Math.min(STEPS.length - 1, i));
  lanError = '';
  renderMenu();
  $('options').querySelector('.on')?.focus();
}

// Il nickname serve in LAN (è il nome che vede l'avversario).
function nickOk() {
  if (playing() !== 'lan' || nick.trim()) return true;
  lanError = 'Scrivi un nickname: è il nome che vedrà il tuo avversario.';
  renderMenu();
  $('nick').focus();
  return false;
}

async function menuNext() {
  if (lanWaiting) return;
  const st = STEPS[menuStep];
  if (st === STEP_DEFS.play && !nickOk()) return;
  if (menuStep < STEPS.length - 1) return goToStep(menuStep + 1);
  if (playing() !== 'lan') return startFromMenu();
  LAN.setNick(nick.trim());
  if (lanChoice === 'create') {
    const r = await LAN.create({ mode: modeId, reward: rewardId, pace: levelId });
    if (!r.error) { myRoom = r.room; lanWaiting = true; renderMenu(); }
  } else {
    await LAN.join(lanChoice); // la partita parte con l'evento 'start'
  }
}
const menuBack = () => {
  if (lanWaiting) { LAN.leave(); lanWaiting = false; renderMenu(); return; }
  if (menuStep > 0) goToStep(menuStep - 1);
};

function renderMenu() {
  const n = REC.games().length;
  $('rec-download').textContent = n ? `Scarica registro (${n} ${n === 1 ? 'partita' : 'partite'})` : 'Registro vuoto';
  $('rec-download').disabled = !n;
  if (menuStep >= STEPS.length) menuStep = STEPS.length - 1;
  // Se la partita scelta non c'è più (qualcuno ci è entrato prima), torna a "Crea".
  // (Con un link d'invito aspetto la prima lista dal server prima di arrendermi.)
  if (lanChoice !== 'create' && LAN.connected && !LAN.rooms.some((r) => r.id === lanChoice)) {
    if (lanChoice === invited) lanError = 'La partita del link non è più disponibile: creane una o scegline un\'altra.';
    lanChoice = 'create';
  }

  // Barra dei passi: numero, nome, scelta fatta. Si può tornare a un passo cliccandolo.
  $('stepper').replaceChildren(...flow().map((key, i) => {
    const st = STEP_DEFS[key];
    const li = document.createElement('li');
    li.className = i === menuStep ? 'current' : i < menuStep ? 'done' : 'todo';
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<span class="step-n">${i + 1}</span><span class="step-name">${st.short}</span><span class="step-value">${i <= menuStep ? st.value() : '—'}</span>`;
    if (i === menuStep) b.setAttribute('aria-current', 'step');
    b.disabled = i > menuStep || lanWaiting;
    b.addEventListener('click', () => goToStep(i));
    li.append(b);
    return li;
  }));

  const st = STEPS[menuStep];
  const items = st.items();
  $('nick-row').hidden = st !== STEP_DEFS.play;
  $('nick').value = nick;
  $('menu-error').textContent = lanError;
  $('menu-error').hidden = !lanError;

  if (lanWaiting) {
    $('step-title').textContent = 'In attesa di un avversario…';
    $('options').dataset.step = 'waiting';
    $('options').replaceChildren(Object.assign(document.createElement('div'), {
      className: 'waiting',
      innerHTML: `<strong>${nick}</strong> · ${roomText({ mode: modeId, reward: rewardId, pace: levelId })}` +
        `<span>Manda questo link a un amico: aprendolo entra nella tua partita. Si comincia appena arriva.</span>` +
        `<span class="invite"><input id="invite-link" readonly value="${inviteLink()}" aria-label="Link d'invito" />` +
        `<button id="copy-invite" type="button">Copia link</button></span>`,
    }));
    $('copy-invite').addEventListener('click', async () => {
      const ok = await navigator.clipboard?.writeText(inviteLink()).then(() => true, () => false);
      if (!ok) { $('invite-link').select(); }
      $('copy-invite').textContent = ok ? 'Copiato!' : 'Copia a mano';
    });
    $('back').style.visibility = 'visible';
    $('back').innerHTML = 'Annulla <kbd>Esc</kbd>';
    $('next').hidden = true;
    return;
  }
  $('next').hidden = false;
  $('back').innerHTML = 'Indietro <kbd>Esc</kbd>';
  $('step-title').innerHTML = `${st.title} <kbd>1</kbd>–<kbd>${items.length}</kbd>`;
  $('options').dataset.step = flow()[menuStep];
  $('options').setAttribute('aria-label', st.short);
  radioGroup($('options'), items, st.get(), st.set, menuNext);

  const last = menuStep === STEPS.length - 1;
  $('back').style.visibility = menuStep ? 'visible' : 'hidden';
  const label = !last ? 'Avanti' : playing() !== 'lan' ? 'Gioca' : lanChoice === 'create' ? 'Crea partita' : 'Entra';
  $('next').innerHTML = `${label} <kbd>Invio</kbd>`;
}

function openMenu() {
  if (state) stopGame(); // tornare al menù abbandona la partita in corso
  if (lanGame || lanWaiting) { LAN.leave(); lanGame = null; lanWaiting = false; }
  menuOpen = true;
  menuStep = 0;
  renderMenu();
  $('menu').classList.add('open');
  document.body.classList.add('in-menu');
  $('options').querySelector('.on')?.focus();
}

function closeMenu() {
  menuOpen = false;
  lanWaiting = false;
  $('menu').classList.remove('open');
  document.body.classList.remove('in-menu');
  document.activeElement?.blur();
}

function startFromMenu() {
  closeMenu();
  newGame();
}

// --- Comandi: bersagli grandi + tastiera ------------------------------------

const canDraw = () => state.current === ME && !busy && state.phase === 'draw';
const canPlace = () => state.current === ME && !busy && state.phase === 'place';

// Ogni azione passa dal tutorial (che, se attivo, permette solo quella giusta).
const step = (name, can, fn) => () => {
  if (!can() || !TUT.allow(name)) return;
  fn();
  TUT.event(name);
};
const act = {
  draw: step('draw', canDraw, () => humanDraw()),
  skip: step('skip', canPlace, () => humanPlay({ type: 'discard' })),
  center: step('center', canPlace, () => humanPlay({ type: 'center', suit: state.drawn.suit })),
  opponent: step('opponent', canPlace, () => humanPlay({ type: 'opponent' })),
  call: step('call', () => !$('tivitti').disabled, () => humanCall()),
  next: () => TUT.event('next'),
  log: () => toggleLog(),
};

// Tutta l'area centrale e tutta la fila dell'IA sono bersagli: niente mira.
$('center').addEventListener('click', act.center);
$('ai-row').addEventListener('click', act.opponent);

// Tasti: frecce oppure WASD, Spazio per il ti vitti (C e V restano come alternative).
const KEYS = {
  arrowdown: 'draw', s: 'draw',           // gira la carta
  arrowup: 'center', w: 'center', c: 'center', // al centro
  arrowleft: 'opponent', a: 'opponent',   // sul mazzetto dell'avversario
  arrowright: 'skip', d: 'skip',          // salta: la carta va tra le tue usate
  ' ': 'call', v: 'call',                 // ti vitti!
  l: 'log',                               // apri/chiudi la cronaca
  enter: 'next',                          // tutorial: Avanti
};
// Con cosa hai giocato l'ultima volta (per il registro): tastiera o mouse.
let lastInput = 'click';
document.addEventListener('pointerdown', () => (lastInput = 'click'), true);
document.addEventListener('keydown', () => (lastInput = 'key'), true);
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (menuOpen) {
    if (e.target.id === 'nick') { // mentre scrivi il nickname i tasti sono tuoi
      if (e.key === 'Enter') { e.preventDefault(); menuNext(); }
      return;
    }
    const items = STEPS[menuStep].items();
    const pick = items[Number(e.key) - 1];
    if (pick && !pick.disabled && !lanWaiting) { e.preventDefault(); STEPS[menuStep].set(pick.id); menuNext(); }
    else if (e.key === 'Enter') { e.preventDefault(); menuNext(); }
    else if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); menuBack(); }
    return; // Spazio, frecce e Tab restano ai pulsanti del menù
  }
  if (e.target.tagName === 'SELECT') return;
  const name = KEYS[e.key.toLowerCase()];
  if (!name) return;
  e.preventDefault(); // evita che Spazio "prema" il pulsante col focus o scorra la pagina
  act[name]();
});

$('new').addEventListener('click', (e) => { e.currentTarget.blur(); lanGame ? askRematch() : newGame(); });
$('open-menu').addEventListener('click', openMenu);

// Cronaca e regole: chiuse di base, si aprono a richiesta (pulsante o tasto L).
function toggleLog(open = !document.body.classList.contains('log-open')) {
  document.body.classList.toggle('log-open', open);
  $('toggle-log').setAttribute('aria-expanded', open);
  remember('tivitti.logOpen', open ? '1' : '');
}
$('toggle-log').addEventListener('click', (e) => { e.currentTarget.blur(); toggleLog(); });
$('close-log').addEventListener('click', () => toggleLog(false));
toggleLog(saved('tivitti.logOpen', '', () => true) === '1');
$('nick').addEventListener('input', (e) => {
  nick = e.target.value.replace(/[<>&"]/g, '').slice(0, 16);
  remember('tivitti.nick', nick);
  LAN.setNick(nick.trim());
  if (lanError) { lanError = ''; $('menu-error').hidden = true; }
});

// LAN: lista partite, inizio partita, mosse dell'avversario.
LAN.on('rooms', () => { if (menuOpen && !lanWaiting && flow()[menuStep] === 'lobby') { renderMenu(); $('options').querySelector('.on')?.focus(); } });
LAN.on('start', startLanGame);
LAN.on('action', onRemoteAction);
LAN.on('opponent-left', onOpponentLeft);
LAN.on('rematch-asked', ({ nick: who }) => toast('Rivincita?', `${who} vuole rigiocare: premi «Nuova partita»`));
LAN.on('opponent-away', ({ nick: who, seconds }) => toast(`${who} si è disconnesso`, `aspetto ${seconds} s che torni…`));
LAN.on('opponent-back', ({ nick: who }) => toast(`${who} è tornato`, 'si continua'));
LAN.on('network', () => toast('Connessione instabile', 'riprovo a inviare la mossa…'));
LAN.on('status', (ok) => { if (!ok && lanGame && !lanGame.dead) toast('Connessione persa', 'mi ricollego…'); });
LAN.on('error', (msg) => { if (menuOpen) { lanError = msg; renderMenu(); } else toast('LAN', msg); });
$('next').addEventListener('click', menuNext);
$('back').addEventListener('click', menuBack);
$('rec-download').addEventListener('click', () => REC.download());
$('tivitti').addEventListener('click', () => act.call());
$('tutorial-again').addEventListener('click', () => TUT.start());
// All'avvio: la prima volta il tutorial (obbligatorio), poi sempre il menù.
if (TUT.needed()) TUT.start(); else openMenu();
LAN.init(nick.trim()).then(() => { if (menuOpen) renderMenu(); }); // c'è il server LAN?
