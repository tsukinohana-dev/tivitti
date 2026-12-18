// =====================================================================
// TI VITTI — ENGINE (solo regole, niente grafica)
// ---------------------------------------------------------------------
// Questo file non sa nulla di HTML: descrive lo stato della partita e le
// mosse permesse. Lo usano sia l'interfaccia (ui.js) sia l'IA (ai.js) sia
// la simulazione da terminale (sim.js). Quando passeremo a un altro engine
// (Godot, Unity...) questa è la parte da tradurre quasi riga per riga.
//
// Convenzione sulle pile: sono array e la CIMA è l'ULTIMO elemento.
// =====================================================================

(function (root) {
  const SUITS = ['coppe', 'denari', 'spade', 'bastoni'];

  // Modalità: cambiano solo QUALI carte ci sono nel mazzo, le regole restano
  // identiche. Durate (mediana) da sim.js con i ritmi misurati in una partita
  // reale (2026-12-18): ~2,6 s per ogni carta tua, 1,6 s per carta dell'IA
  // più 0,8 s a ogni suo turno. Da ricontrollare con più partite registrate.
  //   classica = 4 semi × 10 → ~164 carte girate, ~6 min (6:20)
  //   flash    = 2 semi × 10 → ~69 carte girate,  ~3 min (2:42)
  //   sprint   = 4 semi × 5  → ~42 carte girate,  ~2 min (1:36; più mosse e scelte)
  //   lampo    = 4 semi × 4  → ~29 carte girate,  ~1 min (1:01; il massimo di mosse e
  //              scelte; sotto questa soglia il "ti vitti" capita < 1 volta a partita)
  const MODES = {
    classica: { id: 'classica', label: 'Classica', suits: SUITS, maxValue: 10, minutes: '~6 min' },
    flash:    { id: 'flash',    label: 'Flash',    suits: ['coppe', 'bastoni'], maxValue: 10, minutes: '~3 min' },
    sprint:   { id: 'sprint',   label: 'Sprint',   suits: SUITS, maxValue: 5, minutes: '~2 min' },
    lampo:    { id: 'lampo',    label: 'Lampo',    suits: SUITS, maxValue: 4, minutes: '~1 min' },
  };
  const deckSize = (mode) => mode.suits.length * mode.maxValue;

  // Ricompensa del "ti vitti" riuscito (si sceglie prima della partita).
  // Valore misurato con la simulazione (punti di vittoria in più per chi chiama):
  //            Lampo  Sprint  Flash  Classica
  //   extra    +6,7   +5,1    +1,8   +0,6   ← dipende dalla carta che giri dopo
  //   card     +6,4   +5,5    +6,6   +3,6   ← sempre utile, uguale in tutte le modalità
  const REWARDS = {
    extra: { id: 'extra', label: 'Turno extra', short: 'turno extra' },
    card:  { id: 'card',  label: '+1 carta a chi sbaglia', short: '+1 carta' },
  };
  const REWARD_CARDS = 1; // carte che passi a chi ha sbagliato
  const FACE_NAMES = { 1: 'Asso', 8: 'Fante', 9: 'Cavallo', 10: 'Re' };
  const FALSE_CALL_CARDS = 1;  // carte ricevute da chi chiama "ti vitti" a vuoto
  const MAX_TURNS = 3000;      // paracadute contro partite infinite

  // --- Carte e mazzo --------------------------------------------------

  function cardName(card) {
    const v = FACE_NAMES[card.value] || String(card.value);
    return `${v} di ${card.suit}`;
  }

  function createDeck(mode = MODES.classica) {
    const deck = [];
    for (const suit of mode.suits) {
      for (let value = 1; value <= mode.maxValue; value++) deck.push({ suit, value });
    }
    return deck;
  }

  // Generatore di numeri casuali con seme (mulberry32). Serve alla partita in
  // LAN: i due browser partono dallo stesso seme e applicano le stesse mosse,
  // quindi mescolano allo stesso modo e restano sempre identici.
  // Lo stato del generatore vive in state.rngState (un intero): così si salva
  // e si clona insieme al resto della partita.
  function seededRng(seed) {
    const holder = { rngState: seed >>> 0 };
    return { holder, next: () => rand(holder) };
  }
  function rand(state) {
    if (typeof state.rngState !== 'number') return Math.random();
    let t = (state.rngState = (state.rngState + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Fisher–Yates: il modo corretto di mescolare (ogni ordine è equiprobabile).
  function shuffle(arr, rng = Math.random) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // --- Stato della partita -------------------------------------------

  // mode: id ('classica' | 'flash' | 'sprint') oppure un oggetto come in MODES.
  // reward: 'extra' (turno extra) | 'card' (+1 carta a chi sbaglia).
  // seed: se presente, tutta la partita (mazzo e rimescolate) è riproducibile.
  // names: come chiamare i due giocatori nella cronaca (default 'Tu' e 'IA').
  function newGame({ rng = Math.random, firstPlayer, mode = 'classica', reward = 'extra', seed, names } = {}) {
    if (!REWARDS[reward]) throw new Error('Ricompensa sconosciuta: ' + reward);
    let seeded = null;
    if (seed !== undefined) { seeded = seededRng(seed); rng = seeded.next; }
    const m = typeof mode === 'string' ? MODES[mode] : mode;
    if (!m) throw new Error('Modalità sconosciuta: ' + mode);
    const deck = shuffle(createDeck(m), rng);
    const half = deck.length / 2;
    return {
      mode: m.id,
      reward,
      names: names || ['Tu', 'IA'],
      suits: m.suits.slice(),  // i semi in gioco (= le scale al centro)
      maxValue: m.maxValue,    // carta più alta: chiude la scala
      players: [
        { covered: deck.slice(0, half), faceUp: [] },
        { covered: deck.slice(half), faceUp: [] },
      ],
      // Valore in cima a ogni scala centrale (0 = scala non ancora aperta).
      center: Object.fromEntries(m.suits.map((suit) => [suit, 0])),
      current: firstPlayer ?? (rng() < 0.5 ? 0 : 1),
      rngState: seeded ? seeded.holder.rngState : undefined,
      drawn: null,           // carta appena girata, in attesa di essere piazzata
      phase: 'draw',         // 'draw' = deve girare, 'place' = deve piazzare, 'over'
      winner: null,          // 0, 1, oppure -1 per pareggio
      pendingMistake: null,  // { player, reason, card }: errore che si può punire
      extraTurn: null,       // giocatore che ha guadagnato un turno extra col "ti vitti"
      turn: 0,
      log: [],
    };
  }

  const other = (p) => 1 - p;
  // Nomi per la cronaca: in partita contro il bot sono 'Tu' e 'IA'.
  const nameOf = (state, p) => (state.names ? state.names[p] : p === 0 ? 'Tu' : 'IA');
  const toName = (state, p) => { const n = nameOf(state, p); return n === 'Tu' ? 'a te' : n === 'IA' ? "all'IA" : 'a ' + n; };
  const top = (pile) => (pile.length ? pile[pile.length - 1] : null);
  const cardsLeft = (state, p) =>
    state.players[p].covered.length + state.players[p].faceUp.length +
    (state.current === p && state.drawn ? 1 : 0);

  function log(state, msg) {
    state.log.push(msg);
  }

  // Tre zone per giocatore: coperto (da giocare), carta in gioco (drawn),
  // scoperto (carte usate: scartate da te o appoggiate dall'avversario).
  // Se il coperto è finito, le carte usate si MESCOLANO e diventano il
  // nuovo coperto. Ritorna quante carte sono state rimescolate (0 = nessuna).
  function refillIfNeeded(state, p, rng = () => rand(state)) {
    const pl = state.players[p];
    if (pl.covered.length > 0 || pl.faceUp.length === 0) return 0;
    const n = pl.faceUp.length;
    pl.covered = shuffle(pl.faceUp, rng);
    pl.faceUp = [];
    log(state, `${nameOf(state, p)}: mazzetto finito, ${nameOf(state, p) === 'Tu' ? 'rimescoli' : 'rimescola'} ${n === 1 ? "l'unica carta usata" : `le ${n} carte usate`}.`);
    return n;
  }

  function checkWinner(state, p) {
    if (state.winner === null && cardsLeft(state, p) === 0) {
      state.winner = p;
      state.phase = 'over';
      const n = nameOf(state, p);
      log(state, n === 'Tu' ? 'Hai vinto!' : n === 'IA' ? "Ha vinto l'IA." : `Ha vinto ${n}.`);
    }
  }

  // --- Regole di piazzamento -----------------------------------------

  function canGoCenter(state, card) {
    return state.center[card.suit] === card.value - 1;
  }

  function canGoOpponent(state, card, player) {
    const t = top(state.players[other(player)].faceUp);
    return !!t && Math.abs(t.value - card.value) === 1; // ±1, seme qualsiasi
  }

  // Tutte le mosse valide per la carta girata (esclusa "scarta").
  function legalMoves(state, card = state.drawn, player = state.current) {
    if (!card) return [];
    const moves = [];
    if (canGoCenter(state, card)) moves.push({ type: 'center', suit: card.suit });
    if (canGoOpponent(state, card, player)) moves.push({ type: 'opponent' });
    return moves;
  }

  function isLegal(state, move) {
    return legalMoves(state).some(
      (m) => m.type === move.type && (m.type !== 'center' || m.suit === move.suit)
    );
  }

  // --- Azioni ---------------------------------------------------------

  // Gira la carta in cima al proprio coperto.
  function draw(state) {
    if (state.phase !== 'draw') throw new Error('Non è il momento di girare');
    const p = state.current;
    state.pendingMistake = null; // girando, la finestra per il "ti vitti" si chiude
    state.reshuffled = refillIfNeeded(state, p); // l'interfaccia lo usa per l'animazione
    state.drawn = state.players[p].covered.pop();
    state.phase = 'place';
    return state.drawn;
  }

  // move = { type: 'center', suit } | { type: 'opponent' } | { type: 'discard' }
  // Ritorna { result: 'played' | 'discarded' | 'mistake' }
  function play(state, move) {
    if (state.phase !== 'place') throw new Error('Non hai una carta da piazzare');
    const p = state.current;
    const card = state.drawn;
    const who = nameOf(state, p);

    if (move.type !== 'discard' && isLegal(state, move)) {
      if (move.type === 'center') {
        state.center[card.suit] = card.value;
        log(state, `${who}: ${cardName(card)} al centro.`);
      } else {
        state.players[other(p)].faceUp.push(card);
        log(state, `${who}: ${cardName(card)} sul mazzetto avversario.`);
      }
      state.drawn = null;
      state.phase = 'draw'; // il turno continua: si gira un'altra carta
      checkWinner(state, p);
      return { result: 'played' };
    }

    // Da qui in poi la carta finisce sul proprio scoperto e il turno passa.
    const missed = legalMoves(state).length > 0;
    const illegal = move.type !== 'discard';
    state.players[p].faceUp.push(card);
    state.drawn = null;

    let result = 'discarded';
    if (illegal || missed) {
      state.pendingMistake = { player: p, reason: illegal ? 'illegal' : 'missed', card };
      result = 'mistake';
    }
    const extraTurn = state.extraTurn === p;
    log(state, `${who}: ${cardName(card)} tra le carte usate. ${extraTurn ? 'Turno extra!' : 'Passa il turno.'}`);
    endTurn(state);
    return { result, extraTurn };
  }

  function endTurn(state) {
    // Il turno extra guadagnato col "ti vitti" si consuma qui: si rigioca.
    if (state.extraTurn === state.current) state.extraTurn = null;
    else state.current = other(state.current);
    state.phase = 'draw';
    state.turn++;
    if (state.turn >= MAX_TURNS) {
      state.winner = -1;
      state.phase = 'over';
      log(state, 'Pareggio: troppi turni.');
    }
  }

  // Sposta n carte dal coperto di `from` allo scoperto di `to`.
  function giveCards(state, from, to, n) {
    for (let i = 0; i < n; i++) {
      refillIfNeeded(state, from);
      const c = state.players[from].covered.pop();
      if (!c) break;
      state.players[to].faceUp.push(c);
    }
    checkWinner(state, from);
  }

  // "Ti vitti!": si chiama all'inizio del proprio turno, prima di girare.
  // Se l'avversario aveva sbagliato, chi chiama viene ricompensato:
  //   'extra' → TURNO EXTRA: finito questo turno, rigioca invece di passare la mano.
  //   'card'  → passa 1 carta del suo coperto sulle usate di chi ha sbagliato,
  //             poi gioca il suo turno normalmente.
  function callTiVitti(state, caller) {
    if (state.phase !== 'draw' || state.current !== caller) return { success: false, ignored: true };
    const m = state.pendingMistake;
    const callerName = nameOf(state, caller);
    if (m && m.player !== caller) {
      state.pendingMistake = null;
      if ((state.reward || 'extra') === 'card') {
        giveCards(state, caller, m.player, REWARD_CARDS);
        log(state, `${callerName}: "TI VITTI!" Becca ${cardName(m.card)}: ${REWARD_CARDS} carta ${toName(state, m.player)}.`);
        return { success: true, mistake: m, reward: 'card' };
      }
      state.extraTurn = caller;
      log(state, `${callerName}: "TI VITTI!" Becca ${cardName(m.card)}: turno extra.`);
      return { success: true, mistake: m, reward: 'extra' };
    }
    // Chiamata a vuoto: regola provvisoria (da decidere), 1 carta di penalità.
    giveCards(state, other(caller), caller, FALSE_CALL_CARDS);
    log(state, `${callerName}: "Ti vitti!" a vuoto. ${FALSE_CALL_CARDS} carta di penalità.`);
    return { success: false };
  }

  // Controllo di sicurezza: tutte le carte del mazzo (40 nella classica) devono esserci, una volta sola
  // (coperti + usate + carta in gioco + scale del centro). Ritorna null se
  // va tutto bene, altrimenti la descrizione del problema.
  function checkIntegrity(state) {
    const seen = new Set();
    const problems = [];
    const add = (c) => {
      const k = cardName(c);
      if (seen.has(k)) problems.push(`doppione: ${k}`);
      seen.add(k);
    };
    for (const pl of state.players) { pl.covered.forEach(add); pl.faceUp.forEach(add); }
    if (state.drawn) add(state.drawn);
    for (const suit of state.suits) for (let v = 1; v <= state.center[suit]; v++) add({ suit, value: v });
    const total = state.suits.length * state.maxValue;
    if (seen.size !== total) problems.push(`carte uniche: ${seen.size} invece di ${total}`);
    return problems.length ? problems.join('; ') : null;
  }

  // Copia profonda dello stato: servirà all'IA per "immaginare" mosse.
  function clone(state) {
    return JSON.parse(JSON.stringify(state));
  }

  const api = {
    SUITS, MODES, REWARDS, deckSize, FALSE_CALL_CARDS,
    cardName, createDeck, shuffle, newGame, top, cardsLeft,
    legalMoves, isLegal, draw, play, callTiVitti, checkIntegrity, clone, other,
  };
  root.TivittiEngine = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
