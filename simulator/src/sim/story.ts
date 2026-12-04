// Una "partita": una lista di mosse (numeri) interpretata sempre allo stesso modo.
// Le mosse le sceglie a caso fast-check; quando una partita rompe una regola,
// fast-check toglie mosse finché resta la partita più corta che la rompe ancora.
import { evalIdentity, type GroupState } from '../core/evaluate.js';
import type { Ev, Hash } from '../core/types.js';
import { Device, Replica, User, World } from './world.js';

export interface Move { k: number; a: number; b: number; c: number; d: number }
export interface StoryConfig { users: number; thieves: boolean }

export interface Story {
  w: World;
  g: string;
  owner: User;
  devices: Device[];
  stolen: Map<Device, { frontier: Hash | null; blockedWithFrontier: boolean }>;
  thiefEvents: Set<Hash>;
  hidden: Ev[]; // eventi che il ladro tiene nascosti fino alla fine
  /** per ogni voce onesta: la decisione del registro che, quando è stata scritta, rendeva membro il suo autore */
  grant: Map<Hash, Hash>;
  log: string[];
}

const pick = <T>(xs: T[], n: number): T | undefined => (xs.length ? xs[n % xs.length] : undefined);

export function runStory(moves: Move[], cfg: StoryConfig): Story {
  const w = new World();
  const users: User[] = [];
  for (let i = 0; i < cfg.users; i++) users.push(w.user('u' + i));
  const owner = users[0];
  const devices: Device[] = [];
  users.forEach((u, i) => {
    devices.push(u.addDevice({ slot: 1 }));
    if (i < 3) devices.push(u.addDevice({ slot: 2 }));
  });
  const spare = [w.user('s0'), w.user('s1')];
  spare.forEach((u) => devices.push(u.addDevice({ slot: 1 })));
  const g = owner.devices[0].createGroup('m0');
  users.slice(1).forEach((u, i) => owner.devices[0].addMember(g, 'm' + (i + 1), u));
  owner.devices[0].addMember(g, 'mX'); // un posto senza app
  w.syncAll();

  const s: Story = { w, g, owner, devices, stolen: new Map(), thiefEvents: new Set(), hidden: [], grant: new Map(), log: [] };
  let seatN = 0;
  const amounts = [100, 250, 999, 1, 100000];

  const honestCan = (d: Device, st: GroupState): boolean => {
    if (s.stolen.has(d)) return false;
    if (d.addDeviceEvent && [...d.store.values()].some((e) => e.h.type === 'BlockDevice' && e.h.refs[0] === d.deviceId)) return false;
    if (!st.exists || st.toUpdate.length) return false;
    return st.currentMembers.includes(d.user.userId);
  };
  const mySeat = (d: Device, st: GroupState) => [...st.seats.values()].find((x) => x.holder === d.user.userId)?.memberId;
  const split = (seats: string[], total: number, sel: number): Record<string, number> => {
    const n = 1 + (sel % seats.length);
    const chosen = seats.slice(0, n);
    const out: Record<string, number> = {};
    const each = Math.floor(total / n);
    chosen.forEach((m, i) => (out[m] = i === 0 ? total - each * (n - 1) : each));
    return out;
  };

  for (const m of moves) {
    // mosse 20-25: ladro; 15: blocco di un telefono rubato; le altre: un telefono non rubato
    const stolenList = devices.filter((x) => s.stolen.has(x));
    const d = m.k >= 20 || m.k === 15 ? pick(stolenList, m.a) : m.k === 10 || m.k === 11 ? pick(devices, m.a) : pick(devices.filter((x) => !s.stolen.has(x)), m.a);
    if (!d) continue;
    const st = d.state(g);
    const seats = [...st.seats.keys()].sort();
    const isThief = s.stolen.has(d);
    const note = (t: string) => s.log.push(`${d.name}: ${t}`);
    const mark = (e: Ev) => { if (isThief) s.thiefEvents.add(e.id); return e; };

    // --- mosse di rete e delle 24 parole (non richiedono un telefono onesto)
    if (m.k === 10 || m.k === 11) {
      const to = pick(devices, m.b)!;
      if (to === d) continue;
      if (m.k === 11) { w.sync(d, to); note(`manda tutto a ${to.name}`); }
      else { const mask = 1 + (m.c % 3); w.sync(d, to, (e) => parseInt(e.id.slice(0, 2), 16) % (mask + 1) !== 0 || e.h.family === 'identity'); note(`manda una parte a ${to.name}`); }
      continue;
    }
    if (m.k === 13) { // furto
      if (!cfg.thieves || isThief || s.stolen.size >= 2) continue;
      // una volta su tre il ladro punta a un telefono del proprietario (il caso più delicato)
      const ownerDev = m.b % 3 === 0 ? owner.devices.find((x) => !s.stolen.has(x) && x.name !== 'owner-heal') : undefined;
      if (ownerDev && owner.devices.filter((x) => !s.stolen.has(x)).length > 1) { s.stolen.set(ownerDev, { frontier: ownerDev.last.get(g)?.id ?? null, blockedWithFrontier: false }); s.log.push(`${ownerDev.name}: RUBATO`); continue; }
      s.stolen.set(d, { frontier: d.last.get(g)?.id ?? null, blockedWithFrontier: false });
      note('RUBATO');
      continue;
    }
    if (m.k === 15) { // il proprietario delle parole blocca un proprio telefono rubato, da un altro suo telefono
      const info = s.stolen.get(d);
      if (!info) continue;
      const on = d.user.devices.find((x) => x !== d && !s.stolen.has(x));
      const withF = m.b % 2 === 0 && info.frontier !== null;
      // una volta su cinque: "di questo telefono non accetto nulla" (frontiera = atto di nascita del gruppo). Solo se il
      // telefono non aveva scritto nulla di buono: altrimenti il rimedio con la frontiera vera non servirebbe più (I7,
      // intersezione) e le verifiche sul rimedio non proverebbero niente (red team R-12)
      const nothing = !withF && info.frontier === null && m.b % 5 === 1 && on !== undefined && on.state(g).exists;
      d.user.block(d, withF ? { [g]: info.frontier! } : nothing ? { [g]: on!.state(g).path[0] } : {}, on);
      if (withF) info.blockedWithFrontier = true;
      note(withF ? 'bloccato con frontiera' : nothing ? 'bloccato rifiutando tutto' : 'bloccato senza frontiera');
      continue;
    }

    // --- mosse del ladro
    if (isThief) {
      if (!st.exists || m.k < 20) continue;
      const hide = m.d % 4 === 0;
      const o: any = { detached: hide };
      if (m.c % 3 === 1) { o.auth = pick(st.path, m.d)!; if (m.b % 2) o.deps = []; } // auth vecchio; deps omesse oppure complete ("so tutto")
      if (m.c % 5 === 2) o.prev = s.stolen.get(d)!.frontier; // fork dal punto del furto
      const seat = mySeat(d, st) ?? pick(seats, m.b)!;
      let e: Ev | undefined;
      const sub = m.k - 20;
      const isOwnerDev = d.user === owner;
      if (sub === 0) e = d.expense(g, seat, 500000, { [pick(seats, m.b)!]: 500000 }, 'EUR', o);
      else if (sub === 1 && isOwnerDev) e = m.b % 2 ? d.addMember(g, 'mT' + ++seatN, pick(spare, m.c), o) : d.removeMember(g, pick(seats, m.b)!, o);
      else if (sub === 2) { const r = pick(st.registrations, m.b); if (r) e = m.c % 2 ? d.confirm(g, r.id, undefined, o) : d.void(g, r.id, o); }
      else if (sub === 3) { const q = pick([...st.events.values()].filter((v) => v.activeReasons?.length), m.b); if (q) e = d.accept(g, q.id, false, o); }
      else if (sub === 4) { const x = pick(st.expenses, m.b); if (x && x.heads.length) e = d.editExpense(g, x.heads.slice(0, 16), seat, 1, { [seat]: 1 }, 'EUR', o); }
      else if (sub === 5 && m.b % 3 === 0) e = d.leave(g, o);
      else if (sub === 1) e = d.msg(g, 'ladro', o);
      else e = d.pay(g, pick(seats, m.b)!, seat, 77700, 'EUR', o);
      if (e) { mark(e); if (hide) s.hidden.push(e); note(`LADRO ${e.h.type}${hide ? ' (nascosto)' : ''}`); }
      continue;
    }

    // --- mosse oneste
    if (!honestCan(d, st)) continue;
    const seat = mySeat(d, st)!;
    const amount = pick(amounts, m.c)!;
    const before = d.last.get(g);
    const iv = st.intervals.find((x) => x.user === d.user.userId && x.end === null);
    switch (m.k) {
      case 0: d.expense(g, pick(seats, m.b)!, amount, split(seats.slice(m.d % seats.length).concat(seats), amount, m.d), m.c % 7 === 0 ? 'JPY' : 'EUR'); note('spesa'); break;
      case 1: { const x = pick(st.expenses.filter((e) => e.heads.length), m.b); if (!x) break; const mothers = m.d % 3 === 0 ? [pick(x.heads, m.c)!] : x.heads.slice(0, 16); d.editExpense(g, mothers, seat, amount, split(seats, amount, m.d)); note('modifica spesa'); break; }
      case 2: { const x = pick(st.expenses.filter((e) => e.heads.length), m.b); if (!x) break; d.deleteExpense(g, x.heads.slice(0, 16)); note('elimina spesa'); break; }
      case 3: { const to = pick(seats.filter((x) => x !== seat), m.b); if (!to) break; if (m.d % 2) d.pay(g, seat, to, amount); else d.pay(g, to, seat, amount); note('registra pagamento'); break; }
      case 4: { const r = pick(st.registrations, m.b); if (!r) break; const other = pick(st.registrations.filter((x) => x.id !== r.id), m.c); d.confirm(g, r.id, m.d % 2 && other ? other.id : undefined); note('conferma pagamento'); break; }
      case 5: { const r = pick(st.registrations, m.b); if (!r) break; d.void(g, r.id); note('annulla pagamento'); break; }
      case 6: d.msg(g, 'msg ' + m.b); note('messaggio'); break;
      case 7: { const x = pick(st.messages.filter((e) => e.heads.length), m.b); if (!x) break; if (m.c % 4 === 0) d.deleteMsg(g, x.heads.slice(0, 16)); else d.editMsg(g, x.heads.slice(0, 16), 'edit ' + m.c); note('modifica messaggio'); break; }
      case 9: { // conferma a mano una voce in sospeso NON scritta da un ladro
        const q = pick([...st.events.values()].filter((v) => v.activeReasons?.length && !s.thiefEvents.has(v.id)), m.b);
        if (q) { d.accept(g, q.id, m.c % 3 === 0); note('Accept'); }
        break;
      }
      case 12: { // registro: solo il proprietario, da un telefono "principale" senza lacune note
        if (d.user !== owner || st.registryGaps.length) break;
        // C3: niente anelli finché un telefono principale del proprietario è bloccato senza frontiera
        // per questo gruppo e ha firmato qualcosa qui (una frontiera successiva rimetterebbe in gioco i suoi anelli)
        const ident = evalIdentity(d.store.values());
        const waiting = [...ident.devices.values()].some((x) => x.userId === owner.userId && x.blocks.length > 0 && !x.blocks.some((b) => b.h.payload?.frontiers?.[g] !== undefined)
          && [...d.store.values()].some((e) => e.h.groupId === g && e.h.signer.kind === 'device' && e.h.signer.deviceId === x.deviceId));
        if (waiting) break;
        // C3: con lacune dovute a eventi di un membro, l'unica decisione firmabile è rimuovere quel membro
        if (st.registryGapAuthors.length) {
          const t = pick([...st.seats.values()].filter((x) => x.holder && st.registryGapAuthors.includes(x.holder)).map((x) => x.memberId), m.c);
          if (t) { d.removeMember(g, t); note('registro: rimuove chi ha creato la lacuna'); }
          break;
        }
        const sub = m.b % 6;
        const target = pick(seats.filter((x) => x !== 'm0'), m.c);
        if (sub === 0) d.addMember(g, 'mN' + ++seatN);
        else if (sub === 1 && target) d.removeMember(g, target);
        else if (sub === 2 && target) d.rebind(g, target, pick(spare, m.d)!);
        else if (sub === 4) d.setRelays(g, m.c % 2 ? ['relay-1', 'relay-2'] : ['relay-1']);
        else if (sub === 5) d.setAllowed(g, ['Novita@' + (1 + (m.c % 2))]);
        else if (target) d.addMember(g, target, pick([...users.slice(1), ...spare], m.d));
        note('registro');
        break;
      }
      case 17: { // il proprietario, con le 24 parole, giudica una decisione firmata da un suo telefono rubato:
        // annulla quelle del ladro, riconosce quelle scritte prima del furto
        if (d.user !== owner) break;
        const cands = [...d.store.values()].filter((e) => e.h.groupId === g && e.h.family === 'registry' && e.h.signer.kind === 'device'
          && devices.some((x) => s.stolen.has(x) && x.deviceId === (e.h.signer as any).deviceId)).sort((a, b) => (a.id < b.id ? -1 : 1));
        const t = pick(cands, m.b);
        if (!t) break;
        if (s.thiefEvents.has(t.id)) { owner.annul(d, g, t.id); note('Annul'); } else { owner.acceptControl(d, g, t.id); note('AcceptControl'); }
        break;
      }
      case 16: if (d.user !== owner && m.b % 4 === 0) { d.leave(g); note('Leave'); } break;
    }
    const after = d.last.get(g);
    if (after && after !== before && after.h.family === 'members' && iv) s.grant.set(after.id, st.path[iv.start]);
  }
  return s;
}

/** Fine partita: la rete si calma e tutti ricevono tutto, compreso ciò che il ladro nascondeva. */
export function settle(s: Story): Replica {
  const all = new Replica();
  for (const d of s.devices) s.w.sync(d, all);
  all.add(...s.hidden, ...s.w.identity);
  return all;
}

/** Rimedio ideale: ogni telefono rubato viene bloccato con la frontiera esatta del furto. */
export function remedy(s: Story, all: Replica) {
  for (const [d, info] of s.stolen) {
    if (info.blockedWithFrontier) continue;
    all.add(d.user.block(d, info.frontier ? { [s.g]: info.frontier } : {}));
    info.blockedWithFrontier = true;
  }
}
