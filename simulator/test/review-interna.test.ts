// Review interna del relay finto (4 dicembre 2026): un test per ogni rilievo confermato.
// Ogni test riproduce il guasto che i revisori avevano trovato e fissa il comportamento corretto.
import { describe, expect, test } from 'vitest';
import { eventIdOf } from '../src/core/crypto.js';
import { H } from '../src/core/hash.js';
import { Phone } from '../src/sim/client.js';
import { Crash, SigningApp } from '../src/sim/keystore.js';
import { DAY, MIN, type Session } from '../src/sim/relay.js';
import { carryOver, checkCarry, debtsOf, matchSeats } from '../src/sim/riporto.js';
import type { Device } from '../src/sim/world.js';
import { entra, giro, ownChain, rete } from './rete.js';

const sess = (t: ReturnType<typeof rete>, d: Device, r = t.r1) => r.session(d.deviceId, (m) => d.signRaw(m));

describe('relay: identità (S0)', () => {
  test('una copia contraffatta di un blocco non occupa il posto di quella vera', () => {
    const t = rete();
    const blocco = t.anna.block(t.a2, {});
    const falso = { ...blocco, h: { ...blocco.h, payload: { ...blocco.h.payload, nonce: 'alterato' } } }; // stesso id e firma, contenuto diverso
    expect(t.r1.depositIdentity(falso)).toMatchObject({ ok: false, why: 'identificativo che non corrisponde al contenuto' });
    expect(t.r1.depositIdentity(blocco).ok).toBe(true);
    expect(sess(t, t.a2).ok(t.g)).toBe(false);
  });

  test('chi ha molti telefoni vecchi e bloccati entra lo stesso in sala d\'attesa, e dopo un relay perso la sua catena torna intera', () => {
    const t = rete({ soloAnna: true });
    for (let i = 0; i < 8; i++) { const d = t.bruno.addDevice(); t.bruno.block(d, {}); } // otto telefoni cambiati negli anni
    ownChain(t.w, t.b1);
    const catena = [...t.b1.store.values()].filter((e) => e.h.family === 'identity' && e.h.groupId === t.bruno.userId).length;
    expect(catena).toBe(2 + 8 + 8);
    entra(t.g, t.pa1, t.pb1, 'mB', t.w);
    giro([t.pa1, t.pb1], t.g, 2);
    expect(t.r1.identityOf(t.bruno.userId)).toHaveLength(catena);
    t.r1.wipe();
    giro([t.pa1, t.pb1], t.g, 2);
    expect(t.r1.identityOf(t.bruno.userId)).toHaveLength(catena);
  });

  test('la catena di chi è entrato e poi è stato rimosso non viene cancellata', () => {
    const t = rete();
    t.a1.removeMember(t.g, 'mC');
    t.pa1.publishList(t.g, { confirmRemovals: true });
    t.net.clock.advance(60 * DAY);
    giro([t.pa1, t.pb1], t.g, 1);
    expect(t.r1.identityOf(t.carla.userId).length).toBeGreaterThan(0);
  });
});

describe('relay: chi può leggere e scrivere cosa (S0, S1, S7, S8)', () => {
  test('un estraneo, o chi è ancora in sala d\'attesa, non legge né la lista né le identità degli altri', () => {
    const t = rete({ soloAnna: true });
    const zed = t.w.user('zed'); const z1 = zed.addDevice();
    expect(t.r1.readList(sess(t, z1), t.g)).toBeUndefined();
    expect(t.r1.readIdentity(sess(t, z1), t.anna.userId)).toEqual([]);
    expect(t.pb1.requestEntry(t.pa1.invite(t.g)).ok).toBe(true);
    t.pb1.sync(t.g);
    expect([...t.b1.store.values()].some((e) => e.h.groupId === t.anna.userId)).toBe(false); // in sala d'attesa non legge nulla
    expect(t.r1.readList(sess(t, t.b1), t.g)).toBeUndefined();
    // il proprietario invece legge la catena di chi chiede di entrare: gli serve per ammetterlo
    expect(t.r1.readIdentity(sess(t, t.a1), t.bruno.userId).length).toBeGreaterThan(0);
  });

  test('una sessione costruita a mano non vale: serve la challenge firmata', () => {
    const t = rete();
    const finta: Session = { deviceId: t.a1.deviceId, proof: { nonce: 'x', sig: 'y' }, ok: () => true, any: () => true, known: () => true };
    expect(t.r1.reserve(finta, t.b2.deviceId, 1).ok).toBe(false);
    expect(t.r1.read(finta, t.g).ok).toBe(false);
    expect(t.r1.checkpoints(finta, t.g)).toEqual([]);
    expect(t.r1.takeMailbox(finta)).toEqual([]);
    expect(t.r1.readList(finta, t.g)).toBeUndefined();
  });

  test('un telefono bloccato non può prenotare la risposta a una casella per far aspettare gli altri', () => {
    const t = rete();
    t.r1.depositIdentity(t.anna.block(t.a2, {}));
    expect(t.r1.reserve(sess(t, t.a2), t.b2.deviceId, 5).ok).toBe(false);
    expect(t.r1.reserve(sess(t, t.c1), t.b2.deviceId, 5).ok).toBe(true);
    expect(t.r1.reserve(sess(t, t.a1), t.b2.deviceId, 4)).toMatchObject({ ok: false, why: 'richiesta più vecchia di quella in corso' });
  });

  test('sala d\'attesa: non ci si presenta a nome di un altro, e il codice breve lo ricava il proprietario', () => {
    const t = rete({ soloAnna: true });
    const inv = t.pa1.invite(t.g);
    const catenaDiCarla = t.w.identity.filter((e) => e.h.groupId === t.carla.userId); // è pubblica: chiunque può averla
    const n = t.r1.challenge();
    // Bruno si presenta con la catena di Carla ma senza la chiave del suo telefono
    expect(t.r1.requestEntry(inv, t.c1.deviceId, catenaDiCarla, { nonce: n, sig: t.b1.signRaw(H('challenge', 'relay-1', n)) })).toMatchObject({ ok: false, why: 'manca la prova di possesso della chiave del dispositivo' });
    expect(t.r1.identityOf(t.carla.userId)).toEqual([]); // e non lascia tracce
    expect(t.pa1.pendingRequests(t.g)).toEqual([]);
    // Mallory non può far comparire il codice di Bruno: il codice viene dallo userId di chi chiede
    const mallory = t.w.user('mallory'); const m1 = mallory.addDevice(); ownChain(t.w, m1);
    const pm = new Phone(m1, t.net);
    expect(pm.requestEntry(inv).ok).toBe(true);
    const req = t.pa1.pendingRequests(t.g)[0];
    expect(req.code).toBe(Phone.codeOf(mallory.userId));
    expect(req.code).not.toBe(t.pb1.code);
    // la stessa persona che riprova non consuma altri posti
    for (let i = 0; i < 6; i++) expect(pm.requestEntry(inv).ok).toBe(true);
    expect(t.pa1.pendingRequests(t.g)).toHaveLength(1);
  });

  test('il relay non si fida delle date e dei mittenti dichiarati', () => {
    const t = rete();
    const s = sess(t, t.c1);
    const body = t.r1.checkpoints(s, t.g).find((c) => c.device === t.c1.deviceId)!.body;
    const cp = { groupId: t.g, device: t.c1.deviceId, counter: 500, at: t.net.clock.now, ttl: 400 * DAY, wraps: [], body };
    expect(t.r1.putCheckpoint(s, cp)).toMatchObject({ ok: false, why: 'durata del checkpoint fuori dai limiti' });
    // la data la mette il relay: una data nel futuro dichiarata dal telefono non conta (red team RTC-06)
    expect(t.r1.putCheckpoint(s, { ...cp, ttl: 90 * DAY, at: t.net.clock.now + DAY }).ok).toBe(true);
    expect(t.r1.checkpoints(s, t.g).find((c) => c.device === t.c1.deviceId)!.at).toBe(t.net.clock.now);
    const env = { groupId: t.g, sender: t.c1.deviceId, ttl: 30 * DAY, wraps: [t.b1.deviceId], event: t.c1.addDeviceEvent, nonce: 'k' };
    expect(t.r1.postMailbox(s, t.b1.deviceId, { ...env, sender: t.a1.deviceId }).ok).toBe(false);
    expect(t.r1.postMailbox(s, t.b1.deviceId, { ...env, ttl: -1 }).ok).toBe(false);
    expect(t.r1.postMailbox(s, t.b1.deviceId, { ...env, wraps: Array(65).fill(t.b1.deviceId) }).ok).toBe(false);
    expect(t.r1.postMailbox(s, t.b1.deviceId, env).ok).toBe(true);
    // la data di un elenco dei gruppi la mette il relay: non si può scriverne uno "eterno"
    t.net.clock.advance(37 * 30 * DAY);
    const n = t.boot.challenge();
    expect(t.boot.manifests(t.carla.userId, { rootPub: t.carla.rootPub, nonce: n, sig: t.carla.rootSignRaw(H('challenge', 'boot', n)) })).toEqual([]);
  });
});

describe('telefono in rete', () => {
  test('lo stesso riepilogo ha lo stesso numero su tutti i relay', () => {
    const t = rete();
    const r2 = t.net.addRelay('relay-2');
    t.a1.setRelays(t.g, ['relay-1', 'relay-2']);
    t.pa1.publishList(t.g);
    giro(t.all, t.g, 2);
    const c1 = t.r1.checkpoints(sess(t, t.a1), t.g).find((c) => c.device === t.b1.deviceId)!;
    const c2 = r2.checkpoints(sess(t, t.a1, r2), t.g).find((c) => c.device === t.b1.deviceId)!;
    expect(c1.counter).toBe(c2.counter);
  });

  test('un blocco nascosto dal relay viene rimandato in casella finché non arriva', () => {
    const t = rete();
    const blocco = t.anna.block(t.a2, { [t.g]: t.a1.state(t.g).path.at(-1)! }, t.a1);
    t.r1.hiddenIdentity.add(blocco.id);
    t.r1.dropMailbox = () => true; // per un po' il relay butta anche le caselle
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro([t.pa1, t.pb1], t.g, 1); }
    expect(t.b1.store.has(blocco.id)).toBe(false);
    t.r1.dropMailbox = null;
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro([t.pa1, t.pb1], t.g, 1); }
    expect(t.b1.store.has(blocco.id)).toBe(true);
    expect(t.pb1.recipients(t.g)).not.toContain(t.a2.deviceId);
  });

  test('un riepilogo vuoto non è una "fonte": non fa dire "allineato a 2 fonti"', () => {
    const t = rete();
    const { phone: c2 } = { phone: new Phone(t.carla.addDevice(), t.net) };
    ownChain(t.w, c2.d); c2.hints.set(t.g, ['relay-1']);
    c2.sync(t.g); // il telefono nuovo di Carla pubblica un riepilogo vuoto
    t.net.clock.advance(91 * DAY); // tutti gli altri riepiloghi scadono
    c2.sync(t.g);
    t.net.clock.advance(MIN);
    giro([t.pb1], t.g, 1);
    const dario = new Phone(t.bruno.addDevice(), t.net); ownChain(t.w, dario.d); dario.hints.set(t.g, ['relay-1']);
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro([dario, t.pb1, dario], t.g, 1); }
    // il nuovo telefono di Bruno vede il riepilogo (vuoto) di quello di Carla: è un altro utente, ma non ha niente da confrontare
    expect(dario.historyStatus(t.g)).toBe('non verificabile, nessuna fonte');
  });
});

describe('avviso di rimozione', () => {
  test('arriva fino al punto in cui la persona esce, non oltre, e una volta sola', () => {
    const t = rete();
    giro(t.all, t.g, 1);
    t.a1.removeMember(t.g, 'mC'); // Anna firma la rimozione ma non pubblica ancora la lista
    t.pa1.push(t.g);
    giro([t.pa1, t.pb1], t.g, 2);
    const segreto = t.b1.msg(t.g, 'segreto scritto dopo la rimozione');
    const dora = t.w.user('dora'); const d1 = dora.addDevice(); ownChain(t.w, d1);
    giro([t.pa1, t.pb1], t.g, 2);
    entra(t.g, t.pa1, new Phone(d1, t.net), 'mD', t.w); // la lista viene pubblicata solo adesso... senza conferma non toglie Carla
    expect(t.r1.list(t.g)!.users).toContain(t.carla.userId);
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    const n1 = t.r1.mailboxSize(t.c1.deviceId);
    expect(n1).toBeGreaterThan(0);
    t.pa1.publishList(t.g, { confirmRemovals: true }); t.pa1.publishList(t.g, { confirmRemovals: true });
    expect(t.r1.mailboxSize(t.c1.deviceId)).toBe(n1); // riprovare non la riempie di doppioni
    t.pc1.sync(t.g);
    expect(t.pc1.groupKind(t.g)).toBe('gruppo passato');
    expect(t.c1.store.has(segreto.id)).toBe(false);
    expect(t.pc1.st(t.g).seats.has('mD')).toBe(false); // di Dora, arrivata dopo, non sa nulla
    expect([...t.c1.store.values()].some((e) => e.h.groupId === dora.userId)).toBe(false);
  });
});

describe('firma e spegnimenti (I9)', () => {
  test('un evento che si limita a dichiarare il mio nome, con firma falsa, non ferma il telefono al riavvio', () => {
    const t = rete();
    const app = new SigningApp(t.pb1); app.enter(t.g);
    app.sign(t.g, () => t.b1.msg(t.g, 'zero'));
    const base = t.b1.msg(t.g, 'x', { detached: true });
    const h = { ...base.h, seq: 50 };
    const falso = { id: eventIdOf(h), h, sig: 'firma-falsa' };
    const s = sess(t, t.c1);
    expect(t.r1.postMailbox(s, t.b1.deviceId, { groupId: t.g, sender: t.c1.deviceId, ttl: 30 * DAY, wraps: [t.b1.deviceId], event: falso, nonce: 'z' }).ok).toBe(true);
    t.pb1.sync(t.g);
    expect(app.restart()[t.g]).toBe('pubblica');
    expect(app.canSign(t.g)).toBe(true);
  });

  test('una firma che richiede eventi Join in più (oltre 16 teste) e si interrompe a metà: al riavvio si completa', () => {
    const t = rete();
    const app = new SigningApp(t.pb1); app.enter(t.g);
    app.sign(t.g, () => t.b1.msg(t.g, 'zero'));
    const auth = t.b1.state(t.g).path.at(-1)!;
    for (let i = 0; i < 20; i++) t.carla.rootSign(t.b1, t.g, 'members', 'Accept', { n: i }, [auth], { domain: 'service', auth, deps: [] }); // 20 teste in più
    expect(t.b1.state(t.g).heads.length).toBeGreaterThan(16);
    expect(() => app.sign(t.g, () => t.b1.msg(t.g, 'uno'), 'tra 1 e 2')).toThrow(Crash);
    expect(app.dbSeq(t.g)! - app.counters.get(t.g)!).toBeGreaterThan(1); // Join + messaggio
    expect(app.restart()[t.g]).toBe('completa il passo 2');
    app.sign(t.g, () => t.b1.msg(t.g, 'due'));
    // ma un database avanti di più eventi SENZA una transazione che lo spieghi resta un'anomalia
    // firme fatte scavalcando il processo che firma (un client guasto): qui si stacca il cancello apposta
    t.b1.gate = null; t.b1.msg(t.g, 'fuori procedura 1'); t.b1.msg(t.g, 'fuori procedura 2');
    expect(app.restart()[t.g]).toBe('non firmare');
  });

  test('anche le firme "di servizio" passano dal cancello: l\'ammissione di un membro tiene il contatore in pari e non parte se il telefono non deve firmare', () => {
    const t = rete({ soloAnna: true });
    const app = new SigningApp(t.pa1); app.enter(t.g);
    entra(t.g, t.pa1, t.pb1, 'mB', t.w);
    entra(t.g, t.pa1, t.pc1, 'mC', t.w);
    expect(app.counters.get(t.g)).toBe(app.dbSeq(t.g));
    expect(app.restart()[t.g]).toBe('pubblica');
    t.pa1.noSign.add(t.g);
    const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
    expect(() => entra(t.g, t.pa1, new Phone(d1, t.net), 'mD', t.w)).toThrow('questo telefono non firma in questo gruppo');
    expect(() => t.pa1.invite(t.g)).toThrow('questo telefono non firma in questo gruppo');
  });
});

describe('regole: frontiera di blocco', () => {
  test('un estraneo che blocca un proprio telefono citando il nostro gruppo non crea lacune a nessuno', () => {
    const t = rete();
    const zed = t.w.user('zed'); const z1 = zed.addDevice();
    const prima = t.b1.state(t.g).canonical();
    t.b1.add(z1.addDeviceEvent, zed.block(z1, { [t.g]: 'evento-inesistente' }));
    expect(t.b1.state(t.g).knownGaps).toEqual([]);
    expect(t.b1.state(t.g).canonical()).toBe(prima);
  });
});

describe('proprietario perso: riporti truccati (§13.2)', () => {
  function vecchioENuovo() {
    const t = rete();
    t.a1.expense(t.g, 'mA', 90, { mA: 30, mB: 30, mC: 30 });
    giro(t.all, t.g, 2);
    const anna2 = t.w.user('anna-nuova'); const n1 = anna2.addDevice(); ownChain(t.w, n1);
    const pn = new Phone(n1, t.net);
    const g2 = t.b1.createGroup('n1');
    t.pb1.publishList(g2); t.pb1.sync(g2);
    entra(g2, t.pb1, t.pc1, 'n2', t.w);
    entra(g2, t.pb1, pn, 'n3', t.w);
    const nuovi = [t.pb1, t.pc1, pn];
    giro(nuovi, g2, 3);
    const mappaDiCarla = () => matchSeats(t.c1.state(t.g), t.c1.state(g2), { mA: 'n3' }).map;
    const controlla = () => checkCarry(t.g, t.c1.state(t.g), t.c1.state(g2), t.c1.store.values(), mappaDiCarla());
    return { ...t, g2, nuovi, controlla };
  }
  const riporto = (t: ReturnType<typeof vecchioENuovo>, payer: string, member: string, d: ReturnType<typeof debtsOf>[number]) =>
    t.b1.sign(t.g2, 'members', 'ExpenseCreated', { payer, total: String(d.amount), currency: d.currency, shares: [{ member, amount: String(d.amount) }],
      seen: t.b1.state(t.g2).holdersAt(t.b1.state(t.g2).path.at(-1)!, [payer, member]), carry: { groupId: t.g, creditor: d.creditor, debtor: d.debtor } }, [], { domain: 'expenses' });

  test('etichette giuste, posti nuovi scambiati: Bruno trasforma il suo debito in un credito, e Carla se ne accorge', () => {
    const t = vecchioENuovo();
    const map: Record<string, string> = { mA: 'n3', mB: 'n1', mC: 'n2' };
    for (const d of debtsOf(t.b1.state(t.g).balances)) {
      const trucco = d.debtor === 'mB';
      riporto(t, trucco ? map[d.debtor] : map[d.creditor], trucco ? map[d.creditor] : map[d.debtor], d);
    }
    giro(t.nuovi, t.g2, 3);
    expect(BigInt(t.c1.state(t.g2).balances.EUR.n1)).toBeGreaterThan(0n); // nel gruppo nuovo Bruno risulta in credito
    const diff = t.controlla();
    expect(diff.some((x) => x.includes('posti nuovi che non corrispondono'))).toBe(true);
    expect(diff.some((x) => x.startsWith('mB EUR'))).toBe(true);
  });

  test('riporto "su sé stesso" (non sposta nulla) e riporto modificato dopo sui posti: scoperti', () => {
    const t = vecchioENuovo();
    const oldSt = t.b1.state(t.g);
    const debiti = debtsOf(oldSt.balances);
    const mio = debiti.find((d) => d.debtor === 'mB')!;
    riporto(t, 'n1', 'n1', mio);
    for (const d of debiti.filter((x) => x !== mio)) riporto(t, { mA: 'n3', mB: 'n1', mC: 'n2' }[d.creditor]!, { mA: 'n3', mB: 'n1', mC: 'n2' }[d.debtor]!, d);
    giro(t.nuovi, t.g2, 3);
    expect(t.controlla().length).toBeGreaterThan(0);

    const u = vecchioENuovo();
    const giusti = carryOver(u.b1, u.g2, u.g, u.b1.state(u.g), { mA: 'n3', mB: 'n1', mC: 'n2' });
    giro(u.nuovi, u.g2, 3);
    expect(u.controlla()).toEqual([]);
    const suo = giusti.find((r) => r.h.payload.carry.debtor === 'mB')!;
    const p = suo.h.payload;
    u.b1.sign(u.g2, 'members', 'ExpenseEdited', { ...p, shares: [{ member: 'n2', amount: p.total }], seen: u.b1.state(u.g2).holdersAt(u.b1.state(u.g2).path.at(-1)!, [p.payer, 'n2']) }, [suo.id], { domain: 'expenses' });
    giro(u.nuovi, u.g2, 3);
    expect(u.controlla().length).toBeGreaterThan(0); // stessa etichetta, stesso importo, ma ora "deve" Carla
  });
});
