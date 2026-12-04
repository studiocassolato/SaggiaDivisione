// Partite a caso SULLA RETE: telefoni che scrivono e si collegano in ordine sparso, giorni che passano,
// un relay che trattiene, torna indietro o perde tutto. Alla fine la rete si calma e si controlla che:
//  - tutti i telefoni abbiano gli stessi eventi e vedano lo stesso stato (nessuna perdita, nessuna divergenza);
//  - nessuno abbia mai dichiarato "consegnato a tutti" o "replicato" senza che fosse vero;
//  - nessuna busta sia mai stata cifrata per qualcuno che non doveva;
//  - nessun telefono abbia smesso di firmare per un falso allarme.
// TRASPORTO_RUNS=5000 per insistere di più.
import fc from 'fast-check';
import { expect, test } from 'vitest';
import { DAY, MIN, SEC } from '../src/sim/relay.js';
import { giro, rete } from './rete.js';

const runs = Number(process.env.TRASPORTO_RUNS ?? 40);
const seed = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : 20261204;
const op = fc.record({ k: fc.nat(99), a: fc.nat(40), b: fc.nat(40) });

async function play(ops: { k: number; a: number; b: number }[]) {
  await new Promise((r) => setImmediate(r));
  const t = rete();
  const log: string[] = [];
  const snaps: unknown[] = [];
  const hide = new Set<string>(); // telefoni a cui il relay trattiene le buste nuove
  let dropBoxes = false;
  t.r1.withhold = (_env, reader) => hide.has(reader);
  t.r1.dropMailbox = () => dropBoxes;
  const devs = new Set(t.all.map((p) => p.me));
  const check = () => {
    for (const p of t.all) for (const e of p.d.store.values()) {
      if (e.h.groupId !== t.g || e.h.signer.kind !== 'device' || e.h.signer.deviceId !== p.me) continue;
      const d = p.delivery(t.g, e.id);
      const have = t.all.filter((q) => q !== p && q.d.store.get(e.id) && (e.h.erasableHash === undefined || q.d.store.get(e.id)!.erasable !== undefined));
      if (d.deliveredToAll && have.length !== t.all.length - 1) throw new Error(`${p.d.name} dichiara "consegnato a tutti" ma lo hanno solo ${have.map((q) => q.d.name)}`);
      if (d.replicated && !have.some((q) => q.user !== p.user)) throw new Error(`${p.d.name} dichiara "replicato" ma nessun altro utente lo ha`);
      if (p.closed.has(e.id) && !have.length) throw new Error(`${p.d.name} ha chiuso l'outbox di un evento che ha solo lui`);
    }
  };
  try {
    for (const o of ops) {
      const p = t.all[o.a % t.all.length];
      if (o.k < 30) { p.d.msg(t.g, 'm' + o.b); log.push(`${p.d.name} scrive un messaggio`); }
      else if (o.k < 45) { const seat = ['mA', 'mB', 'mC'][o.b % 3]; p.d.expense(t.g, seat, 30 + o.b, { mA: 10, mB: 10, mC: 10 + o.b }); log.push(`${p.d.name} scrive una spesa`); }
      else if (o.k < 80) { t.net.clock.advance(SEC); p.sync(t.g); log.push(`${p.d.name} si collega`); }
      else if (o.k < 88) { const d = [0, 0, 1, 1, 3, 10, 40, 95][o.b % 8]; t.net.clock.advance(d * DAY + MIN); log.push(`passano ${d} giorni`); }
      else if (o.k < 92) { if (hide.has(p.me)) hide.delete(p.me); else hide.add(p.me); log.push(`il relay ${hide.has(p.me) ? 'trattiene le' : 'ridà le'} buste a ${p.d.name}`); }
      else if (o.k < 94) { dropBoxes = !dropBoxes; log.push(`il relay ${dropBoxes ? 'butta' : 'rispetta'} le caselle`); }
      else if (o.k < 96) { snaps.push(t.r1.snapshot()); log.push('il relay fa una copia di sé'); }
      else if (o.k < 98) { if (snaps.length) { t.r1.rollback(snaps[o.b % snaps.length]); log.push('il relay torna a una copia vecchia'); } }
      else if (o.k < 99) { t.r1.wipe(); log.push('il relay perde tutto'); }
      else { t.r1.newEpoch(t.g); log.push('il relay apre una nuova epoch'); }
      check();
    }
    // la rete si calma: il relay torna onesto e tutti si collegano più volte
    hide.clear(); dropBoxes = false;
    for (let i = 0; i < 6; i++) { t.net.clock.advance(MIN); giro(t.all, t.g, 1); check(); }
    const all = new Set<string>();
    for (const p of t.all) for (const e of p.d.store.values()) if (e.h.groupId === t.g) all.add(e.id);
    for (const p of t.all) {
      const mine = [...p.d.store.values()].filter((e) => e.h.groupId === t.g);
      if (mine.length !== all.size) throw new Error(`${p.d.name} ha ${mine.length} eventi su ${all.size}`);
      if (mine.some((e) => e.h.erasableHash !== undefined && e.erasable === undefined)) throw new Error(`${p.d.name} ha un testo mancante`);
      if (p.noSign.size) throw new Error(`${p.d.name} ha smesso di firmare per un falso allarme`);
      if (!p.historyStatus(t.g).startsWith('allineato a 2')) throw new Error(`${p.d.name}: stato "${p.historyStatus(t.g)}"`);
      for (const e of mine) if (e.h.signer.kind === 'device' && e.h.signer.deviceId === p.me && !p.delivery(t.g, e.id).deliveredToAll) throw new Error(`${p.d.name}: un suo evento non risulta consegnato a tutti`);
    }
    if (new Set(t.all.map((p) => p.st(t.g).canonical())).size !== 1) throw new Error('stati diversi a rete calma');
    const lista = t.r1.list(t.g)?.users.slice().sort();
    expect(lista).toEqual([t.anna.userId, t.bruno.userId, t.carla.userId].sort());
    expect([...devs].every((d) => t.r1.session(d, (m) => t.all.find((p) => p.me === d)!.d.signRaw(m)).ok(t.g))).toBe(true);
  } catch (err) {
    throw new Error((err as Error).message + '\n--- partita ---\n' + log.join('\n'));
  }
}

test('rete a caso con un relay che trattiene, torna indietro e perde tutto: a rete calma nessuna perdita e nessuna consegna dichiarata a vuoto', async () => {
  await fc.assert(fc.asyncProperty(fc.array(op, { minLength: 5, maxLength: 60, size: 'max' }), play), { numRuns: runs, seed });
}, 3_600_000);
