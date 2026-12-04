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
  const map: Record<string, string> = { ...byHand };
  const unmatched: string[] = [];
  for (const [oldId, seat] of oldSt.seats) {
    if (map[oldId]) continue;
    const hit = seat.holder ? [...newSt.seats].find(([, s]) => s.holder === seat.holder) : undefined;
    if (hit) map[oldId] = hit[0]; else unmatched.push(oldId);
  }
  return { map, unmatched: unmatched.sort() };
}

/** Scrive nel gruppo nuovo una spesa di riporto per ogni debito (più d'una se supera il limite di una spesa). */
export function carryOver(on: Device, newG: string, oldG: string, oldSt: GroupState, map: Record<string, string>, maxAmount: bigint = MAX_AMOUNT): Ev[] {
  const out: Ev[] = [];
  for (const d of debtsOf(oldSt.balances)) {
    const payer = map[d.creditor], member = map[d.debtor];
    if (!payer || !member) throw new Error(`posto senza abbinamento: ${!payer ? d.creditor : d.debtor}`);
    for (let left = d.amount; left > 0n; ) {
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
 * Controllo incrociato, che ogni membro con il gruppo vecchio fa da sé: sommo i riporti scritti nel
 * gruppo nuovo e li confronto con i saldi che calcolo io dal gruppo vecchio. Elenco vuoto = tutto torna.
 */
export function checkCarry(oldG: string, oldSt: GroupState, newSt: GroupState, newEvents: Iterable<Ev>): string[] {
  const carried: Record<string, Record<string, bigint>> = {};
  const byId = new Map<string, Ev>(); for (const e of newEvents) byId.set(e.id, e);
  for (const x of newSt.expenses) {
    if (x.deleted || !x.current) continue;
    const p = byId.get(x.current)?.h.payload;
    if (!p?.carry || p.carry.groupId !== oldG) continue;
    const c = (carried[p.currency] ??= {});
    c[p.carry.creditor] = (c[p.carry.creditor] ?? 0n) + BigInt(p.total);
    c[p.carry.debtor] = (c[p.carry.debtor] ?? 0n) - BigInt(p.total);
  }
  const diffs: string[] = [];
  for (const cur of new Set([...Object.keys(oldSt.balances), ...Object.keys(carried)])) {
    const a = oldSt.balances[cur] ?? {}, b = carried[cur] ?? {};
    for (const m of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const want = BigInt(a[m] ?? '0'), got = b[m] ?? 0n;
      if (want !== got) diffs.push(`${m} ${cur}: nel gruppo vecchio ${want}, riportato ${got}`);
    }
  }
  return diffs;
}
