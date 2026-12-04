// Le review esterne della 0.7 (4 dicembre 2026): un test per ogni rilievo confermato.
// Gli identificativi sono quelli delle review: N-xx = review Grok, R-xx = red team Grok, V7-xx = review ordinaria,
// A-xx = review avversaria, TOB-xx = dossier Trail of Bits. Decisioni in reviews/2026-12-04-protocol-v0.7-review-decisioni.md.
import { describe, expect, test } from 'vitest';
import { makeEvent } from '../src/core/crypto.js';
import { evaluate, evalIdentity } from '../src/core/evaluate.js';
import { H } from '../src/core/hash.js';
import type { Ev, Header } from '../src/core/types.js';
import { financeCheck } from '../src/sim/invariants.js';
import { DAY, MIN, SEC, LIMITS, listHash, type AccessList, type Envelope, type VirtualRelay } from '../src/sim/relay.js';
import { Replica, World } from '../src/sim/world.js';
import { bal, trio } from './helpers.js';
import { giro, ownChain, rete } from './rete.js';
import { Phone } from '../src/sim/client.js';

const sec = (d: any) => d.secret as string;
const rootSec = (u: any) => u.root.secret as string;

describe('N-01: due copie con firme diverse arrivate prima della chiave di chi firma', () => {
  const setup = () => {
    const t = trio();
    const m = t.b1.msg(t.g, 'ciao a tutti');
    const r = new Replica();
    t.w.sync(t.a1, r, (e: Ev) => e.id !== t.b1.deviceId && e.id !== m.id); // ha il gruppo, ma non il telefono di Bruno né il messaggio
    return { ...t, m, r };
  };
  test('firma falsa, poi vera, poi la chiave: la replica tiene e inoltra la copia buona', () => {
    const { w, a1, b1, g, m, r } = setup();
    r.add({ id: m.id, h: m.h, sig: 'falsa' });
    r.add(m);
    r.add(b1.addDeviceEvent);
    expect(r.store.get(m.id)!.sig).toBe(m.sig);
    expect(r.undecided).toEqual([]);
    const r2 = new Replica();
    w.sync(a1, r2, (e) => e.id !== m.id);
    w.sync(r, r2);
    expect(r2.state(g).events.get(m.id)!.status).toBe('evaluated');
  });
  test('vera senza testo, poi falsa con il testo: il testo (verificato dall\'impronta) si tiene e si inoltra', () => {
    const { w, a1, b1, g, m, r } = setup();
    r.add({ id: m.id, h: m.h, sig: m.sig });
    r.add({ ...m, sig: 'falsa' });
    r.add(b1.addDeviceEvent);
    const r2 = new Replica();
    w.sync(a1, r2, (e) => e.id !== m.id);
    w.sync(r, r2);
    expect(r2.state(g).messages.find((x) => x.id === m.id)?.text).toBe('ciao a tutti');
  });
});

describe('N-03: atto di nascita o elenco dei tipi scritti male', () => {
  for (const [nome, extra] of [['tipi ammessi = un numero', { allowed: 123 }], ['tipi ammessi = un oggetto', { allowed: {} }], ['tipi ammessi = un testo', { allowed: 'abc' }], ['tipi ammessi con valori non di testo', { allowed: [null, 7, {}] }], ['relay = un numero', { relays: 5 }]] as const) {
    test('atto di nascita con ' + nome + ': il gruppo non esiste, nessun crash', () => {
      const w = new World();
      const a1 = w.user('anna').addDevice();
      const g = a1.createGroup('mA', extra as any);
      expect(() => a1.state(g)).not.toThrow();
      expect(a1.state(g).exists).toBe(false);
    });
  }
  test('posto del proprietario che non è un testo: il gruppo non esiste', () => {
    const w = new World();
    const a1 = w.user('anna').addDevice();
    const g = a1.createGroup(7 as any);
    expect(a1.state(g).exists).toBe(false);
  });
  test('elenco di tipi aggiunti con qualcosa che non è un testo: senza effetto, nessun crash', () => {
    const { g, a1 } = trio();
    const prima = a1.state(g).allowed;
    const l = a1.sign(g, 'registry', 'SetAllowedTypes', { add: ['Nuovo@1', 7, null, {}, ['Boh@1'], Object.create(null)] });
    expect(() => a1.state(g)).not.toThrow();
    expect(a1.state(g).allowed).toEqual(prima);
    expect(a1.state(g).events.get(l.id)).toMatchObject({ status: 'evaluated' });
  });
});

describe('N-04: conferme e annullamenti con riferimenti in più', () => {
  test('annullamento con due bersagli, conferma con tre: senza effetto; hash ripetuti: evento scartato', () => {
    const { w, g, a1, b1, c1 } = trio();
    const p1 = c1.pay(g, 'mC', 'mB', 100), p2 = c1.pay(g, 'mC', 'mB', 100), p3 = c1.pay(g, 'mC', 'mA', 50);
    w.syncAll();
    b1.sign(g, 'members', 'PaymentConfirmed', { sameAs: p2.id }, [p1.id, p3.id, p2.id], { domain: 'expenses' });
    b1.sign(g, 'members', 'PaymentVoided', {}, [p1.id, p2.id], { domain: 'expenses' });
    w.syncAll();
    const st = a1.state(g);
    const reg = (id: string) => st.registrations.find((r) => r.id === id)!;
    expect(reg(p1.id).voided).toBeFalsy();
    expect(st.payments.every((p) => !p.counts)).toBe(true); // nessuna conferma valida: nessun pagamento conta
    // la stessa conferma, scritta bene, conta
    b1.confirm(g, p1.id);
    w.syncAll();
    expect(a1.state(g).payments.some((p) => p.counts)).toBe(true);
    // un evento che cita due volte lo stesso hash è scritto male
    const ex = b1.expense(g, 'mB', 300, { mA: 300 });
    const ed = b1.editExpense(g, [ex.id, ex.id], 'mB', 200, { mA: 200 });
    w.syncAll();
    expect(a1.state(g).events.get(ed.id)?.status).toBe('discarded');
  });
});

describe('N-06: il controllo dei conti non si fida di una copia con l\'id sbagliato', () => {
  test('copia contraffatta prima di quella vera: nessun falso allarme', () => {
    const { w, g, a1, b1 } = trio();
    const e = b1.expense(g, 'mB', 300, { mA: 300 });
    w.syncAll();
    const fake: Ev = { id: e.id, h: { ...e.h, payload: { ...e.h.payload, total: '999', shares: [{ member: 'mA', amount: '999' }] } }, sig: e.sig };
    const evs = [fake, ...a1.store.values()];
    expect(financeCheck(evaluate(evs, g), evs)).toEqual([]);
  });
});

describe('TOB A-4.1.7: oggetti che non sono nemmeno eventi', () => {
  test('senza intestazione, senza firmatario, o citati come precedente: si ignorano, nessun crash', () => {
    const { g, a1, b1, w } = trio();
    const base = [...a1.store.values()];
    const junk: Ev = { id: 'x3', h: { groupId: 'altro', signer: null, family: 'members' } as any, sig: '' };
    const good = b1.sign(g, 'members', 'MessageCreated', { nonce: 'q' }, [], { domain: 'chat', prev: 'x3', seq: 1, detached: true });
    const casi: Ev[][] = [
      [...base, { id: 'x1', h: null as any, sig: '' }],
      [...base, { id: 'x2', h: { family: 'registry', type: 'CreateGroup', groupId: null, signer: null } as any, sig: '' }],
      [...base, junk, good],
      [...base, { id: 'x4', h: null as any, sig: '', erasable: 'ciao' }],
      [...base, null as any, 42 as any, 'testo' as any],
    ];
    for (const evs of casi) expect(() => evaluate(evs, g)).not.toThrow();
    const r = new Replica();
    expect(() => { r.add(...base, junk, good, null as any); r.state(g); }).not.toThrow();
    expect(r.store.has('x3')).toBe(false);
    const t = rete();
    expect(t.r1.depositIdentity({ id: 'x', h: null as any, sig: '' }).ok).toBe(false);
    expect(t.r1.depositIdentity(null as any).ok).toBe(false);
    void w;
  });
});

describe('TOB A-2.5E: catena lunghissima di modifiche', () => {
  test('10.000 modifiche in fila allo stesso messaggio: nessun crash', () => {
    const { g, a1 } = trio();
    const o = { auth: a1.state(g).path.at(-1)!, deps: [] as string[] };
    let last = a1.msg(g, 'v0', o);
    for (let i = 0; i < 10_000; i++) last = a1.editMsg(g, [last.id], 'v' + i, o);
    const st = evaluate(a1.store.values(), g);
    expect(st.messages[0].versions.length).toBe(10_001);
  }, 180_000);
});

describe('TOB A-3.2: un deposito rifiutato non consuma i limiti di un altro', () => {
  test('otto liste finte con il telefono di Dario non gli impediscono di creare il suo gruppo', () => {
    const t = rete();
    const dario = t.w.user('dario'); const d1 = dario.addDevice({ slot: 1 });
    const eve = t.w.user('eve'); const e1 = eve.addDevice({ slot: 1 });
    const finto = H('group', dario.userId, 'cg-finto');
    for (let i = 0; i < 8; i++) {
      const l: AccessList = { groupId: finto, relayId: 'relay-1', users: [dario.userId], counter: 0, prevHash: null, fromLink: 'x', card: { creator: dario.userId, createGroupId: 'cg-finto' }, signer: { kind: 'device', deviceId: e1.deviceId }, sig: 'falsa' };
      expect(t.r1.publishList(l, [d1.addDeviceEvent]).ok).toBe(false);
    }
    const g = d1.createGroup('mD');
    const cg = [...d1.store.values()].find((e) => e.h.type === 'CreateGroup')!;
    const l: AccessList = { groupId: g, relayId: 'relay-1', users: [dario.userId], counter: 0, prevHash: null, fromLink: cg.id, card: { creator: dario.userId, createGroupId: cg.id }, signer: { kind: 'device', deviceId: d1.deviceId }, sig: '' };
    l.sig = d1.signRaw(listHash(l));
    expect(t.r1.publishList(l, [d1.addDeviceEvent]).ok).toBe(true);
  });
});

describe('TOB A-4.1.4: il relay conta solo blocchi veri, e non conserva spazzatura', () => {
  test('blocchi di versione sconosciuta non aggirano il tetto; tipi sconosciuti e blocchi di nessuno sono rifiutati', () => {
    const t = rete();
    const root = { kind: 'root' as const, userId: t.bruno.userId, rootPub: t.bruno.rootPub };
    const ok: boolean[] = [];
    for (let i = 0; i < 12; i++) {
      const d = t.bruno.addDevice({ slot: 4 });
      const finto = makeEvent({ v: 1, groupId: t.bruno.userId, signer: root, deps: [], auth: null, refs: [d.deviceId], family: 'identity', type: 'BlockDevice', schemaVersion: 2, payload: {} }, rootSec(t.bruno));
      expect(t.r1.depositIdentity(finto, false, [d.addDeviceEvent]).ok).toBe(false);
      ok.push(t.r1.depositIdentity(d.addDeviceEvent).ok);
    }
    expect(ok.filter(Boolean)).toHaveLength(6); // Bruno ne aveva già 2 questo mese
    let spazzatura = 0;
    for (let i = 0; i < 50; i++) {
      const j = makeEvent({ v: 1, groupId: t.bruno.userId, signer: root, deps: [], auth: null, refs: ['nessuno' + i], family: 'identity', type: i % 2 ? 'Boh' : 'BlockDevice', schemaVersion: 1, payload: { pad: 'x'.repeat(1000), i } }, rootSec(t.bruno));
      if (t.r1.depositIdentity(j).ok) spazzatura++;
    }
    expect(spazzatura).toBe(0);
  });
});

describe('TOB A-4.1.2, A-4.1.3, A-4.3.5: versioni e forme sconosciute', () => {
  test('atto di nascita di versione o schema sconosciuti: il gruppo non è ancora noto', () => {
    const { w, anna, a1 } = trio();
    const mk = (over: Partial<Header>) => {
      const h: Header = { v: 1, groupId: null, signer: { kind: 'device', deviceId: a1.deviceId }, deps: [], auth: null, refs: [], family: 'registry', type: 'CreateGroup', schemaVersion: 1, payload: { memberId: 'mA', relays: ['relay-1'], nonce: w.nonce() }, ...over };
      const ev = makeEvent(h, sec(a1));
      return evaluate([...w.identity, ev], H('group', anna.userId, ev.id)).exists;
    };
    expect(mk({})).toBe(true);
    expect(mk({ schemaVersion: 2 })).toBe(false);
    expect(mk({ v: 2 })).toBe(false);
    expect(mk({ domain: 'chat' })).toBe(false);
  });
  test('blocco con forma sbagliata (deps, seq, due bersagli, intestazione v2): non blocca', () => {
    const { w, bruno, b2 } = trio();
    const root = { kind: 'root' as const, userId: bruno.userId, rootPub: bruno.rootPub };
    const blocco = (over: Partial<Header>) => makeEvent({ v: 1, groupId: bruno.userId, signer: root, deps: [], auth: null, refs: [b2.deviceId], family: 'identity', type: 'BlockDevice', schemaVersion: 1, payload: { frontiers: {}, nonce: w.nonce() }, ...over }, rootSec(bruno));
    const bloccato = (b: Ev) => evalIdentity([...w.identity, b]).access(b2.deviceId) === 'blocked';
    expect(bloccato(blocco({}))).toBe(true);
    for (const over of [{ deps: ['x'] }, { seq: 1, prev: null }, { refs: [b2.deviceId, 'altro'] }, { v: 2 }, { domain: 'chat' }, { auth: 'x' }] as Partial<Header>[]) expect(bloccato(blocco(over)), JSON.stringify(over)).toBe(false);
  });
  test('elenco di relay con valori non di testo o ripetuti: senza effetto', () => {
    const { g, a1 } = trio();
    const prima = a1.state(g).relays;
    for (const relays of [[123, 'relay-1'], ['relay-1', 'relay-1']] as any[]) {
      const e = a1.setRelays(g, relays);
      expect(a1.state(g).events.get(e.id)?.effect, JSON.stringify(relays)).toBe(false);
    }
    expect(a1.state(g).relays).toEqual(prima);
  });
});

describe('TOB A-4.1.5: un telefono "in eccesso" non scrive sul relay', () => {
  test('due telefoni sullo stesso posto: nessuno dei due pubblica lista o elenco dei gruppi', () => {
    const t = rete();
    const a3 = t.anna.addDevice({ slot: 1 }); // stesso posto di a1
    t.r1.depositIdentity(a3.addDeviceEvent);
    const cur = t.r1.list(t.g)!;
    const l: AccessList = { groupId: t.g, relayId: 'relay-1', users: [t.anna.userId], counter: cur.counter + 1, prevHash: listHash(cur), fromLink: cur.fromLink, signer: { kind: 'device', deviceId: t.a1.deviceId }, sig: '' };
    l.sig = t.a1.signRaw(listHash(l));
    expect(evalIdentity(t.r1.identityOf(t.anna.userId)).access(t.a1.deviceId)).toBe('excess');
    expect(t.r1.publishList(l).ok).toBe(false);
    const n = t.r1.challenge();
    expect(t.r1.putManifest({ user: t.anna.userId, device: t.a1.deviceId, counter: 999, groups: [], recipients: [], writtenAt: 0 }, { nonce: n, sig: t.a1.signRaw(H('challenge', t.r1.id, n)) }).ok).toBe(false);
    void DAY;
  });
});

const regOf = (d: any, g: string, id: string) => d.state(g).registrations.find((x: any) => x.id === id)!;

describe('R-01 = V7-03: "in sospeso" non nasconde che una voce non potrà mai valere', () => {
  test('registrazione in sospeso ma con i posti cambiati: non conferma Q, e l\'Accept non cambia i conti', () => {
    const { w, g, a1, b1, c1, bruno, carla } = trio();
    const dario = w.user('dario'); dario.addDevice();
    const q = c1.pay(g, 'mC', 'mB', 100); w.syncAll();
    a1.rebind(g, 'mC', dario); w.syncAll();
    const r = c1.pay(g, 'mC', 'mB', 100, 'EUR', { seen: [['mB', bruno.userId], ['mC', carla.userId]] }); w.syncAll();
    b1.confirm(g, r.id, q.id); w.syncAll();
    expect(regOf(a1, g, r.id).excluded).toBe('non applicabile: i posti sono cambiati');
    expect(bal(a1, g)).toEqual({});
    a1.accept(g, r.id); w.syncAll();
    expect(bal(a1, g)).toEqual({});
  });
  test('un "ponte" con riferimenti vietati non unisce due pagamenti, né prima né dopo l\'Accept', () => {
    const { w, g, a1, b1, c1 } = trio();
    const p1 = b1.pay(g, 'mC', 'mB', 100), p2 = b1.pay(g, 'mC', 'mB', 100);
    c1.leave(g); w.syncAll();
    const st = a1.state(g);
    const ponte = c1.sign(g, 'members', 'PaymentRecorded', { from: 'mC', to: 'mB', amount: '100', currency: 'EUR', nonce: 'br', seen: st.holdersAt(st.path.at(-1)!, ['mB', 'mC']) }, [p1.id], { domain: 'expenses' });
    w.syncAll();
    b1.confirm(g, ponte.id, p1.id); b1.confirm(g, ponte.id, p2.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-200', mC: '200' });
    a1.accept(g, ponte.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-200', mC: '200' });
  });
  test('modifica di un messaggio altrui: subito "non firmata dall\'autore", non "in sospeso"', () => {
    const { w, g, a1, b1, c1 } = trio();
    const m = b1.msg(g, 'ciao'); w.syncAll();
    c1.leave(g); w.syncAll();
    const ed = c1.editMsg(g, [m.id], 'hack'); w.syncAll();
    expect(a1.state(g).messages.find((x) => x.id === m.id)!.versions.find((v) => v.id === ed.id)!.excluded).toBe("non firmata dall'autore");
  });
});

describe('R-02: conferma e annullamento valgono solo per la persona dell\'impronta', () => {
  test('chi subentra su un posto non annulla un pagamento ricevuto da chi c\'era prima', () => {
    const { w, g, a1, b1, c1 } = trio();
    const dario = w.user('dario'); const d1 = dario.addDevice();
    const r = c1.pay(g, 'mC', 'mB', 500); w.syncAll(); b1.confirm(g, r.id); w.syncAll();
    a1.removeMember(g, 'mB'); a1.addMember(g, 'mB', dario); w.syncAll();
    d1.void(g, r.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
  });
});

describe('R-03: una copia con l\'id sbagliato non occupa il posto dell\'evento vero', () => {
  test('falso con l\'id di un evento non ancora arrivato: chi lo cita resta in attesa; l\'ordine non conta', () => {
    const { g, a1, b1 } = trio();
    const m1 = b1.msg(g, 'primo'), m2 = b1.msg(g, 'secondo');
    const falso: any = { id: m1.id, h: { ...m1.h, groupId: 'altro' }, sig: 'x' };
    expect(evaluate([...a1.store.values(), falso, m2], g).events.get(m2.id)!.status).toBe('pending');
    const e1: any = { id: 'forged', h: { ...m1.h, groupId: 'altro' }, sig: 's1' }, e2: any = { id: 'forged', h: { ...m1.h, groupId: g }, sig: 's2' };
    expect(evaluate([...a1.store.values(), e1, e2], g).canonical()).toBe(evaluate([...a1.store.values(), e2, e1], g).canonical());
  });
});

describe('R-05 = V7-01: una lacuna nei contenuti non ferma il registro', () => {
  test('deps inesistente o frontiera inventata di un membro: lacuna nota, ma non del registro', () => {
    { const { w, g, a1, b1 } = trio();
      b1.msg(g, 'x', { deps: ['0'.repeat(32)] }); w.syncAll();
      expect(a1.state(g).knownGaps).toEqual(['eventi in attesa']);
      expect(a1.state(g).registryGaps).toEqual([]); }
    { const { w, g, a1, b1, bruno } = trio();
      bruno.block(b1, { [g]: 'f'.repeat(32) }); w.syncAll();
      expect(a1.state(g).registryGaps).toEqual([]); }
    { const { w, g, a1, a2, b1, anna } = trio(); // invece la frontiera mancante di un telefono del proprietario conta
      anna.block(a2, { [g]: 'f'.repeat(32) }, a1); w.syncAll();
      expect(b1.state(g).registryGaps).toEqual(['frontiera di blocco mancante']); }
  });
  test('prev che indica un evento posseduto ma scartato: anche chi lo cita è scartato, nessuna attesa eterna', () => {
    const { w, g, a1, b1 } = trio();
    const auth = a1.state(g).path.at(-1)!;
    const bad = makeEvent({ v: 1, groupId: g, signer: { kind: 'device', deviceId: b1.deviceId }, seq: 0, prev: null, deps: Array.from({ length: 17 }, (_, i) => 'd' + i), auth, refs: [], family: 'members', domain: 'chat', type: 'MessageCreated', schemaVersion: 1, payload: { nonce: 'q' } } as Header, sec(b1));
    b1.add(bad);
    const next = b1.msg(g, 'dopo', { prev: bad.id, seq: 1, auth, deps: [] }); w.syncAll();
    expect(a1.state(g).events.get(next.id)!.status).toBe('discarded');
    expect(a1.state(g).knownGaps).toEqual([]);
  });
  test('rete: con un evento avvelenato, dopo un relay che perde tutto il proprietario rimette scheda e lista', () => {
    const t = rete();
    t.b1.msg(t.g, 'veleno', { deps: ['hash-che-non-esiste'], auth: t.a1.state(t.g).path.at(-1)! });
    giro(t.all, t.g);
    t.r1.wipe();
    giro([t.pa1, t.pa2, t.pc1], t.g);
    expect(t.r1.list(t.g)).toBeDefined();
  });
});

describe('R-07 = V7-05c: Leave di uno schema nuovo ammesso', () => {
  test('il Leave@2 di un estraneo non mette in pausa nessuno', () => {
    const t = trio(); t.a1.setAllowed(t.g, ['Leave@2']); t.w.syncAll();
    const out = t.w.user('estraneo').addDevice(); t.w.syncAll();
    out.sign(t.g, 'members', 'Leave', {}, [], { domain: 'service', schemaVersion: 2, auth: t.a1.state(t.g).path.at(-1)!, deps: [] }); t.w.syncAll();
    expect(t.a1.state(t.g).toUpdate).toEqual([]);
    t.c1.sign(t.g, 'members', 'Leave', {}, [], { domain: 'service', schemaVersion: 2 }); t.w.syncAll(); // un membro sì
    expect(t.a1.state(t.g).toUpdate).toEqual(['group']);
  });
});

describe('R-11 / V7-13: identificativi vuoti e gruppo senza relay', () => {
  test('AddMember con posto o utente vuoto: senza effetto; CreateGroup senza relay: il gruppo non esiste', () => {
    const v = trio();
    const am = v.a1.sign(v.g, 'registry', 'AddMember', { memberId: '', userId: '' });
    const am2 = v.a1.sign(v.g, 'registry', 'AddMember', { memberId: 'mZ', userId: '' });
    expect(v.a1.state(v.g).events.get(am.id)!.effect).toBe(false);
    expect(v.a1.state(v.g).events.get(am2.id)!.effect).toBe(false);
    const w = new World(); const z1 = w.user('zoe').addDevice();
    expect(z1.state(z1.createGroup('m', { relays: [] })).exists).toBe(false);
    expect(z1.state(z1.createGroup('m', { relays: ['a', 'b', 'c'] })).exists).toBe(false);
  });
});

describe('B7-01: tipo di registro sconosciuto firmato da un telefono principale poi bloccato', () => {
  test('dopo il blocco con frontiera il gruppo non resta "da aggiornare", e la radice può annullarlo', () => {
    const { w, g, anna, a1, a2, b1 } = trio();
    const buono = a2.msg(g, 'ultimo buono'); w.syncAll();
    const boh = a2.sign(g, 'registry', 'TipoFuturo', { x: 1 }, []); w.syncAll();
    expect(b1.state(g).toUpdate).toEqual(['group']); // prima del blocco è giusto così (E9)
    anna.block(a2, { [g]: buono.id }); w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
    const ac = anna.acceptControl(a1, g, boh.id); w.syncAll(); // ripreso dalla radice: torna a contare, quindi da aggiornare
    expect(b1.state(g).toUpdate).toEqual(['group']);
    const an = anna.annul(a1, g, boh.id); w.syncAll(); // Annul prevale sempre (C2): di nuovo senza azione
    expect(b1.state(g).events.get(an.id)?.status).toBe('evaluated');
    expect(b1.state(g).events.get(ac.id)?.status).toBe('evaluated');
    expect(b1.state(g).toUpdate).toEqual([]);
  });
});

describe('V7-08 = R-15.1: il blocco firmato da un ex membro arriva al gruppo', () => {
  test('Bruno, rimosso, blocca il telefono che gli avevano rubato quando era membro', () => {
    const t = rete();
    const furto = t.b2.expense(t.g, 'mB', 900, { mA: 450, mC: 450 }); // scritta dal ladro con b2
    giro(t.all, t.g);
    t.a1.removeMember(t.g, 'mB');
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    giro(t.all, t.g);
    const blk = t.bruno.block(t.b2, { [t.g]: t.a1.state(t.g).path[0] }, t.b1); // da b2 non accetto nulla
    for (let i = 0; i < 5; i++) { t.net.clock.advance(MIN); for (const p of t.all) p.sync(t.g); }
    expect(t.a1.store.has(blk.id)).toBe(true);
    expect(t.pa1.st(t.g).events.get(furto.id)?.activeReasons).toContain('a');
    expect(t.pa1.st(t.g).balances.EUR).toBeUndefined();
  });
});

const sessOf = (d: any, r: VirtualRelay) => r.session(d.deviceId, (m: string) => d.signRaw(m));
type T = ReturnType<typeof rete>;
const envOf = (t: T, from: any, event: Ev, wraps: string[]): Envelope => ({ groupId: t.g, sender: from.deviceId, expiresAt: t.net.clock.now + 90 * DAY, wraps, event, nonce: t.net.nonce() });
const strip = (e: Ev): Ev => ({ id: e.id, h: e.h, sig: e.sig });
/** telefono nuovo di Carla quando le buste sul relay sono scadute: lo storico passa solo dalla casella (S7) */
function telefonoNuovo(t: T) {
  giro(t.all, t.g);
  t.net.clock.advance(100 * DAY);
  giro(t.all, t.g);
  const c2 = t.carla.addDevice({ slot: 2 });
  ownChain(t.w, c2);
  const pc2 = new Phone(c2, t.net);
  pc2.hints.set(t.g, ['relay-1']);
  return { c2, pc2 };
}

describe('V7-09 = R-17: nove testi mancanti di un autore non fermano le attestazioni', () => {
  test('gli eventi successivi risultano replicati e nessuno li rispedisce a ogni giro', () => {
    const t = rete();
    for (let i = 0; i < 9; i++) { const m = t.b1.msg(t.g, 'vuoto ' + i); t.b1.store.set(m.id, strip(m)); }
    const dopo: Ev[] = [];
    for (let i = 0; i < 10; i++) dopo.push(t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 }));
    giro(t.all, t.g, 4);
    expect(t.pa1.st(t.g).events.get(dopo[9].id)?.status).toBe('evaluated');
    let rispedite = 0;
    for (let k = 0; k < 3; k++) { t.net.clock.advance(MIN); for (const p of t.all) { p.pull(t.g); p.publishCheckpoint(t.g); rispedite += p.help(t.g); } }
    expect(rispedite).toBe(0);
    expect(t.pb1.delivery(t.g, dopo[9].id).replicated).toBe(true);
  });
});

describe('V7-07 = R-14: il turno di risposta nella casella non diventa un monopolio', () => {
  const corsa = (disturba: boolean) => {
    const t = rete();
    for (let i = 0; i < 5; i++) t.a1.msg(t.g, 'storia ' + i);
    const { c2, pc2 } = telefonoNuovo(t);
    const sb = () => sessOf(t.b1, t.r1);
    for (let s = 0; s < 6 * 60 * 2 && !pc2.st(t.g).exists; s++) {
      t.net.clock.advance(30 * SEC);
      if (s % 10 === 0) pc2.sync(t.g);
      if (disturba) {
        const cp = t.r1.checkpoints(sb(), t.g).find((c) => c.device === c2.deviceId);
        if (cp) { t.r1.reserve(sb(), c2.deviceId, cp.counter); t.r1.postMailbox(sb(), c2.deviceId, envOf(t, t.b1, t.b1.addDeviceEvent, [c2.deviceId])); }
      }
      if (s % 2 === 0) for (const p of [t.pa1, t.pc1]) { p.pull(t.g); p.help(t.g); }
    }
    return pc2.st(t.g).exists;
  };
  test('controllo: senza disturbatore lo storico arriva', () => { expect(corsa(false)).toBe(true); });
  test('un membro che prenota ogni contatore nuovo e manda buste inutili non ferma lo storico', () => { expect(corsa(true)).toBe(true); });
});

describe('V7-10: caselle', () => {
  test('storico più grande della quota: arriva a rate', () => {
    const vera = LIMITS.mailboxBytes;
    try {
      const t = rete();
      for (let i = 0; i < 40; i++) t.a1.msg(t.g, 'storia ' + i + ' ' + 'x'.repeat(200));
      const { pc2 } = telefonoNuovo(t);
      LIMITS.mailboxBytes = Math.floor([...t.a1.store.values()].reduce((n, e) => n + JSON.stringify(e).length, 0) / 5);
      for (let k = 0; k < 40 && pc2.st(t.g).messages.length < 40; k++) { t.net.clock.advance(20 * MIN); pc2.sync(t.g); t.net.clock.advance(20 * MIN); t.pa1.sync(t.g); }
      expect(pc2.st(t.g).messages.length).toBe(40);
    } finally { LIMITS.mailboxBytes = vera; }
  });
  test('le buste in casella scadono e liberano la quota', () => {
    const t = rete();
    const sb = sessOf(t.b1, t.r1);
    expect(t.r1.postMailbox(sb, t.c1.deviceId, envOf(t, t.b1, t.b1.addDeviceEvent, [t.c1.deviceId])).ok).toBe(true);
    expect(t.r1.mailboxSize(t.c1.deviceId)).toBe(1);
    t.net.clock.advance(91 * DAY);
    t.r1.postMailbox(sb, t.a1.deviceId, envOf(t, t.b1, t.b1.addDeviceEvent, [t.a1.deviceId]));
    expect(t.r1.mailboxSize(t.c1.deviceId)).toBe(0);
  });
});

describe('C7-02 e C7-03: sessioni e outbox dopo un cambio', () => {
  test('C7-02: sessione aperta prima del blocco o della rimozione: rifiutata dopo', () => {
    const t = rete();
    const s = sessOf(t.b2, t.r1);
    expect(t.r1.read(s, t.g).ok).toBe(true);
    t.bruno.block(t.b2, {}, t.b1); t.pb1.sync(t.g);
    expect(t.r1.read(s, t.g).ok).toBe(false);
    expect(t.r1.checkpoints(s, t.g)).toHaveLength(0);
    const sc = sessOf(t.c1, t.r1);
    t.a1.removeMember(t.g, 'mC'); t.pa1.publishList(t.g, { confirmRemovals: true });
    expect(t.r1.read(sc, t.g).ok).toBe(false);
  });
  test('C7-03: esce l\'unico che attestava: l\'outbox si riapre e la busta si rinnova prima della scadenza', () => {
    const t = rete();
    t.r1.withhold = (_e, reader) => reader === t.c1.deviceId;
    const e = t.a1.msg(t.g, 'importante');
    for (let i = 0; i < 3; i++) for (const p of [t.pa1, t.pb1, t.pb2]) { t.net.clock.advance(SEC); p.sync(t.g); }
    expect(t.pa1.closed.has(e.id)).toBe(true);
    t.a1.removeMember(t.g, 'mB'); t.pa1.publishList(t.g, { confirmRemovals: true });
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    expect(t.pa1.closed.has(e.id)).toBe(false);
    t.r1.withhold = null;
    t.net.clock.advance(89 * DAY); t.pa1.sync(t.g); t.net.clock.advance(2 * DAY); t.pa1.sync(t.g);
    const r = t.r1.read(sessOf(t.a1, t.r1), t.g);
    expect(r.ok && r.items.some((x) => x.env.event.id === e.id)).toBe(true);
  });
});
