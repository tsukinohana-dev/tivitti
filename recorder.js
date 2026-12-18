// =====================================================================
// TI VITTI — REGISTRATORE DELLE PARTITE
// ---------------------------------------------------------------------
// Annota ogni partita giocata dall'umano (mosse, tempi di reazione,
// "ti vitti", andamento delle carte) e la salva nel browser
// (localStorage, chiave "tivitti.recordings"). Serve ad analizzare come
// si gioca davvero: dove si sbaglia, quanto si è veloci, come va la partita.
//
// Nessun dato esce dal browser. Da console:
//   TivittiRecorder.games()     → tutte le partite registrate
//   TivittiRecorder.download()  → scarica un file JSON
//   TivittiRecorder.clear()     → cancella il registro
// =====================================================================

(function (root) {
  const E = root.TivittiEngine;
  const KEY = 'tivitti.recordings';
  const MAX_GAMES = 300; // oltre, si tengono le più recenti

  let game = null;      // partita in corso
  let t0 = 0;           // inizio partita (performance.now)
  let callWin = null;   // finestra del "ti vitti" aperta: { opportunity, called }

  const now = () => Math.round(performance.now() - t0);
  const c = (card) => (card ? `${card.value}${card.suit[0]}` : null); // es. "7c" = 7 di coppe
  const moves = (state) => E.legalMoves(state).map((m) => (m.type === 'center' ? 'center' : 'opponent'));

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  }
  function save(all) {
    try { localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX_GAMES))); } catch {}
  }

  function snapshot(state) {
    return [now(), state.turn, E.cardsLeft(state, 0), E.cardsLeft(state, 1)];
  }

  // Chiude la finestra del "ti vitti" in corso: se c'era un errore dell'IA da
  // punire e non l'hai chiamato, è un'occasione persa.
  function closeWindow() {
    if (callWin && callWin.opportunity && !callWin.called) {
      game.events.push({ t: now(), type: 'call-missed', card: callWin.card });
    }
    callWin = null;
  }

  function finish(outcome, state) {
    if (!game) return;
    closeWindow();
    game.outcome = outcome;          // 'win' | 'loss' | 'draw' | 'abandoned'
    game.durationMs = now();
    game.turns = state.turn;
    game.curve.push(snapshot(state));
    game.endedAt = new Date().toISOString();
    const all = load();
    all.push(game);
    save(all);
    game = null;
  }

  const api = {
    start(state, { mode, level, reward }) {
      t0 = performance.now();
      callWin = null;
      game = {
        v: 1,
        startedAt: new Date().toISOString(),
        mode, level, reward,
        firstPlayer: state.current === 0 ? 'human' : 'ai',
        events: [],
        curve: [snapshot(state)], // [ms, turno, carte tue, carte IA] a ogni cambio turno
      };
    },

    // La carta è appena stata girata: annotiamo cosa si poteva fare.
    humanDraw(state) {
      if (!game) return;
      closeWindow();
      game.pendingDraw = { t: now(), card: c(state.drawn), legal: moves(state), reshuffled: state.reshuffled || 0 };
    },

    // Prima di E.play: decisione dell'umano.
    // how = 'key' | 'click' | 'timeout' (il tempo è scaduto)
    // reactionMs = dal momento in cui la carta è leggibile (flip concluso)
    humanPlay(state, move, how, reactionMs) {
      if (!game) return;
      const d = game.pendingDraw || { card: c(state.drawn), legal: moves(state) };
      delete game.pendingDraw;
      const chosen = move.type;
      const legalChoice = chosen !== 'discard' && E.isLegal(state, move);
      let verdict;
      if (chosen === 'discard') verdict = d.legal.length ? 'missed' : 'correct-pass';
      else verdict = legalChoice ? 'played' : 'illegal';
      game.events.push({
        t: now(), type: 'human-card', card: d.card, legal: d.legal, chosen, how,
        reactionMs: Math.round(reactionMs), verdict,
        // con due mosse possibili: ha preferito centro o avversario?
        choice: d.legal.length > 1 ? chosen : undefined,
        reshuffled: d.reshuffled || undefined,
      });
    },

    // Prima di E.play: mossa dell'IA (missed = aveva una mossa e non l'ha vista).
    botPlay(state, move) {
      if (!game) return;
      const legal = moves(state);
      game.events.push({
        t: now(), type: 'ai-card', card: c(state.drawn), legal, chosen: move.type,
        verdict: move.type === 'discard' ? (legal.length ? 'missed' : 'correct-pass') : 'played',
      });
    },

    // Si apre la tua finestra del "ti vitti" (inizio del tuo turno).
    callWindowOpened(state) {
      if (!game) return;
      closeWindow();
      const m = state.pendingMistake;
      callWin = { opportunity: !!(m && m.player === 1), card: m && m.player === 1 ? c(m.card) : null, called: false };
    },

    humanCall(result, reactionMs) {
      if (!game) return;
      const opportunity = callWin ? callWin.opportunity : false;
      if (callWin) callWin.called = true;
      game.events.push({ t: now(), type: 'human-call', success: !!result.success, opportunity, reactionMs: Math.round(reactionMs) });
    },

    // Inizio turno IA: avevi sbagliato? (mistake = state.pendingMistake prima
    // del controllo) L'IA se n'è accorta?
    botCheck(mistake, caught) {
      if (!game || !mistake || mistake.player !== 0) return;
      game.events.push({ t: now(), type: 'ai-call', card: c(mistake.card), reason: mistake.reason, caught: !!caught });
    },

    turnChanged(state) {
      if (game) game.curve.push(snapshot(state));
    },

    // Fine partita (vittoria/sconfitta/pareggio) oppure abbandono.
    end(state) {
      if (!game) return;
      finish(state.winner === 0 ? 'win' : state.winner === 1 ? 'loss' : 'draw', state);
    },
    abandon(state) {
      if (game && game.events.length) finish('abandoned', state);
      else game = null; // partita appena iniziata e mai toccata: non serve
    },

    recording: () => !!game,
    games: load,
    clear() { localStorage.removeItem(KEY); },
    download() {
      const blob = new Blob([JSON.stringify(load(), null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tivitti-partite-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    },
  };

  root.TivittiRecorder = api;
})(typeof window !== 'undefined' ? window : globalThis);
