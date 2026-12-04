// Review interna, terzo giro (seguito): controlli del TELEFONO che esistevano nel codice ma che nessun test metteva alla prova.
// Come per controlli-relay.test.ts: ogni test qui sotto è stato verificato togliendo il controllo corrispondente, e fallisce.
import { describe, expect, test } from 'vitest';
import { H, canon } from '../src/core/hash.js';
import type { Ev } from '../src/core/types.js';
import { Phone, checkpointBody, covers, recoverWithWords } from '../src/sim/client.js';
import { Crash, SigningApp } from '../src/sim/keystore.js';
import { LIMITS, SEC, type VirtualRelay } from '../src/sim/relay.js';
import { carryOver, checkCarry, matchSeats } from '../src/sim/riporto.js';
import type { Device } from '../src/sim/world.js';
import { entra, giro, ownChain, rete } from './rete.js';

type T = ReturnType<typeof rete>;
const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));
const headerOnly = (e: Ev): Ev => ({ id: e.id, h: e.h, sig: e.sig });
/** le buste del registro del gruppo, come le vede Anna */
const buste = (t: T) => { const r = t.r1.read(sess(t.a1, t.r1), t.g); return r.ok ? r.items.map((x) => x.env) : []; };
const cpDi = (t: T, d: Device) => t.r1.checkpoints(sess(t.a1, t.r1), t.g).find((c) => c.device === d.deviceId)!;

describe('telefono: buste e riepiloghi (S2, S5)', () => {
  test('oltre 64 destinatari: lo stesso evento parte in più buste, e ogni telefono è in una', () => {
    const t = rete();
    for (let i = 0; i < 17; i++) { // 17 amici con quattro telefoni ciascuno (il gruppo arriva a 20 persone): con Anna, Bruno e Carla fanno 73 telefoni
      const u = t.w.user('amico' + i);
      for (let k = 0; k < 4; k++) t.a1.add(u.addDevice().addDeviceEvent);
      t.a1.addMember(t.g, 'x' + i, u);
    }
    const tutti = t.pa1.recipients(t.g);
    expect(tutti).toHaveLength(73);
    const e = t.a1.msg(t.g, 'ciao a tutti');
    t.pa1.push(t.g);
    const sue = buste(t).filter((b) => b.event.id === e.id);
    expect(sue).toHaveLength(2);
    expect(sue.every((b) => b.wraps.length <= 64)).toBe(true);
    expect(sue.flatMap((b) => b.wraps).sort()).toEqual(tutti);
  });

  test('un riepilogo più vecchio non sostituisce quello più nuovo; un telefono che riparte riprende il numero dal relay', () => {
    const t = rete();
    const copia = t.r1.snapshot();
    t.b1.msg(t.g, 'nuovo');
    t.net.clock.advance(SEC); t.pb1.sync(t.g);
    t.pa1.pull(t.g);
    const visto = t.pa1.cps.get(t.g)!.get(t.b1.deviceId)!.counter;
    t.r1.rollback(copia); // il relay torna indietro: il riepilogo di Bruno che ha è più vecchio
    t.pa1.pull(t.g);
    expect(t.pa1.cps.get(t.g)!.get(t.b1.deviceId)!.counter).toBe(visto);
    // l'app di Carla riparte da zero in memoria (stesso telefono): il primo riepilogo che pubblica deve avere un numero più alto di quello sul relay
    const prima = cpDi(t, t.c1);
    t.net.clock.advance(5 * SEC);
    const riavviata = new Phone(t.c1, t.net);
    riavviata.sync(t.g);
    const dopo = cpDi(t, t.c1);
    expect(dopo.counter).toBeGreaterThan(prima.counter);
    expect(dopo.at).toBe(t.net.clock.now);
  });

  test('messaggi senza testo: con 64 tutto elencato, dal sessantacinquesimo non si copre più chi dichiara un testo', () => {
    for (const quanti of [64, 65]) {
      const t = rete();
      const msgs: Ev[] = [];
      for (let i = 0; i < quanti; i++) { const e = t.b1.msg(t.g, 'm' + i); t.c1.add(headerOnly(e)); msgs.push(e); }
      const dopo = t.b1.msg(t.g, 'con testo'); t.c1.add(dopo);
      const body = checkpointBody(t.c1.store, t.g, t.c1.state(t.g));
      expect(body.noErasable[t.b1.deviceId]).toHaveLength(64);
      if (quanti === 64) expect(covers(body, dopo, t.c1.store), '64 senza testo').toBe(true);
      else {
        expect(covers(body, msgs[64], t.c1.store), 'il sessantacinquesimo').toBe(false);
        expect(covers(body, dopo, t.c1.store), 'dopo il nono').toBe(false);
      }
    }
  });

  test('riepilogo oltre il limite: si tolgono le teste del telefono con la valanga di fork, non quelle degli altri', () => {
    const t = rete();
    t.c1.add(t.b1.msg(t.g, 'prima dei fork'));
    const base = t.b1.last.get(t.g)!;
    for (let i = 0; i < 12; i++) t.c1.add(t.b1.msg(t.g, 'fork' + i, { prev: base.id, seq: base.h.seq! + 1 }));
    t.c1.add(t.a1.msg(t.g, 'normale'));
    const vero = LIMITS.checkpointBytes;
    try {
      const pieno = checkpointBody(t.c1.store, t.g, t.c1.state(t.g));
      expect(pieno.heads[t.b1.deviceId].length).toBeGreaterThanOrEqual(12);
      LIMITS.checkpointBytes = canon(pieno).length - 1;
      const tagliato = checkpointBody(t.c1.store, t.g, t.c1.state(t.g));
      expect(canon(tagliato).length).toBeLessThanOrEqual(LIMITS.checkpointBytes);
      expect(tagliato.heads[t.b1.deviceId]).toEqual([]);
      expect(tagliato.heads[t.a1.deviceId]).toEqual(pieno.heads[t.a1.deviceId]);
    } finally { LIMITS.checkpointBytes = vero; }
  });

  test('elenco lungo di eventi radice: coperto solo se numero E impronta sono uguali ai miei', () => {
    const t = rete();
    const r = t.anna.rootSign(t.a1, t.g, 'members', 'MessageCreated', { nonce: 'r' }, [], { erasable: 'dalla radice', domain: 'chat' });
    const body = { ...checkpointBody(t.a1.store, t.g, t.a1.state(t.g)), roots: { count: 200, hash: 'impronta-sua' } };
    expect(covers(body, r, t.a1.store, { count: 200, hash: 'impronta-sua' })).toBe(true);
    expect(covers(body, r, t.a1.store, { count: 200, hash: 'impronta-mia' })).toBe(false);
    expect(covers(body, r, t.a1.store, { count: 199, hash: 'impronta-sua' })).toBe(false);
  });
});

describe('telefono: aiuto in casella (S7)', () => {
  /** il relay non consegna a b2 un messaggio di Anna; b2 si collega dopo, e il suo riepilogo mostra che gli manca */
  function manca() {
    const t = rete();
    t.r1.withhold = (_env, reader) => reader === t.b2.deviceId;
    const e = t.a1.msg(t.g, 'nascosto a b2');
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    t.net.clock.advance(SEC); t.pb2.sync(t.g);
    t.net.clock.advance(SEC); t.pa1.pull(t.g);
    expect(t.b2.store.has(e.id)).toBe(false);
    t.r1.takeMailbox(sess(t.b2, t.r1)); // si parte da una casella vuota
    return { ...t, e };
  }

  test('se un altro ha già prenotato la risposta si aspetta; poi si manda una volta sola', () => {
    const t = manca();
    expect(t.r1.reserve(sess(t.c1, t.r1), t.b2.deviceId, cpDi(t, t.b2).counter).ok).toBe(true); // Carla: "rispondo io"
    expect(t.pa1.help(t.g)).toBe(0);
    expect(t.r1.mailboxSize(t.b2.deviceId)).toBe(0);
    t.net.clock.advance(61 * SEC); // Carla tace: il turno decade
    const n = t.pa1.help(t.g);
    expect(n).toBeGreaterThan(0);
    expect(t.r1.mailboxSize(t.b2.deviceId)).toBe(n);
    t.net.clock.advance(SEC);
    expect(t.pa1.help(t.g)).toBe(0); // niente doppioni
    expect(t.r1.mailboxSize(t.b2.deviceId)).toBe(n);
    t.pb2.sync(t.g);
    expect(t.b2.store.get(t.e.id)?.erasable).toBe('nascosto a b2');
  });

  test('a un telefono bloccato non si manda nulla, anche se il suo riepilogo è ancora sul relay', () => {
    const t = manca();
    t.a1.add(t.bruno.block(t.b2, { [t.g]: t.a1.state(t.g).path.at(-1)! }));
    t.net.clock.advance(61 * SEC);
    t.pa1.help(t.g); // agli altri manda il blocco (la loro catena di Bruno è più corta della sua), a b2 niente
    expect(t.r1.mailboxSize(t.b2.deviceId)).toBe(0);
  });
});

describe('telefono: avviso di rimozione (S1, S7)', () => {
  test('arriva fino all\'uscita e non oltre, solo ciò che le manca, e mai a un telefono bloccato', () => {
    const t = rete();
    const c2 = t.carla.addDevice(); ownChain(t.w, c2);
    t.c1.add(c2.addDeviceEvent);
    const pc2 = new Phone(c2, t.net);
    pc2.hints.set(t.g, ['relay-1']);
    giro([t.pc1, t.pa1, t.pb1, pc2, t.pc1, t.pa1], t.g, 2); // il secondo telefono di Carla è noto a tutti e ha il gruppo
    expect(pc2.st(t.g).exists).toBe(true);
    t.a1.add(t.carla.block(c2, { [t.g]: t.a1.state(t.g).path.at(-1)! })); // poi Carla lo blocca (perso)
    giro(t.all, t.g, 2); // tutti allineati: il riepilogo di Carla copre tutto
    t.a1.removeMember(t.g, 'mC');
    giro([t.pa1, t.pb1], t.g, 2);
    const dopo = t.b1.msg(t.g, 'scritto dopo la rimozione, prima della nuova lista');
    giro([t.pb1, t.pa1], t.g, 2);
    expect(t.a1.store.has(dopo.id)).toBe(true);
    t.r1.takeMailbox(sess(t.c1, t.r1));
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    const inCasella = t.r1.mailboxSize(t.c1.deviceId);
    expect(inCasella).toBeGreaterThan(0);
    expect(inCasella).toBeLessThanOrEqual(3); // la rimozione e poco altro: il resto lo aveva già
    expect(t.r1.mailboxSize(c2.deviceId)).toBe(0);
    t.pc1.sync(t.g);
    expect(t.pc1.groupKind(t.g)).toBe('gruppo passato');
    expect(t.c1.store.has(dopo.id)).toBe(false);
  });
});

describe('telefono: lista d\'accesso e stato dello storico (S1, S7)', () => {
  test('relay che ha perso la lista: solo il telefono principale del proprietario la rimette', () => {
    const t = rete();
    t.r1.wipe();
    t.pb1.sync(t.g);
    expect(t.pb1.alerts.some((a) => a.includes('ripubblicata'))).toBe(false);
    t.pa1.sync(t.g);
    expect(t.pa1.alerts).toContain('il relay relay-1 non ha più la lista d\'accesso: ripubblicata');
    expect(t.r1.list(t.g)!.users.sort()).toEqual([t.anna.userId, t.bruno.userId, t.carla.userId].sort());
  });

  test('lista che non coincide con i membri del registro: chi la legge lo dice', () => {
    const t = rete();
    const zed = t.w.user('zed');
    expect(t.pa1.publishList(t.g, { users: [t.anna.userId, t.bruno.userId, t.carla.userId, zed.userId] }).ok).toBe(true);
    t.pb1.sync(t.g);
    expect(t.pb1.alerts).toContain('la lista d\'accesso non coincide con i membri del registro');
  });

  test('una fonte che dichiara un evento che non ho: "con lacune note"; i miei telefoni non sono fonti', () => {
    const t = rete();
    t.r1.withhold = (env, reader) => reader === t.a1.deviceId && env.event.h.signer.kind === 'device' && env.event.h.signer.deviceId === t.b1.deviceId && env.event.h.type === 'MessageCreated';
    t.r1.dropMailbox = () => true;
    expect(t.pa1.historyStatus(t.g)).toBe('allineato a 2 fonti');
    t.b1.msg(t.g, 'che Anna non riceve');
    giro([t.pb1, t.pc1, t.pa1], t.g, 2);
    expect(t.pa1.historyStatus(t.g)).toBe('con lacune note');
    const s = rete({ soloAnna: true });
    giro([s.pa1, s.pa2], s.g, 2);
    expect(s.pa1.historyStatus(s.g)).toBe('non verificabile, nessuna fonte');
  });

  test('un telefono che ha smesso di firmare non firma nemmeno un invito', () => {
    const t = rete();
    expect(t.pb1.canSign(t.g)).toBe(true);
    t.pb1.noSign.add(t.g);
    expect(t.pb1.canSign(t.g)).toBe(false);
    expect(() => t.pb1.invite(t.g)).toThrow('questo telefono non firma in questo gruppo');
  });
});

describe('telefono: recupero con le 24 parole (S9)', () => {
  test('il telefono nuovo si prende la catena d\'identità dal relay, e il suo riepilogo vuoto va solo ai telefoni della lista', () => {
    const t = rete();
    const { phone } = recoverWithWords(t.carla, t.net);
    expect(phone.d.store.has(t.c1.addDeviceEvent.id)).toBe(true); // letta dal relay, non copiata dal vecchio telefono
    const zed = t.w.user('zed'); const z1 = zed.addDevice();
    phone.d.add(z1.addDeviceEvent); // conosce anche qualcuno che nel gruppo non c'è
    phone.sync(t.g);
    const cp = t.r1.checkpoints(sess(t.a1, t.r1), t.g).find((c) => c.device === phone.me)!;
    expect(cp.body.hasCreateGroup).toBe(false);
    expect(cp.wraps).toContain(t.a1.deviceId);
    expect(cp.wraps).not.toContain(z1.deviceId);
  });

  test('l\'elenco dei gruppi non è cifrato per i telefoni bloccati', () => {
    const t = rete();
    const c2 = t.carla.addDevice();
    t.c1.add(c2.addDeviceEvent, t.carla.block(c2, {}));
    const c3 = t.carla.addDevice();
    t.c1.add(c3.addDeviceEvent);
    t.pc1.writeManifest([t.g]);
    const n = t.boot.challenge();
    const ms = t.boot.manifests(t.carla.userId, { rootPub: t.carla.rootPub, nonce: n, sig: t.carla.rootSignRaw(H('challenge', 'boot', n)) });
    const mio = ms.filter((m) => m.device === t.c1.deviceId).sort((a, b) => b.counter - a.counter)[0];
    expect(mio.recipients).toContain(c3.deviceId);
    expect(mio.recipients).not.toContain(c2.deviceId);
  });
});

describe('firma e spegnimenti (I9)', () => {
  const conApp = () => { const t = rete(); const app = new SigningApp(t.pb1); app.enter(t.g); return { ...t, app, firma: (x: string, crash?: Parameters<SigningApp['sign']>[2]) => app.sign(t.g, () => t.b1.msg(t.g, x), crash) }; };

  test('gruppo sparito dal database con il contatore già avanti: non è un ingresso interrotto, non si firma', () => {
    const t = conApp();
    t.firma('zero');
    t.app.groups.delete(t.g);
    expect(t.app.restart()[t.g]).toBe('non firmare');
    expect(t.app.groups.has(t.g)).toBe(false);
    expect(t.pb1.noSign.has(t.g)).toBe(true);
  });

  test('entrare di nuovo in un gruppo non azzera il contatore', () => {
    const t = conApp();
    t.firma('zero'); t.firma('uno');
    t.app.enter(t.g);
    expect(t.app.counters.get(t.g)).toBe(1);
  });

  test('ingresso interrotto: alla ripresa il gruppo torna nel database', () => {
    const t = rete();
    const app = new SigningApp(t.pc1);
    expect(() => app.enter(t.g, true)).toThrow(Crash);
    expect(app.restart()[t.g]).toBe('riprendi ingresso');
    expect(app.groups.has(t.g)).toBe(true);
    expect(app.dbSeq(t.g)).toBe(-1);
  });

  test('dopo un ripristino del database non si firma finché non si rifà il controllo di avvio', () => {
    const t = conApp();
    t.firma('zero');
    t.app.restore(t.app.snapshot());
    expect(t.app.canSign(t.g)).toBe(false);
    expect(t.app.restart()[t.g]).toBe('pubblica');
    expect(t.app.canSign(t.g)).toBe(true);
  });

  for (const punto of ['tra 1 e 2', 'tra 2 e 3'] as const) {
    test(`spento ${punto}: all'avvio la firma rimasta a metà parte subito, senza aspettare un collegamento`, () => {
      const t = conApp();
      expect(() => t.firma('a metà', punto)).toThrow(Crash);
      const ev = t.b1.last.get(t.g)!;
      expect(buste(t).some((b) => b.event.id === ev.id)).toBe(false);
      t.app.restart();
      expect(buste(t).some((b) => b.event.id === ev.id)).toBe(true);
    });
  }
});

describe('proprietario perso: riporto dei saldi (§13.2)', () => {
  function vecchioENuovo() {
    const t = rete();
    t.a1.expense(t.g, 'mA', 90, { mA: 30, mB: 30, mC: 30 });
    t.c1.expense(t.g, 'mC', 500, { mA: 500 }, 'JPY');
    giro(t.all, t.g, 2);
    const anna2 = t.w.user('anna-nuova'); const n1 = anna2.addDevice(); ownChain(t.w, n1);
    const pn = new Phone(n1, t.net);
    const g2 = t.b1.createGroup('n1');
    expect(t.pb1.publishList(g2).ok).toBe(true);
    t.pb1.sync(g2);
    entra(g2, t.pb1, t.pc1, 'n2', t.w);
    entra(g2, t.pb1, pn, 'n3', t.w);
    giro([t.pb1, t.pc1, pn], g2, 3);
    const map = matchSeats(t.b1.state(t.g), t.b1.state(g2), { mA: 'n3' }).map;
    return { ...t, g2, nuovi: [t.pb1, t.pc1, pn], map };
  }

  test('l\'abbinamento scelto a mano vince su quello automatico', () => {
    const t = vecchioENuovo();
    expect(t.map.mB).toBe('n1');
    expect(matchSeats(t.b1.state(t.g), t.b1.state(t.g2), { mA: 'n3', mB: 'n2' }).map.mB).toBe('n2');
  });

  test('un riporto cancellato, o in una valuta che nel gruppo vecchio non c\'è: il controllo lo segnala', () => {
    const t = vecchioENuovo();
    const riporti = carryOver(t.b1, t.g2, t.g, t.b1.state(t.g), t.map);
    giro(t.nuovi, t.g2, 2);
    const controlla = () => checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), t.map);
    expect(controlla()).toEqual([]);
    const yen = riporti.find((r) => r.h.payload.currency === 'JPY')!;
    t.b1.deleteExpense(t.g2, [yen.id]);
    giro(t.nuovi, t.g2, 2);
    expect(controlla().some((d) => d.includes('JPY'))).toBe(true);
    // un riporto "in regola" sui posti giusti, ma in dollari: nel gruppo vecchio non c'erano dollari
    carryOver(t.b1, t.g2, t.g, { balances: { USD: { mB: '5', mC: '-5' } } } as any, t.map);
    giro(t.nuovi, t.g2, 2);
    expect(controlla().some((d) => d.includes('USD'))).toBe(true);
  });
});

describe('trovato dalle partite a caso sulla rete', () => {
  test('chi entra dopo una rimozione riceve l\'identità di chi è uscito e può verificare i suoi eventi vecchi', () => {
    const t = rete();
    const spesa = t.c1.expense(t.g, 'mC', 30, { mA: 10, mB: 10, mC: 10 });
    giro(t.all, t.g, 2);
    t.a1.removeMember(t.g, 'mC');
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
    const pd = new Phone(d1, t.net);
    entra(t.g, t.pa1, pd, 'mD', t.w);
    const vivi = [t.pa1, t.pa2, t.pb1, t.pb2, pd];
    giro(vivi, t.g, 4);
    expect(pd.st(t.g).events.get(spesa.id)?.status).toBe('evaluated'); // il relay non gli dà la catena di Carla: gliela mandano gli altri
    expect(pd.historyStatus(t.g)).toBe('allineato a 2 fonti');
    expect(pd.st(t.g).canonical()).toBe(t.pa1.st(t.g).canonical());
  });
});
