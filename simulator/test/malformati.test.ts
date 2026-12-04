// Review 0.6, V6-13: un telefono malevolo non è obbligato a usare l'app. Qui un membro vero (Bruno),
// un estraneo e un telefono "semplice" della proprietaria firmano eventi storti: campi mancanti o del tipo
// sbagliato, schemi sconosciuti, riferimenti a caso, copie alterate. Il calcolo non deve MAI rompersi,
// deve dare lo stesso risultato in ogni ordine, i conti devono tornare e nessuno di loro deve
// riuscire a cambiare il registro (chi è nel gruppo, su quale posto, quali relay, quali tipi).
import fc from 'fast-check';
import { expect, test } from 'vitest';
import { makeEvent } from '../src/core/crypto.js';
import { evaluate } from '../src/core/evaluate.js';
import type { Ev } from '../src/core/types.js';
import { financeCheck, zeroSum } from '../src/sim/invariants.js';
import { trio } from './helpers.js';

const runs = Number(process.env.FUZZ_RUNS ?? 300);
const seed = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : 20261204;

const hostile = fc.oneof(
  fc.constantFrom<unknown>(null, undefined, 0, -1, 1.5, 1e21, true, '', '0', '-5', '01', '1e3', '100', '999999999999999999999999', '__proto__', 'constructor', 'toString', 'EUR', 'mA', 'mB', 'mC', 'mZ', [], {}, [[]], { length: 3 }),
  fc.string({ maxLength: 8 }),
  fc.array(fc.constantFrom<unknown>('mA', 'mB', null, 7, { member: 'mA', amount: '1' }, { member: '__proto__', amount: '100' }), { maxLength: 70 }),
  fc.jsonValue({ maxDepth: 2 }),
);
const TYPES = ['CreateGroup', 'AddMember', 'RemoveMember', 'Rebind', 'SetRelays', 'SetAllowedTypes', 'AcceptControl', 'Annul', 'Accept', 'Leave', 'Join',
  'ExpenseCreated', 'ExpenseEdited', 'ExpenseDeleted', 'PaymentRecorded', 'PaymentConfirmed', 'PaymentVoided', 'MessageCreated', 'MessageEdited', 'MessageDeleted',
  'AddDevice', 'BlockDevice', 'Boh', '__proto__'];
const FIELDS = ['memberId', 'userId', 'expect', 'relays', 'add', 'allowed', 'payer', 'total', 'currency', 'shares', 'seen', 'from', 'to', 'amount', 'sameAs', 'mode', 'nonce', 'frontiers', 'slot', 'role', 'signPub', 'pop'];
const n = fc.nat(1000);
const junk = fc.record({
  who: fc.nat(2), // 0 Bruno (membro), 1 estraneo, 2 telefono "semplice" della proprietaria
  family: fc.constantFrom<any>('registry', 'members', 'members', 'identity', 'boh'),
  domain: fc.constantFrom<any>('expenses', 'chat', 'service', undefined, 'boh'),
  type: fc.constantFrom(...TYPES),
  schemaVersion: fc.constantFrom<any>(1, 1, 1, 2, 0, '1', null),
  v: fc.constantFrom<any>(1, 1, 1, 1, 2, '1'),
  base: fc.nat(4), // da quale payload valido partire
  muts: fc.array(fc.tuple(fc.constantFrom(...FIELDS), hostile), { maxLength: 4 }),
  whole: fc.option(hostile, { freq: 8 }), // ogni tanto l'intero payload è spazzatura
  auth: n, deps: fc.array(n, { maxLength: 3 }), refs: fc.array(n, { maxLength: 3 }), prev: n, seq: fc.constantFrom<any>('ok', 'ok', 'ok', 0, -1, 1.5, null, 'x', 99),
  shape: fc.nat(30), // 0-3: intestazione rotta (deps non lista, ecc.)
  copy: fc.nat(6), // 0: aggiunge anche una copia con testo alterato; 1: una copia con firma falsa
});

test('eventi storti firmati da membri, estranei e telefoni semplici: nessun crash, stesso risultato in ogni ordine, registro intatto', async () => {
  await fc.assert(fc.asyncProperty(fc.array(junk, { minLength: 1, maxLength: 12 }), fc.nat(1000), async (js, shuffleSeed) => {
    await new Promise((r) => setImmediate(r)); // lascia respirare il test runner nelle corse lunghe
    const t = trio();
    const { w, g, a1, b1, c1, anna, bruno, carla } = t;
    const simple = anna.addDevice({ slot: 3, role: 'simple' });
    const outsider = w.user('estraneo').addDevice();
    w.syncAll();
    const e0 = b1.expense(g, 'mB', 300, { mA: 100, mB: 100, mC: 100 });
    const p0 = c1.pay(g, 'mC', 'mB', 100);
    const m0 = b1.msg(g, 'ciao');
    w.syncAll();
    const baseline = a1.state(g);
    const ids = [...a1.store.keys()].sort();
    const pickId = (k: number): any => (k % 9 === 0 ? 'inesistente' + k : ids[k % ids.length]);
    const bases: any[] = [
      { payer: 'mB', total: '300', currency: 'EUR', shares: [{ member: 'mA', amount: '300' }], seen: baseline.holdersAt(baseline.path.at(-1)!, ['mA', 'mB']) },
      { from: 'mC', to: 'mB', amount: '100', currency: 'EUR', nonce: 'x', seen: baseline.holdersAt(baseline.path.at(-1)!, ['mB', 'mC']) },
      { memberId: 'mC', userId: bruno.userId, expect: carla.userId },
      { relays: ['relay-malevolo'], add: ['Boh@1', 'PaymentRecorded@2', 'v:2'] },
      {},
    ];
    const extra: Ev[] = [];
    const last = new Map<number, Ev>();
    for (const j of js) {
      const dev = [b1, outsider, simple][j.who];
      const payload = j.whole !== null ? j.whole : { ...bases[j.base] };
      if (j.whole === null) for (const [k, val] of j.muts) (payload as any)[k] = val;
      const prevEv = last.get(j.who) ?? dev.last.get(g);
      const h: any = {
        v: j.v, groupId: g, signer: { kind: 'device', deviceId: dev.deviceId },
        seq: j.seq === 'ok' ? (prevEv ? prevEv.h.seq! + 1 : 0) : j.seq, prev: j.prev % 5 === 0 ? pickId(j.prev) : prevEv ? prevEv.id : null,
        deps: j.deps.map(pickId), auth: j.auth % 4 === 0 ? pickId(j.auth) : baseline.path.at(-1)!, refs: j.refs.map(pickId).concat(j.refs.length ? [] : [[e0.id, p0.id, m0.id][j.base % 3]]).slice(0, j.base % 2 ? 1 : 3),
        family: j.family, type: j.type, schemaVersion: j.schemaVersion, payload,
      };
      if (j.domain !== undefined) h.domain = j.domain;
      if (j.shape === 0) h.deps = 'non una lista';
      if (j.shape === 1) h.refs = null;
      if (j.shape === 2) delete h.signer.deviceId;
      if (j.shape === 3) { h.deps = Array.from({ length: 40 }, (_, i) => pickId(i)); }
      const ev = makeEvent(h, (dev as any).secret, j.copy === 0 ? 'testo vero' : undefined);
      extra.push(ev);
      if (j.seq === 'ok' && j.prev % 5 !== 0) last.set(j.who, ev);
      if (j.copy === 0) extra.push({ ...ev, erasable: 'testo alterato' });
      if (j.copy === 1) extra.push({ ...ev, sig: 'firma falsa' });
    }
    const all = [...a1.store.values(), ...extra];
    const st = evaluate(all, g); // non deve lanciare eccezioni
    // stesso insieme, ordine diverso: stesso stato
    const rot = shuffleSeed % all.length;
    expect(evaluate([...all.slice(rot), ...all.slice(0, rot)].reverse(), g).canonical()).toBe(st.canonical());
    expect(zeroSum(st)).toEqual([]);
    expect(financeCheck(st, all)).toEqual([]);
    // nessuno dei tre può toccare il registro
    expect(st.path).toEqual(baseline.path);
    expect([...st.seats.values()]).toEqual([...baseline.seats.values()]);
    expect(st.relays).toEqual(baseline.relays);
    expect(st.allowed).toEqual(baseline.allowed);
    expect(st.owner).toBe(baseline.owner);
    // Anna e Carla restano nel gruppo, qualunque cosa firmino gli altri
    expect(st.currentMembers).toContain(anna.userId);
    expect(st.currentMembers).toContain(carla.userId);
    // nessun client viene messo in pausa da tipi che la proprietaria non ha ammesso
    expect(st.toUpdate).toEqual([]);
    // ogni evento ricevuto ha uno stato: niente sparisce in silenzio
    for (const e of extra) if (e.h.family !== 'identity') expect(st.events.has(e.id)).toBe(true);
  }), { numRuns: runs, seed });
}, 3_600_000);
