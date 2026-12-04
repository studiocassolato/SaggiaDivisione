// Rilievi delle due review esterne sulla 0.7 dopo la PR 10 (P-xx e RTC-xx), uno per test.
// Ogni test fissa il comportamento CORRETTO; le prove di partenza sono quelle dei revisori.
import { describe, expect, test } from 'vitest';
import { eventIdOf } from '../src/core/crypto.js';
import type { Ev } from '../src/core/types.js';
import { financeCheck, zeroSum } from '../src/sim/invariants.js';
import { bal, suspended, trio, view } from './helpers.js';
import { entra, giro, ownChain, rete } from './rete.js';
import { Phone } from '../src/sim/client.js';

const forge = (h: any): Ev => ({ id: eventIdOf(h), h, sig: 'nessuna-firma' });
const reg = (d: any, g: string, id: string) => d.state(g).registrations.find((r: any) => r.id === id)!;
const payOf = (d: any, g: string, id: string) => d.state(g).payments.find((p: any) => p.registrations.includes(id))!;
const NOHASH = 'f'.repeat(32);

describe('RTC-03: una lacuna del registro la decide chi firma, non il campo', () => {
  test('un membro firma un evento "del registro" con una dipendenza inesistente: non può essere un anello, nessuna lacuna', () => {
    const { w, g, a1, b1 } = trio();
    b1.sign(g, 'registry', 'AddMember', { memberId: 'boh' }, [], { deps: ['0'.repeat(32)] }); w.syncAll();
    expect(a1.state(g).registryGaps).toEqual([]);
    expect(a1.state(g).registryGapAuthors).toEqual([]);
  });
  test('un membro cita in auth un evento inesistente: Anna non firma altre decisioni, ma può rimuoverlo; dopo la rimozione la lacuna sparisce', () => {
    const { w, g, a1, b1, bruno } = trio();
    b1.msg(g, 'veleno', { auth: NOHASH, deps: [] }); w.syncAll();
    expect(a1.state(g).registryGaps).toEqual([]);
    expect(a1.state(g).registryGapAuthors).toEqual([bruno.userId]);
    a1.removeMember(g, 'mB'); w.syncAll();
    const st = a1.state(g);
    expect(st.currentMembers.includes(bruno.userId)).toBe(false);
    expect(st.registryGapAuthors).toEqual([]);
    expect(st.registryGaps).toEqual([]);
  });
  test('ex membro, telefono rubato e bloccato, estraneo: nessuna lacuna', () => {
    { const { w, g, a1, b1 } = trio();
      a1.removeMember(g, 'mB'); w.syncAll();
      b1.msg(g, 'x', { auth: NOHASH, deps: [] }); w.syncAll();
      expect([a1.state(g).registryGaps, a1.state(g).registryGapAuthors]).toEqual([[], []]); }
    { const { w, g, a1, b1, bruno } = trio();
      bruno.block(b1, { [g]: a1.state(g).path[0] }); w.syncAll();
      b1.msg(g, 'x', { auth: NOHASH, deps: [] }); w.syncAll();
      expect([a1.state(g).registryGaps, a1.state(g).registryGapAuthors]).toEqual([[], []]); }
    { const { w, g, a1 } = trio();
      const out = w.user('estraneo').addDevice(); w.syncAll();
      out.msg(g, 'x', { auth: NOHASH, deps: [] }); w.syncAll();
      expect([a1.state(g).registryGaps, a1.state(g).registryGapAuthors]).toEqual([[], []]); }
  });
  test('in rete: col veleno in auth, dopo una perdita dati il proprietario rimette comunque la lista', () => {
    const t = rete();
    t.b1.msg(t.g, 'veleno', { deps: [], auth: 'hash-che-non-esiste' });
    giro(t.all, t.g);
    t.r1.wipe();
    giro([t.pa1, t.pa2, t.pc1], t.g);
    expect(t.r1.list(t.g)).toBeDefined();
  });
});

describe('RTC-04: un\'uscita non ritira gli atti passati', () => {
  test('Bruno, rimosso, firma un Leave agganciato al vecchio soggiorno: non chiude nulla, il pagamento confermato resta', () => {
    const { w, g, a1, b1, b2, c1, addB, bruno } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const C = b1.confirm(g, R.id); w.syncAll();
    b1.expense(g, 'mB', 300, { mA: 300 }); w.syncAll();
    c1.msg(g, 'ho visto tutto'); w.syncAll();
    a1.removeMember(g, 'mB'); w.syncAll();
    const prima = bal(a1, g);
    const L = b2.leave(g, { auth: addB.id, deps: [] }); w.syncAll();
    const st = a1.state(g);
    expect(view(a1, g, L.id).leaveEffective).toBe(false);
    expect(st.intervals.find((i) => i.user === bruno.userId)!.closures).not.toContain(L.id);
    expect(view(a1, g, C.id).rawReasons).toEqual([]);
    expect(payOf(a1, g, R.id).counts).toBe(true);
    expect(bal(a1, g)).toEqual(prima);
    expect([...zeroSum(st), ...financeCheck(st, a1.store.values())]).toEqual([]);
  });
  test('l\'annullamento di un doppione non torna indietro con un Leave tardivo', () => {
    const { w, g, a1, b1, b2, c1, addB } = trio();
    const Rb = b1.pay(g, 'mB', 'mC', 100); w.syncAll();
    c1.confirm(g, Rb.id);
    c1.pay(g, 'mB', 'mC', 100); w.syncAll();
    b1.void(g, Rb.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '100', mC: '-100' });
    a1.removeMember(g, 'mB'); w.syncAll();
    b2.leave(g, { auth: addB.id, deps: [Rb.id] }); w.syncAll();
    expect(reg(a1, g, Rb.id).voided).toBe(true);
    expect(bal(a1, g)).toEqual({ mB: '100', mC: '-100' });
  });
  test('identità vecchia dopo un Rebind: il Leave firmato con le vecchie parole non sposta soldi', () => {
    const { w, g, a1, b1, c1, addB, bruno } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    b1.confirm(g, R.id); w.syncAll();
    c1.msg(g, 'visto'); w.syncAll();
    const bruno2 = w.user('bruno-nuovo'); bruno2.addDevice();
    a1.rebind(g, 'mB', bruno2); w.syncAll();
    const ladro = bruno.addDevice({ slot: 3, name: 'ladro' });
    w.sync(a1, ladro);
    const L = ladro.leave(g, { auth: addB.id, deps: [] }); w.syncAll();
    expect(view(a1, g, L.id).leaveEffective).toBe(false);
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
  });
  test('caso onesto: Bruno conferma dal telefono 1 ed esce subito dal telefono 2 non ancora allineato: la conferma vale', () => {
    const { w, g, a1, b1, b2, c1 } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const C = b1.confirm(g, R.id);
    const L = b2.leave(g);
    w.syncAll();
    expect(view(a1, g, L.id).leaveEffective).toBe(true);
    expect(suspended(a1, g, C.id)).not.toBe('c');
    expect(payOf(a1, g, R.id).counts).toBe(true);
  });
});

describe('RTC-05: un pagamento a un posto vuoto spetta al primo titolare dopo il pagamento', () => {
  test('il secondo titolare non annulla un pagamento fatto prima del primo', () => {
    const { w, g, a1, c1 } = trio();
    a1.addMember(g, 'mZ'); w.syncAll();
    const R = c1.pay(g, 'mC', 'mZ', 500); w.syncAll();
    const zed = w.user('zed'), z1 = zed.addDevice();
    a1.addMember(g, 'mZ', zed); w.syncAll();
    z1.msg(g, 'ciao'); w.syncAll();
    a1.removeMember(g, 'mZ'); w.syncAll();
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.addMember(g, 'mZ', dario); w.syncAll();
    d1.void(g, R.id); w.syncAll();
    expect(reg(a1, g, R.id).voided).toBe(false);
    expect(bal(a1, g)).toEqual({ mC: '500', mZ: '-500' });
  });
  test('il primo titolare dopo il pagamento invece può annullarlo', () => {
    const { w, g, a1, c1 } = trio();
    a1.addMember(g, 'mZ'); w.syncAll();
    const R = c1.pay(g, 'mC', 'mZ', 500); w.syncAll();
    const zed = w.user('zed'), z1 = zed.addDevice();
    a1.addMember(g, 'mZ', zed); w.syncAll();
    z1.void(g, R.id); w.syncAll();
    expect(reg(a1, g, R.id).voided).toBe(true);
  });
  test('Carla registra mentre il posto è vuoto, Zed conferma, poi Dario subentra: Dario non annulla', () => {
    const { w, g, a1, c1 } = trio();
    a1.addMember(g, 'mZ'); w.syncAll();
    const zed = w.user('zed'), z1 = zed.addDevice();
    const R = c1.pay(g, 'mC', 'mZ', 500);
    a1.addMember(g, 'mZ', zed);
    w.syncAll();
    z1.confirm(g, R.id); w.syncAll();
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.rebind(g, 'mZ', dario); w.syncAll();
    d1.void(g, R.id); w.syncAll();
    expect(reg(a1, g, R.id).voided).toBe(false);
    expect(bal(a1, g)).toEqual({ mC: '500', mZ: '-500' });
  });
  test('il secondo titolare non fonde due pagamenti veri fatti al posto vuoto', () => {
    const { w, g, a1, c1 } = trio();
    a1.addMember(g, 'mZ'); w.syncAll();
    const R1 = c1.pay(g, 'mC', 'mZ', 100), R2 = c1.pay(g, 'mC', 'mZ', 100); w.syncAll();
    const zed = w.user('zed'); zed.addDevice();
    a1.addMember(g, 'mZ', zed); w.syncAll();
    const dario = w.user('dario'); a1.rebind(g, 'mZ', dario); const d1 = dario.addDevice(); w.syncAll();
    d1.confirm(g, R1.id, R2.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mC: '200', mZ: '-200' });
  });
});

describe('RTC-09: anello di tipo sconosciuto del ladro = anello senza azione, trasparente', () => {
  test('una decisione agganciata sopra resta valida, come con un tipo noto', () => {
    for (const sconosciuto of [true, false]) {
      const { w, g, anna, a1, a2 } = trio();
      const dario = w.user('dario'); dario.addDevice();
      const buono = a2.msg(g, 'ultimo buono'); w.syncAll();
      const fut = sconosciuto ? a2.sign(g, 'registry', 'TipoFuturo', {}, []) : a2.sign(g, 'registry', 'RemoveMember', { memberId: 'mInesistente', expect: null }, []);
      w.syncAll();
      const add = a1.addMember(g, 'mD', dario, { auth: fut.id, deps: [fut.id] }); w.syncAll();
      anna.block(a2, { [g]: buono.id }, a1); w.syncAll();
      const st = a1.state(g);
      expect(st.events.get(fut.id)?.registry).toBe('transparent');
      expect(st.events.get(add.id)?.registry).toBe('link');
      expect(st.currentMembers.includes(dario.userId)).toBe(true);
      expect(st.toUpdate).toEqual([]);
    }
  });
});

describe('RTC-10: chi cita un evento di versione non ammessa si scarta, non resta in attesa', () => {
  test('citazione in auth e in deps', () => {
    const { w, g, a1, b1 } = trio();
    const v2 = b1.sign(g, 'registry', 'SetAllowedTypes', { add: [] }, [], { v: 2 });
    const inAuth = b1.msg(g, 'cito il v2 in auth', { auth: v2.id, deps: [v2.id] });
    const inDeps = b1.msg(g, 'cito il v2 in deps', { deps: [v2.id] });
    w.syncAll();
    const st = a1.state(g);
    expect(st.events.get(v2.id)!.status).toBe('discarded');
    expect(st.events.get(inAuth.id)!.status).toBe('discarded');
    expect(st.events.get(inDeps.id)!.status).toBe('discarded');
    expect([st.knownGaps, st.registryGaps, st.registryGapAuthors]).toEqual([[], [], []]);
  });
  test('un oggetto v:2 senza firma, citato da un membro: scartati tutti e due', () => {
    const { w, g, a1, b1 } = trio();
    const junk = forge({ v: 2, groupId: g, signer: { kind: 'device', deviceId: 'nessuno' }, seq: 0, prev: null, deps: [], auth: 'x', refs: [], family: 'members', type: 'Boh', schemaVersion: 1, payload: {} });
    b1.add(junk);
    const m = b1.msg(g, 'cito lo scartato', { deps: [junk.id] }); w.syncAll();
    const st = a1.state(g);
    expect(st.events.get(m.id)!.status).toBe('discarded');
    expect(st.knownGaps).toEqual([]);
  });
});

describe('RTC-31 / P-08: il dominio lo decide il tipo', () => {
  test('una spesa o un pagamento con il dominio sbagliato non sono validi (e non fanno da testimone)', () => {
    const { w, g, a1, b1 } = trio();
    const seen = a1.state(g).holdersAt(a1.state(g).path.at(-1)!, ['mA', 'mB']);
    const e1 = b1.sign(g, 'members', 'ExpenseCreated', { payer: 'mB', total: '300', currency: 'EUR', shares: [{ member: 'mA', amount: '300' }], seen }, [], { domain: 'chat' });
    const e2 = b1.sign(g, 'members', 'PaymentRecorded', { from: 'mA', to: 'mB', amount: '300', currency: 'EUR', seen }, [], {});
    w.syncAll();
    for (const e of [e1, e2]) expect(view(a1, g, e.id)).toMatchObject({ baseValid: false, invalidWhy: 'dominio diverso da quello del tipo (E9)' });
  });
});

describe('B7-01 e C2: Annul prevale su AcceptControl', () => {
  test('tipo sconosciuto del ladro: AcceptControl e poi Annul della radice, il gruppo non resta in pausa', () => {
    const { w, g, anna, a1, a2, b1 } = trio();
    const buono = a2.msg(g, 'ok'); w.syncAll();
    const boh = a2.sign(g, 'registry', 'TipoFuturo', {}, []); w.syncAll();
    anna.block(a2, { [g]: buono.id }); w.syncAll();
    anna.acceptControl(a1, g, boh.id); w.syncAll();
    expect(b1.state(g).toUpdate).toEqual(['group']);
    anna.annul(a1, g, boh.id); w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
  });
});

describe('RTC-06: orologio del telefono avanti o indietro', () => {
  for (const skew of [1, 3 * 60_000, -3 * 60_000]) test(`orologio spostato di ${skew} ms: buste, riepiloghi e inviti passano`, () => {
    const t = rete();
    t.pb1.skew = skew;
    const m = t.b1.msg(t.g, 'con l\'orologio sbagliato');
    giro(t.all, t.g, 2);
    expect(t.c1.store.has(m.id)).toBe(true); // busta accettata e consegnata
    expect(t.pb1.alerts.join()).not.toMatch(/fuori dai limiti/);
    const sess = (d: any) => t.r1.session(d.deviceId, (x: string) => d.signRaw(x));
    const cp = t.r1.checkpoints(sess(t.a1), t.g).find((c) => c.device === t.b1.deviceId);
    expect(cp).toBeDefined(); // riepilogo accettato: la data la mette il relay
    expect(cp!.at).toBeLessThanOrEqual(t.net.clock.now);
    const inv = t.pb1.invite(t.g); // 7 giorni, il massimo, scritti con l'orologio di Bruno
    const zed = t.w.user('zed'); const z1 = zed.addDevice(); ownChain(t.w, z1);
    expect(new Phone(z1, t.net).requestEntry(inv)).toMatchObject({ ok: true });
  });
});

describe('P-03: l\'avviso di rimozione porta anche le identità che servono', () => {
  test('Anna aggiunge un telefono nuovo mentre Carla è spenta e la rimuove da lì: Carla capisce di essere uscita', () => {
    const t = rete();
    giro(t.all, t.g, 1);
    const a3 = t.anna.addDevice({ slot: 3 }); ownChain(t.w, a3); t.r1.depositIdentity(a3.addDeviceEvent);
    const pa3 = new Phone(a3, t.net); pa3.hints.set(t.g, ['relay-1']);
    a3.add(...t.a1.store.values());
    giro([t.pa1, t.pb1, pa3], t.g, 2);
    a3.removeMember(t.g, 'mC');
    giro([pa3], t.g, 1);
    expect(pa3.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    t.pc1.sync(t.g);
    expect(t.pc1.groupKind(t.g)).toBe('gruppo passato');
    expect(t.pc1.canSign(t.g)).toBe(false);
  });
  test('un membro nuovo, entrato mentre Carla era spenta, ha scritto prima della rimozione: Carla capisce lo stesso', () => {
    const t = rete();
    giro(t.all, t.g, 1);
    const dora = t.w.user('dora'); const d1 = dora.addDevice(); ownChain(t.w, d1);
    const pd = new Phone(d1, t.net);
    entra(t.g, t.pa1, pd, 'mD', t.w);
    d1.msg(t.g, 'ciao a tutti');
    giro([t.pa1, t.pb1, pd], t.g, 2);
    t.a1.removeMember(t.g, 'mC');
    giro([t.pa1], t.g, 1);
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    t.pc1.sync(t.g);
    expect(t.pc1.groupKind(t.g)).toBe('gruppo passato');
  });
});

describe('P-05: dopo una perdita dati il relay ricorda ancora gli ex membri', () => {
  test('Bruno, rimosso, dopo il wipe del relay può ancora depositare il blocco del telefono rubato', () => {
    const t = rete();
    t.a1.removeMember(t.g, 'mB');
    giro([t.pa1], t.g, 1);
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    t.r1.wipe();
    giro([t.pa1, t.pa2, t.pc1], t.g, 2);
    expect(t.r1.list(t.g)).toBeDefined();
    expect(t.r1.depositIdentity(t.bruno.block(t.b2, {})).ok).toBe(true);
  });
});
