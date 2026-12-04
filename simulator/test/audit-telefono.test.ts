// Audit del telefono (audit/2026-12-05-telefono-keystore-riporto.md, TEL-01..TEL-07).
// Ogni test riproduce lo scenario dell'audit e controlla il comportamento corretto: prima delle correzioni fallivano tutti.
import { describe, expect, test } from 'vitest';
import { keypair, makeEvent } from '../src/core/crypto.js';
import { H } from '../src/core/hash.js';
import type { Ev } from '../src/core/types.js';
import { Phone, recoverWithWords } from '../src/sim/client.js';
import { SigningApp } from '../src/sim/keystore.js';
import { DAY, type VirtualRelay } from '../src/sim/relay.js';
import { carryOver, checkCarry, matchSeats } from '../src/sim/riporto.js';
import type { Device, User } from '../src/sim/world.js';
import { entra, giro, ownChain, rete } from './rete.js';

const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));
const nuovo = (t: ReturnType<typeof rete>, nome: string) => { const u = t.w.user(nome); const d = u.addDevice(); ownChain(t.w, d); return { u, d, p: new Phone(d, t.net) }; };
/** un "evento d'identità" con la forma giusta ma firmato con una chiave qualsiasi: non vale nulla */
const spazzatura = (u: User, nonce: string): Ev => makeEvent({
  v: 1, groupId: u.userId, signer: { kind: 'root', userId: u.userId, rootPub: u.rootPub }, deps: [], auth: null, refs: [],
  family: 'identity', type: 'AddDevice', schemaVersion: 1, payload: { slot: 3, role: 'simple', signPub: 'x', pop: 'y', nonce },
}, keypair('falso').secret);

function vecchio() {
  const t = rete();
  t.a1.expense(t.g, 'mA', 90, { mA: 30, mB: 30, mC: 30 });
  t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 });
  t.c1.expense(t.g, 'mC', 500, { mA: 500 }, 'JPY');
  giro(t.all, t.g, 2);
  const n = nuovo(t, 'anna-nuova');
  return { ...t, pn: n.p };
}
const nuovoGruppo = (t: ReturnType<typeof rete>) => { const g3 = t.a1.createGroup('mA'); expect(t.pa1.publishList(g3).ok).toBe(true); t.pa1.sync(g3); return g3; };

describe('TEL-01 — catena d\'identità sporca', () => {
  test('un co-membro mette un falso evento d\'identità nella casella: il telefono non lo tiene, non lo diffonde, e Bruno entra nei gruppi nuovi', () => {
    const t = rete();
    const j = spazzatura(t.bruno, 'j1');
    expect(t.r1.postMailbox(sess(t.c1, t.r1), t.b1.deviceId, { groupId: t.g, sender: t.c1.deviceId, ttl: 7 * DAY, wraps: [t.b1.deviceId], event: j, nonce: 'z' }).ok).toBe(true);
    t.pb1.sync(t.g);
    expect(t.b1.store.has(j.id)).toBe(false);
    giro(t.all, t.g, 3);
    for (const d of [t.a1, t.a2, t.b2, t.c1]) expect(d.store.has(j.id), d.name).toBe(false);
    const g3 = nuovoGruppo(t);
    expect(t.pb1.requestEntry(t.pa1.invite(g3)).ok).toBe(true);
    const { phone } = recoverWithWords(t.bruno, t.net);
    giro([...t.all, phone], t.g, 3);
    expect(phone.d.store.has(j.id)).toBe(false);
  });
  test('anche se un telefono avesse già in memoria l\'evento falso, la richiesta d\'ingresso non lo manda e il relay non rifiuta tutto per un elemento', () => {
    const t = rete();
    const j = spazzatura(t.bruno, 'j2');
    t.b1.add(j); // arrivato da una versione vecchia del telefono
    const g3 = nuovoGruppo(t);
    expect(t.pb1.requestEntry(t.pa1.invite(g3)).ok).toBe(true);
    // e il relay, da solo: una catena con un elemento rifiutato in mezzo vale per la parte buona
    const dario = nuovo(t, 'dario');
    const chain = [...dario.d.store.values()].filter((e) => e.h.family === 'identity' && e.h.groupId === dario.u.userId);
    const nonce = t.r1.challenge();
    const inv = t.pa1.invite(g3);
    expect(t.r1.requestEntry(inv, dario.d.deviceId, [spazzatura(dario.u, 'k'), ...chain], { nonce, sig: dario.d.signRaw('altro') }).ok).toBe(false); // senza la prova del dispositivo: rifiutata comunque
    const n2 = t.r1.challenge();
    expect(t.r1.requestEntry(inv, dario.d.deviceId, [spazzatura(dario.u, 'k'), ...chain], { nonce: n2, sig: dario.d.signRaw(H('challenge', t.r1.id, n2)) }).ok).toBe(true);
  });
  test('senza attaccante: la radice di Bruno firma un evento d\'identità di un tipo futuro, e le sue richieste d\'ingresso passano lo stesso', () => {
    const t = rete();
    t.bruno.rootSign(t.b1, t.bruno.userId, 'identity' as any, 'TipoFuturo', {}, []);
    const g3 = nuovoGruppo(t);
    expect(t.pb1.requestEntry(t.pa1.invite(g3)).ok).toBe(true);
  });
});

describe('TEL-02 — riporto interrotto a metà e ripetuto', () => {
  test('se un posto non ha abbinamento non si firma nulla; rilanciato, ogni debito si scrive una volta sola', () => {
    const t = vecchio();
    const g2 = t.b1.createGroup('n1'); expect(t.pb1.publishList(g2).ok).toBe(true); t.pb1.sync(g2);
    entra(g2, t.pb1, t.pn, 'n3', t.w);
    giro([t.pb1, t.pn], g2, 3);
    const oldSt = t.b1.state(t.g);
    expect(() => carryOver(t.b1, g2, t.g, oldSt, matchSeats(oldSt, t.b1.state(g2), { mA: 'n3' }).map)).toThrow('posto senza abbinamento: mC');
    expect([...t.b1.store.values()].filter((e) => e.h.groupId === g2 && e.h.payload?.carry).length).toBe(0);
    entra(g2, t.pb1, t.pc1, 'n2', t.w);
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    const map = matchSeats(oldSt, t.b1.state(g2), { mA: 'n3' }).map;
    const prima = carryOver(t.b1, g2, t.g, oldSt, map).length;
    expect(prima).toBeGreaterThan(0);
    expect(carryOver(t.b1, g2, t.g, oldSt, map)).toEqual([]); // rilanciato per sbaglio: niente doppioni
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    expect(t.c1.state(g2).balances.EUR.n1).toBe('-10');
    expect(checkCarry(t.g, t.c1.state(t.g), t.c1.state(g2), t.c1.store.values(), matchSeats(t.c1.state(t.g), t.c1.state(g2), { mA: 'n3' }).map)).toEqual([]);
  });
  test('un riporto fermato a metà (spento dopo il primo debito) si completa rilanciandolo, senza doppioni', () => {
    const t = vecchio();
    const g2 = t.b1.createGroup('n1'); expect(t.pb1.publishList(g2).ok).toBe(true); t.pb1.sync(g2);
    entra(g2, t.pb1, t.pn, 'n3', t.w); entra(g2, t.pb1, t.pc1, 'n2', t.w);
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    const oldSt = t.b1.state(t.g);
    const map = matchSeats(oldSt, t.b1.state(g2), { mA: 'n3' }).map;
    // simulo lo spegnimento: firmo solo il primo debito
    const tutti = carryOver(t.b1, g2, t.g, oldSt, map);
    const [primo, ...resto] = tutti;
    for (const e of resto) t.b1.store.delete(e.id);
    t.b1.last.set(g2, primo);
    expect(carryOver(t.b1, g2, t.g, oldSt, map).length).toBe(resto.length);
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    expect(checkCarry(t.g, t.c1.state(t.g), t.c1.state(g2), t.c1.store.values(), matchSeats(t.c1.state(t.g), t.c1.state(g2), { mA: 'n3' }).map)).toEqual([]);
  });
});

describe('TEL-03 — firme di gruppo fuori dal processo che firma (I9)', () => {
  test('Join chiesti da una firma della radice con più di 16 teste: passano dal processo che firma, e al riavvio il telefono firma ancora', () => {
    const t = rete();
    const app = new SigningApp(t.pa1); app.enter(t.g);
    app.counters.set(t.g, app.dbSeq(t.g)!);
    expect(app.restart()[t.g]).toBe('pubblica');
    const auth = t.b1.state(t.g).path.at(-1)!;
    const b0 = t.b1.msg(t.g, 'base'); t.a1.add(b0);
    for (let i = 0; i < 17; i++) t.a1.add(t.b1.msg(t.g, 'f' + i, { prev: b0.id, seq: b0.h.seq! + 1, deps: [], auth }));
    expect(t.a1.state(t.g).heads.length).toBeGreaterThan(16);
    const prima = app.dbSeq(t.g)!;
    t.anna.rootSign(t.a1, t.g, 'members', 'MessageCreated', { nonce: 'r' }, [], { erasable: 'dalla radice', domain: 'chat' });
    expect(app.dbSeq(t.g)!).toBeGreaterThan(prima);
    expect(app.counters.get(t.g)).toBe(app.dbSeq(t.g));
    expect(app.restart()[t.g]).toBe('pubblica');
  });
  test('il riporto passa dal processo che firma: il telefono che ha creato il gruppo nuovo firma ancora dopo il riavvio', () => {
    const t = vecchio();
    const app = new SigningApp(t.pb1);
    const g2 = t.b1.createGroup('n1'); app.enter(g2);
    expect(t.pb1.publishList(g2).ok).toBe(true); t.pb1.sync(g2);
    entra(g2, t.pb1, t.pc1, 'n2', t.w); entra(g2, t.pb1, t.pn, 'n3', t.w);
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    expect(app.restart()[g2]).toBe('pubblica');
    carryOver(t.b1, g2, t.g, t.b1.state(t.g), matchSeats(t.b1.state(t.g), t.b1.state(g2), { mA: 'n3' }).map);
    expect(app.restart()[g2]).toBe('pubblica');
  });
});

describe('TEL-04 — seconda difesa con il relay che nega l\'accesso', () => {
  test('database e contatore tornati indietro insieme; il relay nega l\'accesso: il confronto resta da fare e alla firma dopo scatta', () => {
    const t = rete();
    const app = new SigningApp(t.pb1); app.enter(t.g);
    const firma = (x: string) => app.sign(t.g, () => t.b1.msg(t.g, x));
    firma('zero');
    const backup = app.snapshot(), cont = new Map(app.counters);
    firma('uno'); firma('due');
    giro(t.all, t.g, 2);
    app.restore(backup); app.counters = new Map(cont); t.pb1.posted.clear();
    expect(app.restart()[t.g]).toBe('pubblica');
    expect(t.pa1.publishList(t.g, { users: [t.anna.userId, t.carla.userId], confirmRemovals: true }).ok).toBe(true);
    // offline o accesso negato: I9 ammette di firmare prima di poter confrontare, ma il confronto NON si dà per fatto
    try { firma('tre'); } catch { /* può anche rifiutare */ }
    expect(app.toCompare.has(t.g)).toBe(true);
    expect(t.pa1.publishList(t.g).ok).toBe(true);
    expect(() => firma('quattro')).toThrow('questo telefono non firma in questo gruppo');
  });
});

describe('TEL-05 — admit con una rimozione non ancora confermata', () => {
  test('l\'AddMember parte e anche il nuovo membro entra nella lista del relay (chi esce ci resta finché non si conferma)', () => {
    const t = rete();
    t.a1.removeMember(t.g, 'mC');
    const dario = nuovo(t, 'dario');
    entra(t.g, t.pa1, dario.p, 'mD', t.w);
    expect(t.a1.state(t.g).currentMembers).toContain(dario.u.userId);
    expect(t.r1.list(t.g)!.users).toContain(dario.u.userId);
    expect(t.r1.list(t.g)!.users).toContain(t.carla.userId);
    giro([t.pa1, dario.p], t.g, 3);
    expect(dario.p.st(t.g).exists).toBe(true);
    // la conferma della rimozione poi toglie Carla
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    expect(t.r1.list(t.g)!.users).not.toContain(t.carla.userId);
  });
});

describe('TEL-06 — requestEntry con due relay', () => {
  test('il relay 1 accetta, il relay 2 ha perso i dati: il telefono dice "inviata" e indica l\'esito di ciascun relay', () => {
    const t = rete();
    const r2 = t.net.addRelay('relay-2');
    const g3 = t.a1.createGroup('mA', { relays: ['relay-1', 'relay-2'] });
    expect(t.pa1.publishList(g3).ok).toBe(true); t.pa1.sync(g3);
    r2.wipe();
    const dario = nuovo(t, 'dario');
    const res = dario.p.requestEntry(t.pa1.invite(g3));
    expect(res.ok).toBe(true);
    expect(res.perRelay!['relay-1']).toBe('ok');
    expect(res.perRelay!['relay-2']).not.toBe('ok');
    expect(t.pa1.pendingRequests(g3).map((q) => q.userId)).toContain(dario.u.userId);
  });
});

describe('TEL-07 — il processo che firma applica S8.5 / E9', () => {
  test('un telefono che non è membro non firma eventi del gruppo nemmeno attraverso il processo che firma', () => {
    const t = rete();
    const dario = nuovo(t, 'dario');
    const app = new SigningApp(dario.p); app.enter(t.g);
    expect(() => app.sign(t.g, () => dario.d.msg(t.g, 'non sono membro'))).toThrow('non è membro');
  });
  test('il creatore firma nel proprio gruppo appena creato', () => {
    const t = rete();
    const app = new SigningApp(t.pb1);
    const g2 = t.b1.createGroup('n1'); app.enter(g2);
    expect(() => app.sign(g2, () => t.b1.msg(g2, 'ciao'))).not.toThrow();
  });
});
