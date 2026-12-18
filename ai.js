// =====================================================================
// TI VITTI — IA
// ---------------------------------------------------------------------
// Nel Ti vitti le decisioni sono poche: la vera abilità è l'ATTENZIONE.
// Per questo i livelli non cambiano "quanto è furba" l'IA ma:
//   miss   = probabilità di NON vedere una mossa valida (svista)
//   catch  = probabilità di accorgersi di un tuo errore e dire "ti vitti"
//   smart  = se può scegliere, preferisce il CENTRO invece di scaricare la
//            carta su di te. Verificato con sim.js (2026-12-18): chi preferisce
//            il centro vince il 53-54% contro chi preferisce l'avversario, in
//            tutte le modalità. (Prima era il contrario, e indeboliva l'IA.)
//
// L'IA non bara: guarda solo informazioni pubbliche (centro, cime degli
// scoperti, la propria carta girata).
// =====================================================================

(function (root) {
  const E = root.TivittiEngine || (typeof require !== 'undefined' && require('./engine.js'));

  // window     = millisecondi che TU hai per spostare ogni carta girata, prima
  //              che finisca tra le tue usate e il turno passi (uguale per ogni
  //              carta, così il timer non rivela se una mossa c'è o no).
  // callWindow = millisecondi, dall'inizio del tuo turno, in cui puoi dire
  //              "ti vitti!". Girando una carta la finestra si chiude prima.
  const LEVELS = {
    facile:    { label: 'Facile',    miss: 0.35, catch: 0.25, smart: false, window: 3000, callWindow: 3000 },
    medio:     { label: 'Medio',     miss: 0.12, catch: 0.60, smart: false, window: 2000, callWindow: 2000 },
    // Difficile ammorbidito il 2026-12-18 (era miss 0.02, catch 0.95, 1,3 s): contro
    // un modello del giocatore reale vinceva ~90% in Lampo; ora ~70%, e batte
    // ancora Medio nel 66% delle partite IA contro IA.
    difficile: { label: 'Difficile', miss: 0.05, catch: 0.85, smart: true,  window: 1500, callWindow: 1500 },
  };

  // Decide dove mettere la carta girata.
  function chooseMove(state, level, rng = Math.random) {
    const moves = E.legalMoves(state);
    if (moves.length === 0) return { type: 'discard' };
    if (rng() < level.miss) return { type: 'discard' }; // svista
    if (level.smart) {
      const center = moves.find((m) => m.type === 'center');
      if (center) return center;
    }
    return moves[Math.floor(rng() * moves.length)];
  }

  // Si accorge dell'errore dell'avversario?
  function wantsToCall(state, me, level, rng = Math.random) {
    const m = state.pendingMistake;
    return !!m && m.player !== me && rng() < level.catch;
  }

  // Gioca un intero turno in un colpo solo (usato dalla simulazione).
  // L'interfaccia invece lo fa passo-passo per mostrare le animazioni.
  function playTurn(state, level, rng = Math.random) {
    const me = state.current;
    while (state.current === me && state.phase === 'draw') {
      E.draw(state);
      E.play(state, chooseMove(state, level, rng));
    }
  }

  const api = { LEVELS, chooseMove, wantsToCall, playTurn };
  root.TivittiAI = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
