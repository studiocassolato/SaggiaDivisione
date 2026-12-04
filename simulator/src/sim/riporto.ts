// §13.2 — Proprietario perso: i saldi del gruppo vecchio si riportano in un gruppo nuovo con
// normali spese "di riporto". Ogni riporto cita nella parte FISSA il vecchio gruppo e i due vecchi
// posti, così chiunque abbia il gruppo vecchio può rifare i conti e segnalare le differenze.
import { MAX_AMOUNT, type GroupState } from '../core/evaluate.js';
import type { Ev } from '../core/types.js';
import type { Device } from './world.js';

export interface Debt { currency: string; debtor: string; creditor: string; amount: bigint }

/** dai saldi (positivo = deve ricevere) a un elenco di debiti "chi deve quanto a chi", sempre nello stesso ordine */
export function debtsOf(balances: Record<string, Record<string, string>>): Debt[] {
  const out: Debt[] = [];
  for (const cur of Object.keys(balances).sort()) {
    const pos: [string, bigint][] = [], neg: [string, bigint][] = [];
    for (const m of Object.keys(balances[cur]).sort()) { const v = BigInt(balances[cur][m]); if (v > 0n) pos.push([m, v]); else if (v < 0n) neg.push([m, -v]); }
    let i = 0, j = 0;
    while (i < pos.length && j < neg.length) {
      const x = pos[i][1] < neg[j][1] ? pos[i][1] : neg[j][1];
      out.push({ currency: cur, debtor: neg[j][0], creditor: pos[i][0], amount: x });
      pos[i][1] -= x; neg[j][1] -= x;
      if (pos[i][1] === 0n) i++;
      if (neg[j][1] === 0n) j++;
    }
  }
  return out;
}

/** vecchi posti -> nuovi posti: in automatico per userId; il resto (posti vuoti, identità cambiate) lo dà a mano chi crea il gruppo */
export function matchSeats(oldSt: GroupState, newSt: GroupState, byHand: Record<string, string> = {}): { map: Record<string, string>; unmatched: string[] } {
  const map: Record<string, string> = Object.assign(Object.create(null), byHand);
  const unmatched: string[] = [];
  for (const [oldId, seat] of oldSt.seats) {
    if (Object.hasOwn(map, oldId)) continue;
    const hit = seat.holder ? [...newSt.seats].find(([, s]) => s.holder === seat.holder) : undefined;
    if (hit) map[oldId] = hit[0]; else unmatched.push(oldId);
  }
  return { map, unmatched: unmatched.sort() };
}

/**
 * Scrive nel gruppo nuovo una spesa di riporto per ogni debito (più d'una se supera il limite di una spesa).
 * Prima controlla che TUTTI i posti abbiano un abbinamento: se ne manca uno non firma nulla. Salta ciò che è già stato
 * riportato (spese correnti del gruppo nuovo con lo stesso vecchio gruppo e gli stessi due vecchi posti): così si può
 * rilanciare senza raddoppiare i debiti (audit TEL-02).
 */
export function carryOver(on: Device, newG: string, oldG: string, oldSt: GroupState, map: Record<string, string>, maxAmount: bigint = MAX_AMOUNT): Ev[] {
  const at = (k: string) => (Object.hasOwn(map, k) ? map[k] : undefined);
  const debts = debtsOf(oldSt.balances);
  for (const d of debts) if (!at(d.creditor) || !at(d.debtor)) throw new Error(`posto senza abbinamento: ${!at(d.creditor) ? d.creditor : d.debtor}`);
  // già riportato, per valuta, creditore e debitore vecchi
  const done = new Map<string, bigint>();
  const st0 = on.state(newG);
  for (const x of st0.expenses) {
    if (x.deleted || !x.current) continue;
    const p = on.store.get(x.current)?.h.payload;
    if (!p?.carry || p.carry.groupId !== oldG || typeof p.total !== 'string') continue;
    const k = `${p.currency}|${p.carry.creditor}|${p.carry.debtor}`;
    done.set(k, (done.get(k) ?? 0n) + BigInt(p.total));
  }
  const out: Ev[] = [];
  for (const d of debts) {
    const payer = at(d.creditor)!, member = at(d.debtor)!;
    const already = done.get(`${d.currency}|${d.creditor}|${d.debtor}`) ?? 0n;
    for (let left = d.amount - already; left > 0n; ) {
      const part = left > maxAmount ? maxAmount : left;
      left -= part;
      const seen = on.state(newG).holdersAt(on.state(newG).path.at(-1)!, [payer, member]);
      out.push(on.sign(newG, 'members', 'ExpenseCreated', {
        payer, total: String(part), currency: d.currency, shares: [{ member, amount: String(part) }], seen,
        carry: { groupId: oldG, creditor: d.creditor, debtor: d.debtor },
      }, [], { domain: 'expenses' }));
    }
  }
  return out;
}

/**
 * Controllo incrociato, che ogni membro con il gruppo vecchio fa da sé. Non si fida di chi ha scritto i riporti:
 *  - `map` è l'abbinamento vecchi posti -> nuovi posti che calcola LUI (per persona, più quelli a mano che ha confermato);
 *  - ogni riporto deve pagare proprio quei posti, per intero: chi ha dato sul posto nuovo del creditore, chi deve sul posto nuovo del debitore;
 *  - la somma dei riporti deve dare i saldi che lui calcola dal gruppo vecchio.
 * Elenco vuoto = tutto torna.
 */
export function checkCarry(oldG: string, oldSt: GroupState, newSt: GroupState, newEvents: Iterable<Ev>, map: Record<string, string>): string[] {
  const carried: Record<string, Record<string, bigint>> = Object.create(null);
  const at = (m: Record<string, string>, k: string) => (Object.hasOwn(m, k) ? m[k] : undefined);
  const byId = new Map<string, Ev>(); for (const e of newEvents) byId.set(e.id, e);
  const diffs: string[] = [];
  for (const x of newSt.expenses) {
    if (x.deleted || !x.current) continue;
    const p = byId.get(x.current)?.h.payload;
    if (!p?.carry || p.carry.groupId !== oldG) continue;
    const { creditor, debtor } = p.carry;
    const good = typeof creditor === 'string' && typeof debtor === 'string' && p.payer === at(map, creditor) && Array.isArray(p.shares) && p.shares.length === 1
      && p.shares[0].member === at(map, debtor) && p.shares[0].amount === p.total;
    if (!good) { diffs.push(`riporto ${x.id.slice(0, 8)}: dice "${debtor} deve a ${creditor}" ma è scritto su posti nuovi che non corrispondono`); continue; }
    const c = (carried[p.currency] ??= Object.create(null));
    c[creditor] = (c[creditor] ?? 0n) + BigInt(p.total);
    c[debtor] = (c[debtor] ?? 0n) - BigInt(p.total);
  }
  for (const cur of new Set([...Object.keys(oldSt.balances), ...Object.keys(carried)])) {
    // oggetti senza prototipo: un posto chiamato "constructor" o "__proto__" non deve far cadere il controllo (RTC-33)
    const a = oldSt.balances[cur] ?? Object.create(null), b = carried[cur] ?? Object.create(null);
    for (const m of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const want = BigInt(a[m] ?? '0'), got = b[m] ?? 0n;
      if (want !== got) diffs.push(`${m} ${cur}: nel gruppo vecchio ${want}, riportato ${got}`);
    }
  }
  return diffs;
}
