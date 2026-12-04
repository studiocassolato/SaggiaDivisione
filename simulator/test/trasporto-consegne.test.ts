// Scenari di trasporto: buste, riepiloghi (checkpoint), stati di consegna, caselle. Regole S2–S7.
import { describe, expect, test } from 'vitest';
import { canon } from '../src/core/hash.js';
import { checkpointBody, covers } from '../src/sim/client.js';
import { DAY, LIMITS, MIN, SEC } from '../src/sim/relay.js';
import type { Ev } from '../src/core/types.js';
import { giro, rete } from './rete.js';

const headerOnly = (e: Ev): Ev => ({ id: e.id, h: e.h, sig: e.sig });

describe('T02 due telefoni mai online insieme, buste scadute, telefono fermo oltre 90 giorni (S6)', () => {
  test('il telefono rientrato dopo la scadenza riceve tutto dagli altri, senza mai incontrare l\'autore', () => {
    const t = rete();
    const e = t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 });
    t.pb1.sync(t.g); // giorno 0: Bruno pubblica dal primo telefono, poi lo spegne
    t.net.clock.advance(DAY); t.pa1.sync(t.g); // giorno 1: Anna riceve
    t.net.clock.advance(DAY); t.pb1.sync(t.g); // giorno 2: Bruno vede il riepilogo di Anna
    expect(t.pb1.delivery(t.g, e.id).replicated).toBe(true);
    expect(t.pb1.closed.has(e.id)).toBe(true);

    t.net.clock.advance(98 * DAY); // giorno 100: la busta è scaduta sul relay, e nessuno si è collegato
    const d = t.pb1.delivery(t.g, e.id);
    // gli stati non salgono soltanto: i riepiloghi sono scaduti, quindi nessuno risulta più "raggiunto"
    expect(d).toMatchObject({ reached: 0, inactive: 4, deliveredToAll: false, replicated: false });

    t.pb2.sync(t.g); // il secondo telefono di Bruno rientra: sul relay la busta non c'è più
    expect(t.b2.store.has(e.id)).toBe(false);
    t.net.clock.advance(DAY); t.pa1.sync(t.g); // Anna (mai online insieme a b2) vede che gli manca e glielo mette in casella
    expect(t.r1.mailboxSize(t.b2.deviceId)).toBeGreaterThan(0);
    t.net.clock.advance(DAY); t.pb2.sync(t.g);
    expect(t.b2.store.has(e.id)).toBe(true);
    expect(t.pb2.st(t.g).balances.EUR).toEqual(t.pa1.st(t.g).balances.EUR);
  });

  test('un evento non ancora replicato viene ripubblicato prima che la busta scada', () => {
    const t = rete();
    const e = t.b1.msg(t.g, 'ci siete?');
    t.pb1.sync(t.g);
    for (let i = 0; i < 4; i++) { t.net.clock.advance(60 * DAY); t.pb1.sync(t.g); } // 240 giorni: solo Bruno si collega
    expect(t.pb1.closed.has(e.id)).toBe(false);
    t.pc1.sync(t.g); // Carla arriva dopo otto mesi: la busta c'è ancora perché Bruno l'ha rinnovata
    expect(t.c1.store.get(e.id)?.erasable).toBe('ci siete?');
  });
});

describe('T28 nessun riepilogo valido dei destinatari: mai "consegnato a tutti" (S6)', () => {
  test('senza prove positive il conteggio resta a zero', () => {
    const t = rete();
    const e = t.b1.msg(t.g, 'ciao');
    t.pb1.sync(t.g);
    expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ saved: true, replicated: false, reached: 0, waiting: 4, deliveredToAll: false });
    t.net.clock.advance(91 * DAY); // tutti i riepiloghi scadono
    expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ reached: 0, waiting: 0, inactive: 4, deliveredToAll: false });
  });
  test('gruppo con una sola persona e un solo telefono: zero destinatari non è "consegnato a tutti"', () => {
    const t = rete({ soloAnna: true });
    t.anna.block(t.a2, {}, t.a1);
    const e = t.a1.msg(t.g, 'promemoria');
    t.pa1.sync(t.g);
    expect(t.pa1.delivery(t.g, e.id)).toMatchObject({ total: 0, reached: 0, deliveredToAll: false, replicated: false });
  });
  test('gruppo con una sola persona: "replicato" quando lo ha l\'altro suo telefono', () => {
    const t = rete({ soloAnna: true });
    const e = t.a1.msg(t.g, 'promemoria');
    giro([t.pa1, t.pa2], t.g);
    expect(t.pa1.delivery(t.g, e.id)).toMatchObject({ total: 1, reached: 1, deliveredToAll: true, replicated: true });
  });
});

describe('T29 riepilogo di chi ha l\'intestazione ma non il testo (S5)', () => {
  test('non copre l\'evento, l\'outbox resta aperta, e il testo arriva in casella', () => {
    const t = rete();
    const e = t.b1.msg(t.g, 'il codice del cancello è 4821');
    // il relay consegna a tutti tranne che a Carla; a Carla arriva per altra via una copia senza testo
    t.r1.withhold = (env, reader) => env.event.id === e.id && reader === t.c1.deviceId;
    t.pb1.push(t.g);
    t.c1.add(headerOnly(e));
    t.net.clock.advance(MIN);
    t.pc1.sync(t.g);
    const body = checkpointBody(t.c1.store, t.g, t.c1.state(t.g));
    expect(body.noErasable[t.b1.deviceId]).toEqual([e.id]);
    expect(covers(body, e, t.c1.store)).toBe(false);
    t.pb1.pull(t.g);
    expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ replicated: false, reached: 0 });
    expect(t.pb1.closed.has(e.id)).toBe(false);
    expect(t.pc1.historyStatus(t.g)).toBe('con lacune note');
    // Bruno vede dal riepilogo di Carla che le manca il testo e glielo manda in casella
    giro([t.pb1, t.pc1, t.pb1], t.g, 1);
    expect(t.c1.store.get(e.id)?.erasable).toBe('il codice del cancello è 4821');
    expect(t.pb1.delivery(t.g, e.id).replicated).toBe(true);
    expect(t.pb1.closed.has(e.id)).toBe(true);
  });
});

describe('T43 autore che non pubblica mai il testo di un suo messaggio (S5)', () => {
  test('nessuno ha nulla da rispedire: le caselle non si riempiono e il resto scorre', () => {
    const t = rete();
    const e = t.b1.msg(t.g, 'testo che non parte mai');
    t.b1.store.set(e.id, headerOnly(e)); // Bruno manda in giro solo l'intestazione
    const dopo = t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 });
    for (let i = 0; i < 4; i++) {
      giro(t.all, t.g, 1);
      for (const p of t.all) expect(t.r1.mailboxSize(p.me), 'giro ' + i).toBe(0);
    }
    for (const p of t.all) {
      expect(p.st(t.g).messages.find((m) => m.id === e.id)?.contentMissing).toBe(true);
      expect(p.historyStatus(t.g)).toBe('con lacune note');
    }
    // la spesa scritta dopo arriva a tutti ed è "replicata": un testo mancante non blocca la sincronizzazione
    expect(t.pb1.delivery(t.g, dopo.id)).toMatchObject({ deliveredToAll: true, replicated: true });
    expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ reached: 0, replicated: false });
    expect(new Set(t.all.map((p) => p.st(t.g).canonical())).size).toBe(1);
  });
});

describe('T51 valanga di eventi senza testo o firmati con le 24 parole: riepiloghi entro i limiti (S5)', () => {
  test('messaggi senza testo: al massimo 8 dichiarati, la testa si ferma prima del nono, nessuna copertura falsa', () => {
    const t = rete();
    const msgs: Ev[] = [];
    for (let i = 0; i < 300; i++) { const e = t.b1.msg(t.g, 'm' + i, { auth: t.b1.state(t.g).path.at(-1)!, deps: [] }); t.b1.store.set(e.id, headerOnly(e)); msgs.push(e); }
    t.pb1.push(t.g);
    t.pc1.pull(t.g);
    const st = t.c1.state(t.g);
    const body = checkpointBody(t.c1.store, t.g, st);
    expect(canon(body).length).toBeLessThanOrEqual(LIMITS.checkpointBytes);
    expect(body.noErasable[t.b1.deviceId].length).toBe(8);
    expect(covers(body, msgs[7], t.c1.store)).toBe(false); // ce l'ha, ma senza testo
    expect(covers(body, msgs[8], t.c1.store)).toBe(false); // il nono: la testa dichiarata si ferma prima
    expect(covers(body, msgs[299], t.c1.store)).toBe(false);
    t.pc1.publishCheckpoint(t.g);
    expect(t.r1.checkpoints(t.r1.session(t.a1.deviceId, (m) => t.a1.signRaw(m)), t.g).some((c) => c.device === t.c1.deviceId)).toBe(true);
  }, 120_000);

  test('oltre 128 eventi radice: solo numero e hash; chi ne ha di meno li riceve in casella una volta sola', () => {
    const t = rete();
    const target = t.b1.msg(t.g, 'x');
    giro(t.all, t.g, 1);
    const roots: Ev[] = [];
    const auth = t.a1.state(t.g).path.at(-1)!;
    for (let i = 0; i < 140; i++) roots.push(t.bruno.rootSign(t.b1, t.g, 'members', 'Accept', { n: i }, [target.id], { domain: 'service', auth, deps: [target.id] }));
    const body = checkpointBody(t.b1.store, t.g, t.b1.state(t.g));
    expect(body.roots.ids).toBeUndefined();
    expect(body.roots.count).toBe(140);
    expect(canon(body).length).toBeLessThanOrEqual(LIMITS.checkpointBytes);
    // il relay perde le buste: gli eventi radice possono arrivare solo dalle caselle
    t.r1.withhold = (env) => env.event.h.signer.kind === 'root';
    giro(t.all, t.g, 3);
    for (const p of t.all) expect(roots.every((e) => p.d.store.has(e.id)), p.d.name).toBe(true);
    expect(t.pb1.delivery(t.g, roots[0].id)).toMatchObject({ deliveredToAll: true });
    const before = t.all.map((p) => t.r1.mailboxSize(p.me));
    t.b1.msg(t.g, 'un altro'); // i riepiloghi cambiano contatore: gli eventi radice NON vengono rispediti
    giro(t.all, t.g, 2);
    for (const p of t.all) expect(t.r1.mailboxSize(p.me)).toBe(0);
    expect(before.every((n) => n === 0)).toBe(true);
  }, 120_000);
});

describe('T45 relay che nasconde o perde un blocco (S5)', () => {
  test('nascosto dal relay: i membri se lo scambiano in casella e smettono di cifrare per il telefono bloccato', () => {
    const t = rete();
    const block = t.anna.block(t.a2, { [t.g]: t.a1.state(t.g).path.at(-1)! }, t.a1);
    t.r1.hiddenIdentity.add(block.id);
    t.pb1.sync(t.g);
    expect(t.b1.store.has(block.id)).toBe(false); // dal relay non arriva
    expect(t.pb1.recipients(t.g)).toContain(t.a2.deviceId);
    t.pa1.sync(t.g); // Anna vede dal riepilogo di Bruno che la sua catena d'identità è più corta
    expect(t.r1.identityOf(t.anna.userId).some((x) => x.id === block.id)).toBe(false);
    expect(t.r1.mailboxSize(t.b1.deviceId)).toBeGreaterThan(0);
    giro([t.pa1, t.pb1, t.pc1], t.g, 2);
    for (const p of [t.pb1, t.pc1]) {
      expect(p.d.store.has(block.id)).toBe(true);
      expect(p.recipients(t.g)).not.toContain(t.a2.deviceId);
    }
    // il relay continua a far entrare il telefono bloccato, ma non c'è più niente che possa aprire
    const e = t.b1.msg(t.g, 'dopo il blocco');
    t.pb1.sync(t.g); t.pa2.pull(t.g);
    expect(t.a2.store.has(e.id)).toBe(false);
  });
  test('perso dal relay: il primo membro che si collega lo rideposita, e il relay chiude la porta', () => {
    const t = rete();
    const block = t.anna.block(t.a2, { [t.g]: t.a1.state(t.g).path.at(-1)! }, t.a1);
    giro([t.pa1, t.pb1], t.g, 1);
    const sess = () => t.r1.session(t.a2.deviceId, (m) => t.a2.signRaw(m));
    expect(sess().ok(t.g)).toBe(false);
    t.r1.loseIdentity(block.id);
    expect(sess().ok(t.g)).toBe(true); // il relay ha dimenticato il blocco
    t.pb1.sync(t.g); // Bruno ce l'ha: lo rimette
    expect(sess().ok(t.g)).toBe(false);
  });
});

describe('T88 (F-09) chi prenota la risposta e poi tace ritarda gli altri di un minuto, non di più (S7)', () => {
  test('la prenotazione decade dopo 60 secondi senza invii e non si può ripetere', () => {
    const t = rete();
    const s = (d: typeof t.a1) => t.r1.session(d.deviceId, (m) => d.signRaw(m));
    expect(t.r1.reserve(s(t.c1), t.b2.deviceId, 7).ok).toBe(true); // Carla: "rispondo io"... e poi niente
    const wait = t.r1.reserve(s(t.a1), t.b2.deviceId, 7);
    expect(wait.ok).toBe(false);
    t.net.clock.advance(59 * SEC);
    expect(t.r1.reserve(s(t.a1), t.b2.deviceId, 7).ok).toBe(false);
    t.net.clock.advance(2 * SEC);
    expect(t.r1.reserve(s(t.a1), t.b2.deviceId, 7).ok).toBe(true); // dopo un minuto tocca ad Anna
    t.net.clock.advance(10 * MIN);
    expect(t.r1.reserve(s(t.c1), t.b2.deviceId, 7).ok).toBe(false); // Carla non può riprenotare lo stesso contatore
  });
  test('chi non è nello stesso gruppo non può né prenotare né scrivere nella casella', () => {
    const t = rete();
    const dario = t.w.user('dario'); const d1 = dario.addDevice();
    const s = t.r1.session(d1.deviceId, (m) => d1.signRaw(m));
    expect(t.r1.reserve(s, t.b2.deviceId, 1).ok).toBe(false);
    expect(t.r1.postMailbox(s, t.b2.deviceId, { groupId: t.g, sender: d1.deviceId, expiresAt: 30 * DAY, wraps: [t.b2.deviceId], event: d1.addDeviceEvent, nonce: 'x' }).ok).toBe(false);
  });
});

describe('V6-16 e V6-17: "replicato" è una dichiarazione; l\'atto di nascita ha un campo suo', () => {
  test('un telefono scorretto può dichiarare di avere ciò che non ha salvato: l\'app lo conta, ma un solo onesto basta', () => {
    const t = rete();
    const e = t.b1.msg(t.g, 'importante');
    t.pb1.sync(t.g);
    // Carla dichiara la testa di Bruno senza aver scaricato nulla
    const s = t.r1.session(t.c1.deviceId, (m) => t.c1.signRaw(m));
    const body = checkpointBody(t.c1.store, t.g, t.c1.state(t.g));
    body.heads[t.b1.deviceId] = [e.id];
    expect(t.r1.putCheckpoint(s, { groupId: t.g, device: t.c1.deviceId, counter: 99, at: t.net.clock.now, expiresAt: t.net.clock.now + 90 * DAY, wraps: t.pc1.recipients(t.g), body }).ok).toBe(true);
    t.pb1.pull(t.g);
    expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ replicated: true, reached: 1 }); // è un'attestazione, non una prova
    expect(t.c1.store.has(e.id)).toBe(false);
  });
  test('chi non ha l\'atto di nascita pubblica un riepilogo vuoto e lo riceve per primo', () => {
    const t = rete({ soloAnna: true });
    const bruno = t.pb1;
    const inv = t.pa1.invite(t.g);
    bruno.requestEntry(inv);
    t.pa1.admit(t.g, t.pa1.pendingRequests(t.g)[0], 'mB', t.bruno);
    bruno.sync(t.g);
    const body = checkpointBody(t.b1.store, t.g, t.b1.state(t.g));
    expect(body).toMatchObject({ hasCreateGroup: false, heads: {} });
    expect(bruno.canSign(t.g)).toBe(false); // non firma finché non ha valutato il proprio ingresso
    t.pa1.sync(t.g);
    expect(t.r1.mailboxSize(t.b1.deviceId)).toBeGreaterThan(0);
    bruno.sync(t.g);
    expect(t.b1.state(t.g).exists).toBe(true);
    expect(bruno.canSign(t.g)).toBe(true);
  });
});
