// =====================================================================
// TI VITTI — CLIENT ONLINE / LAN
// ---------------------------------------------------------------------
// Parla con server.js: riceve gli eventi (lista partite, inizio partita,
// mosse dell'avversario) e invia le proprie mosse, una alla volta e in
// ordine (seq), così l'altro browser le applica nella stessa sequenza.
//
// Funziona solo se la pagina è servita da server.js (`node server.js`, in
// LAN o ospitato online): con un server di file qualsiasi `available` resta false.
// Se la rete cade, EventSource si ricollega da solo e il server ci rimanda
// gli eventi persi; le mosse che non partono vengono rimandate finché il
// server non le conferma (il server ignora i doppioni grazie a seq).
// =====================================================================

(function (root) {
  const listeners = {};
  let es = null;
  let room = null;      // id della partita in corso
  let seq = 0;          // numero della prossima mossa che invio
  let chain = Promise.resolve(); // le mosse partono una dopo l'altra

  // Ogni scheda del browser è un giocatore diverso (comodo per provare da soli).
  const clientId = (() => {
    try {
      let id = sessionStorage.getItem('tivitti.client');
      if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)); sessionStorage.setItem('tivitti.client', id); }
      return id;
    } catch { return String(Math.random()).slice(2); }
  })();

  function emit(type, data, extra) { (listeners[type] || []).forEach((fn) => fn(data, extra)); }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Mossa: insiste finché il server non risponde (problemi di rete) per ~40 s.
  async function postAction(body) {
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        const res = await fetch('/api/action', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ client: clientId, nick: api.nick, ...body }),
        });
        if (res.status >= 500) throw new Error('server ' + res.status);
        const out = await res.json();
        if (out.error) emit('error', out.error);
        return out;
      } catch {
        if (attempt === 1) emit('network', false); // avvisa solo se il problema dura
        await sleep(Math.min(500 * 2 ** attempt, 4000));
      }
    }
    emit('error', 'Mossa non inviata: connessione persa.');
    return { error: 'rete' };
  }

  async function post(name, body = {}) {
    let out;
    try {
      const res = await fetch('/api/' + name, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client: clientId, nick: api.nick, ...body }),
      });
      out = await res.json().catch(() => ({ error: 'Risposta non valida dal server.' }));
    } catch { out = { error: 'Server non raggiungibile: controlla la connessione.' }; }
    if (out.error) emit('error', out.error);
    return out;
  }

  const api = {
    available: false, // c'è server.js dall'altra parte?
    connected: false,
    nick: '',
    rooms: [],

    on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },

    // Controlla se il server LAN c'è e, se sì, apre il canale degli eventi.
    async init(nick) {
      api.nick = nick;
      try {
        const r = await fetch('/api/ping', { cache: 'no-store' });
        api.available = r.ok && (await r.json()).server === 'tivitti';
      } catch { api.available = false; }
      if (api.available) api.connect();
      return api.available;
    },

    connect() {
      if (es) es.close();
      es = new EventSource(`/api/events?client=${encodeURIComponent(clientId)}&nick=${encodeURIComponent(api.nick)}`);
      es.addEventListener('hello', (e) => { api.connected = true; emit('status', true, JSON.parse(e.data)); });
      es.onerror = () => { api.connected = false; emit('status', false); };
      es.addEventListener('rooms', (e) => { api.rooms = JSON.parse(e.data); emit('rooms', api.rooms); });
      es.addEventListener('start', (e) => {
        const d = JSON.parse(e.data);
        room = d.room; seq = 0; chain = Promise.resolve();
        emit('start', d);
      });
      es.addEventListener('action', (e) => emit('action', JSON.parse(e.data)));
      es.addEventListener('opponent-left', (e) => { room = null; emit('opponent-left', JSON.parse(e.data)); });
      es.addEventListener('rematch-asked', (e) => emit('rematch-asked', JSON.parse(e.data)));
      es.addEventListener('opponent-away', (e) => emit('opponent-away', JSON.parse(e.data)));
      es.addEventListener('opponent-back', (e) => emit('opponent-back', JSON.parse(e.data)));
    },

    // Chiude il canale degli eventi (usato anche nei test per simulare una rete che cade).
    disconnect() { if (es) es.close(); es = null; api.connected = false; },
    setNick(n) { api.nick = n; },
    create(settings) { return post('create', settings); },
    join(roomId) { return post('join', { room: roomId }); },
    rematch() { return room ? post('rematch', { room }) : null; },
    leave() { room = null; return post('leave'); },

    // Invia una mossa: { t: 'draw' } | { t: 'play', move } | { t: 'call' }
    send(action) {
      if (!room) return;
      const r = room, n = seq++;
      chain = chain.then(() => postAction({ room: r, seq: n, action }));
    },
  };

  root.TivittiLAN = api;
})(window);
