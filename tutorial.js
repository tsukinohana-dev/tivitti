// =====================================================================
// TI VITTI — TUTORIAL GUIDATO
// ---------------------------------------------------------------------
// Alla prima apertura il gioco parte da qui: una partita contro un bot con
// mazzo e mosse decise in anticipo. Un riquadro ("coach") dice cosa fare;
// sono permesse solo le mosse del passo in corso, e il tempo non scade.
//
// Passi: gira → centro → mazzetto avversario → salta → (turno del bot, che
// sbaglia apposta) → ti vitti → scelta centro/avversario → fine.
// Si può rivedere dal menù ("Rivedi il tutorial").
//
// Usa le funzioni e le variabili di ui.js (stesso spazio globale).
// =====================================================================

(function (root) {
  const DONE_KEY = 'tivitti.tutorialDone';
  const c = (value, suit) => ({ value, suit });

  // Mazzo del tutorial: 4 semi dall'Asso al 5 (20 carte, tutte presenti).
  const MODE = { id: 'tutorial', label: 'Tutorial', suits: ['coppe', 'denari', 'spade', 'bastoni'], maxValue: 5 };
  // Ordine in cui escono le carte (la prima è la prima girata).
  const YOU_CARDS = [c(1, 'coppe'), c(3, 'spade'), c(5, 'bastoni'), c(3, 'coppe'), c(2, 'bastoni')];
  const BOT_CARDS = [c(2, 'coppe'), c(4, 'spade')];
  const BOT_USED = [c(4, 'denari')]; // cima del mazzetto del bot all'inizio
  // Mosse del bot: mette il 2 di coppe al centro, poi "non vede" il 4 di spade.
  const BOT_MOVES = [{ type: 'center', suit: 'coppe' }, { type: 'discard' }];

  // Passi. expect = l'unica azione permessa; 'next' = pulsante Avanti; 'bot' = aspetta il bot.
  const STEPS = [
    { expect: 'next', title: 'Benvenuto a Ti vitti!',
      text: 'Vince chi finisce per primo le sue carte. Ti guido in una partita di prova: segui le indicazioni, il tempo qui non scade.' },
    { expect: 'draw', target: '[data-key="me-covered"]', title: 'Gira una carta',
      text: 'Questo è il tuo mazzetto coperto. Premi <kbd>↓</kbd> (o <kbd>S</kbd>), oppure cliccalo.' },
    { expect: 'center', target: '#center', title: 'Al centro',
      text: 'Un <b>Asso</b> apre la scala del suo seme al centro; poi si sale: 2, 3, 4… Premi <kbd>↑</kbd> (o <kbd>W</kbd>), oppure clicca il centro.' },
    { expect: 'opponent', target: '#ai-row', title: 'Sul mazzetto avversario',
      text: 'Hai giocato bene, quindi la carta dopo si è girata da sola. Il <b>3</b> si può appoggiare sulla cima delle carte usate dell\'avversario, che è un <b>4</b>: basta un valore <b>±1</b>, seme qualsiasi. Premi <kbd>←</kbd> (o <kbd>A</kbd>).' },
    { expect: 'skip', target: '[data-key="me-play"]', title: 'Nessuna mossa: salta',
      text: 'Il 5 di bastoni non va al centro (manca l\'Asso di bastoni) e non è ±1 del 3. Premi <kbd>→</kbd> (o <kbd>D</kbd>): finisce tra le tue usate e tocca all\'avversario. In partita, se non fai niente, ci pensa il tempo.' },
    { expect: 'bot', target: '#ai-row', title: 'Turno dell\'avversario',
      text: 'Guarda bene cosa fa: anche lui deve muovere quando può…' },
    { expect: 'call', target: '#tivitti', title: 'TI VITTI!',
      text: 'Ha scartato il <b>4 di spade</b>, ma poteva appoggiarlo sul tuo <b>5</b>! All\'inizio del tuo turno, prima di girare, premi <kbd>Spazio</kbd> o il pulsante <b>Ti vitti!</b> In partita hai pochi secondi: più sei veloce, più EXP.' },
    { expect: 'draw', target: '[data-key="me-covered"]', title: 'Turno extra',
      text: 'Lo hai beccato: oltre a questo turno ne avrai un altro. (Nel menù puoi scegliere invece «+1 carta a chi sbaglia».) Gira la prossima carta: <kbd>↓</kbd>.' },
    { expect: 'center', target: '#center', title: 'Quando puoi scegliere',
      text: 'Il 3 di coppe va sia al centro (sul 2) sia sul 4 dell\'avversario. Di solito <b>il centro conviene</b>: lo dicono le simulazioni. Premi <kbd>↑</kbd>.' },
    { expect: 'next', title: 'Sei pronto!',
      text: 'Ricapitolando: <kbd>↓</kbd> gira · <kbd>↑</kbd> centro · <kbd>←</kbd> avversario · <kbd>→</kbd> salta · <kbd>Spazio</kbd> ti vitti · <kbd>L</kbd> cronaca. Ora scegli come giocare.',
      button: 'Al menù' },
  ];

  let i = -1;
  let botMoves = [];

  function buildState() {
    const s = E.newGame({ mode: MODE, reward: 'extra', firstPlayer: 0, names: ['Tu', 'Bot'] });
    const used = [...YOU_CARDS, ...BOT_CARDS, ...BOT_USED].map((k) => `${k.value}${k.suit}`);
    const rest = [];
    for (const suit of MODE.suits) for (let v = 1; v <= MODE.maxValue; v++) if (!used.includes(`${v}${suit}`)) rest.push(c(v, suit));
    // La cima del coperto è l'ULTIMO elemento: il resto va sotto, in ordine inverso le carte del copione.
    s.players[0].covered = [...rest.slice(0, 6), ...YOU_CARDS.slice().reverse()];
    s.players[1].covered = [...rest.slice(6), ...BOT_CARDS.slice().reverse()];
    s.players[0].faceUp = [];
    s.players[1].faceUp = BOT_USED.slice();
    s.log = ['Partita guidata: segui le indicazioni.'];
    return s;
  }

  function coach() {
    const st = STEPS[i];
    const box = $('coach');
    box.innerHTML =
      `<span class="coach-step">${i + 1}/${STEPS.length}</span><strong>${st.title}</strong><p>${st.text}</p>` +
      (st.expect === 'next' ? `<button id="coach-next" class="btn-primary">${st.button || 'Avanti'} <kbd>Invio</kbd></button>` : '');
    box.hidden = false;
    if (st.expect === 'next') $('coach-next').addEventListener('click', () => api.event('next'));
    document.querySelectorAll('.coach-target').forEach((el) => el.classList.remove('coach-target'));
    if (st.target) document.querySelector(st.target)?.classList.add('coach-target');
  }

  function advance() {
    i++;
    if (i >= STEPS.length) return finish();
    // il riquadro si aggiorna dopo il render di ui.js (le carte vengono ridisegnate)
    setTimeout(coach, 30);
  }

  function finish() {
    api.active = false;
    try { localStorage.setItem(DONE_KEY, '1'); } catch {}
    $('coach').hidden = true;
    document.body.classList.remove('in-tutorial');
    document.querySelectorAll('.coach-target').forEach((el) => el.classList.remove('coach-target'));
    openMenu();
  }

  const api = {
    active: false,
    needed() { try { return !localStorage.getItem(DONE_KEY); } catch { return false; } },

    start() {
      closeMenu();
      stopGame();
      lanGame = null; ME = 0; BOT = 1;
      api.active = true;
      i = -1;
      botMoves = BOT_MOVES.slice();
      document.body.classList.add('in-tutorial');
      state = buildState();
      // Tempi infiniti: nel tutorial non scade niente.
      level = { ...AI.LEVELS.facile, label: 'Tutorial', window: 1e9, callWindow: 1e9 };
      closeCallWindow();
      render();
      advance();
    },

    // ui.js chiede il permesso prima di ogni azione del giocatore.
    allow(action) {
      if (!api.active) return true;
      const ok = STEPS[i] && STEPS[i].expect === action;
      if (!ok && action !== 'log') {
        const box = $('coach');
        box.classList.remove('nudge'); void box.offsetWidth; box.classList.add('nudge');
      }
      return ok || action === 'log';
    },

    // Azione avvenuta (o fine turno del bot): si passa al passo dopo.
    event(name) {
      if (!api.active || !STEPS[i] || STEPS[i].expect !== name) return;
      advance();
    },

    // Rinfresca l'evidenziazione dopo ogni render (gli elementi vengono ricreati).
    afterRender() {
      if (!api.active || !STEPS[i] || !STEPS[i].target) return;
      document.querySelector(STEPS[i].target)?.classList.add('coach-target');
    },

    botMove() { return botMoves.shift() || { type: 'discard' }; },
  };

  root.TivittiTutorial = api;
})(window);
