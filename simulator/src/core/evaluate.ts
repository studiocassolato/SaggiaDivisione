// Calcolo "da zero" dello stato di un gruppo: è il RIFERIMENTO (§17).
// Volutamente ingenuo: ogni chiamata ricalcola tutto dall'insieme degli eventi.
// Stesso insieme di eventi => stesso stato, qualunque sia l'ordine di arrivo.
import { eventIdOf, groupIdOf, userIdOf, verify } from './crypto.js';
import { H, canon } from './hash.js';
import type { Ev, Hash } from './types.js';

export const MAX_AMOUNT = 10n ** 12n;
export const CURRENCIES: Record<string, number> = { EUR: 2, USD: 2, JPY: 0, KWD: 3 };
export const KNOWN_HEADER_VERSIONS = [1];
export const REGISTRY_LINK_TYPES = ['CreateGroup', 'AddMember', 'RemoveMember', 'SetRelays', 'SetAllowedTypes', 'Rebind'];
export const REGISTRY_NOTE_TYPES = ['AcceptControl', 'Annul'];
export const SERVICE_TYPES = ['Accept', 'Leave', 'Join'];
export const EXPENSE_TYPES = ['ExpenseCreated', 'ExpenseEdited', 'ExpenseDeleted'];
export const MESSAGE_TYPES = ['MessageCreated', 'MessageEdited', 'MessageDeleted'];
export const PAYMENT_TYPES = ['PaymentRecorded', 'PaymentConfirmed', 'PaymentVoided'];
export const KNOWN_MEMBER_TYPES = [...SERVICE_TYPES, ...EXPENSE_TYPES, ...MESSAGE_TYPES, ...PAYMENT_TYPES];
export const DEFAULT_ALLOWED = [...EXPENSE_TYPES, ...MESSAGE_TYPES, ...PAYMENT_TYPES].map((t) => t + '@1');

/**
 * Variante SPERIMENTALE della regola C3, proposta in docs/SIMULATORE_RISULTATI.md (R1).
 * 'spec'      = la regola scritta nel protocollo 0.5: tra fratelli vince l'eventId più basso.
 * 'knowledge' = prima di spareggiare si guarda chi conosceva chi: un anello che ha un
 *               "fratello" nel proprio passato causale non è un suo concorrente, viene dopo di lui.
 */
export const experiments: { c3: 'spec' | 'knowledge' } = { c3: 'knowledge' };

export interface EvalOptions {
  knownMemberTypes?: string[]; // "Tipo@schemaVersion" che questo client capisce
  knownRegistryTypes?: string[];
  knownHeaderVersions?: number[];
}

// ---------------------------------------------------------------- livello 1
export interface DeviceInfo {
  deviceId: Hash;
  userId: string;
  signPub: string;
  slot: number;
  role: 'principal' | 'simple';
  blocks: Ev[];
}
export interface Identity {
  devices: Map<Hash, DeviceInfo>;
  /** "active" | "excess" | "blocked" (I5): riguarda solo accesso al relay e wrap. */
  access(deviceId: Hash): 'active' | 'excess' | 'blocked' | 'unknown';
}

function rootAuthentic(e: Ev): boolean {
  const s = e.h.signer;
  return s.kind === 'root' && userIdOf(s.rootPub) === s.userId && e.id === eventIdOf(e.h) && verify(s.rootPub, e.id, e.sig);
}

export function evalIdentity(all: Iterable<Ev>): Identity {
  const devices = new Map<Hash, DeviceInfo>();
  const blocks: Ev[] = [];
  for (const e of all) {
    if (e.h.family !== 'identity') continue;
    if (!rootAuthentic(e)) continue;
    const s = e.h.signer as { kind: 'root'; userId: string };
    if (e.h.groupId !== s.userId) continue;
    if (e.h.type === 'AddDevice') {
      const p = e.h.payload ?? {};
      if (![1, 2, 3, 4].includes(p.slot)) continue;
      if (p.role !== 'principal' && p.role !== 'simple') continue;
      if (typeof p.signPub !== 'string' || !verify(p.signPub, H('enroll', p.signPub), p.pop)) continue;
      devices.set(e.id, { deviceId: e.id, userId: s.userId, signPub: p.signPub, slot: p.slot, role: p.role, blocks: [] });
    } else if (e.h.type === 'BlockDevice') {
      blocks.push(e);
    } // tipi d'identità sconosciuti: opachi, non bloccano nulla (E9)
  }
  for (const b of blocks) {
    const d = devices.get(b.h.refs[0]);
    if (d && d.userId === (b.h.signer as any).userId) d.blocks.push(b);
  }
  for (const d of devices.values()) d.blocks.sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    devices,
    access(id) {
      const d = devices.get(id);
      if (!d) return 'unknown';
      if (d.blocks.length) return 'blocked';
      let n = 0;
      for (const o of devices.values()) if (o.userId === d.userId && o.slot === d.slot && !o.blocks.length) n++;
      return n > 1 ? 'excess' : 'active';
    },
  };
}

// ---------------------------------------------------------------- risultato
export type Reason = 'a' | 'b' | 'c';
export type Status = 'discarded' | 'pending' | 'evaluated';

export interface EventView {
  id: Hash;
  status: Status;
  why?: string;
  user?: string;
  /** solo famiglia membri */
  baseValid?: boolean;
  invalidWhy?: string;
  opaque?: boolean;
  rawReasons?: Reason[];
  activeReasons?: Reason[];
  /** solo registro */
  registry?: 'link' | 'transparent' | 'null' | 'not-a-link' | 'note';
  effect?: boolean;
  /** solo Leave */
  leaveEffective?: boolean;
}

export interface Seat {
  memberId: string;
  holder: string | null;
  createdWithoutUser: boolean;
  firstAssign: Hash | null; // prima assegnazione efficace (F di §9.2)
}
export interface Interval {
  user: string;
  seat: string;
  start: number;
  end: number | null; // indice dell'anello che chiude (escluso)
  closures: Hash[];
}
export interface ExpenseView {
  id: Hash;
  versions: { id: Hash; excluded?: string }[];
  heads: Hash[];
  current: Hash | null;
  conflict: boolean;
  deleted: boolean;
}
export interface MessageView extends ExpenseView {
  text: string | null;
  contentMissing: boolean;
}
export interface RegistrationView {
  id: Hash;
  excluded?: string;
  voided: boolean;
  logical: Hash; // rappresentante del pagamento logico
}
export interface LogicalPaymentView {
  id: Hash;
  registrations: Hash[];
  counts: boolean;
  confirmed: boolean;
  from?: string;
  to?: string;
  amount?: string;
  currency?: string;
}

export interface GroupState {
  groupId: string;
  exists: boolean;
  owner?: string;
  events: Map<Hash, EventView>;
  path: Hash[]; // registro efficace, dal CreateGroup in avanti
  nullLinks: Hash[];
  registryForks: Hash[]; // anelli da cui partono più figli con azione
  seats: Map<string, Seat>;
  relays: string[];
  allowed: string[];
  intervals: Interval[];
  currentMembers: string[]; // utenti titolari di un posto che non hanno un Leave efficace
  balances: Record<string, Record<string, string>>;
  expenses: ExpenseView[];
  messages: MessageView[];
  registrations: RegistrationView[];
  payments: LogicalPaymentView[];
  possibleDuplicates: [Hash, Hash][];
  forkedDevices: Hash[]; // E4
  toUpdate: string[]; // 'group' | 'chat' | 'expenses'
  knownGaps: string[];
  heads: Hash[]; // teste del grafo valutato (per deps, E6)
  /** utilità */
  past(id: Hash): Set<Hash>;
  seatOfUserAt(user: string, authId: Hash): string | null;
  /** chi occupa i posti indicati, visto dal punto del registro `authId` (per compilare `seen` ed `expect`) */
  holdersAt(authId: Hash | null, ids: string[]): [string, string | null][];
  canonical(): string;
}

// ---------------------------------------------------------------- valutazione
export function evaluate(all: Iterable<Ev>, groupId: string, opts: EvalOptions = {}): GroupState {
  const knownMember = new Set(opts.knownMemberTypes ?? KNOWN_MEMBER_TYPES.map((t) => t + '@1'));
  const knownRegistry = new Set(opts.knownRegistryTypes ?? [...REGISTRY_LINK_TYPES, ...REGISTRY_NOTE_TYPES].map((t) => t + '@1'));
  const knownVersions = new Set(opts.knownHeaderVersions ?? KNOWN_HEADER_VERSIONS);
  const byId = new Map<Hash, Ev>();
  for (const e of all) byId.set(e.id, e);
  const ident = evalIdentity(byId.values());
  const views = new Map<Hash, EventView>();
  const toUpdate = new Set<string>();
  const knownGaps = new Set<string>();
  const tk = (e: Ev) => e.h.type + '@' + e.h.schemaVersion;

  const userOf = (e: Ev): string | undefined =>
    e.h.signer.kind === 'root' ? e.h.signer.userId : ident.devices.get(e.h.signer.deviceId)?.userId;

  // --- CreateGroup e appartenenza al gruppo
  let cg: Ev | undefined;
  for (const e of byId.values()) {
    if (e.h.family === 'registry' && e.h.type === 'CreateGroup' && e.h.groupId === null) {
      const u = userOf(e);
      if (u !== undefined && groupIdOf(u, e.id) === groupId) cg = e;
    }
  }
  const members: Ev[] = [];
  for (const e of byId.values()) if (e.h.family !== 'identity' && e.h.groupId === groupId) members.push(e);
  members.sort((a, b) => (a.id < b.id ? -1 : 1));
  const inGroup = (id: Hash) => {
    const e = byId.get(id);
    return !!e && (e === cg || (e.h.family !== 'identity' && e.h.groupId === groupId));
  };

  const empty = (): GroupState => ({
    groupId, exists: false, events: views, path: [], nullLinks: [], registryForks: [], seats: new Map(), relays: [], allowed: [],
    intervals: [], currentMembers: [], balances: {}, expenses: [], messages: [], registrations: [], payments: [],
    possibleDuplicates: [], forkedDevices: [], toUpdate: [], knownGaps: [], heads: [],
    past: () => new Set(), seatOfUserAt: () => null, holdersAt: (_a, ids) => ids.map((m) => [m, null]),
    canonical() { return canon({ exists: false, ev: [...views.values()].sort((a, b) => (a.id < b.id ? -1 : 1)) }); },
  });

  // --- livello 0: autenticità e forma (E2, E6, E8, C0)
  const sigOk = (e: Ev): boolean | 'unknown-device' => {
    if (e.id !== eventIdOf(e.h)) return false;
    if (e.erasable !== undefined && e.h.erasableHash !== H('erasable', e.erasable)) return false;
    if (e.h.signer.kind === 'root') return rootAuthentic(e);
    const d = ident.devices.get(e.h.signer.deviceId);
    if (!d) return 'unknown-device';
    return verify(d.signPub, e.id, e.sig);
  };
  const cgOk = (() => {
    if (!cg) return false;
    const s = sigOk(cg);
    if (s !== true) return false;
    const h = cg.h;
    if (h.auth !== null || h.deps.length || h.refs.length || h.prev !== undefined || h.seq !== undefined) return false;
    if (h.signer.kind === 'device' && ident.devices.get(h.signer.deviceId)!.role !== 'principal') return false;
    return true;
  })();
  if (!cg || !cgOk) {
    for (const e of members) views.set(e.id, { id: e.id, status: 'pending', why: 'gruppo non ancora noto' });
    return empty();
  }
  const owner = userOf(cg)!;
  views.set(cg.id, { id: cg.id, status: 'evaluated', user: owner });

  const selfState = new Map<Hash, Status>();
  const laterVersion: Ev[] = [];
  const entitled = (e: Ev): boolean => {
    if (e.h.signer.kind === 'root') return e.h.signer.userId === owner;
    const d = ident.devices.get(e.h.signer.deviceId);
    return !!d && d.userId === owner && d.role === 'principal';
  };
  for (const e of members) {
    const h = e.h;
    const set = (status: Status, why?: string) => {
      selfState.set(e.id, status);
      if (status !== 'evaluated') views.set(e.id, { id: e.id, status, why });
    };
    if (!knownVersions.has(h.v)) { laterVersion.push(e); set('pending', 'versione intestazione sconosciuta'); continue; }
    const s = sigOk(e);
    if (s === 'unknown-device') { set('pending', 'AddDevice non posseduto'); continue; }
    if (!s) { set('discarded', 'firma o hash errati'); continue; }
    if (h.auth === null) { set('discarded', 'auth nullo (C0)'); continue; }
    if (h.deps.length > 16 || h.refs.length > 16) { set('discarded', 'troppi deps/refs'); continue; }
    if (h.signer.kind === 'device') {
      if (!Number.isInteger(h.seq) || h.seq! < 0 || (h.seq === 0) !== (h.prev === null) || h.prev === undefined) { set('discarded', 'seq/prev malformati'); continue; }
      if (h.prev) {
        const p = byId.get(h.prev);
        if (p && !(p !== cg && p.h.signer.kind === 'device' && p.h.signer.deviceId === h.signer.deviceId && p.h.groupId === groupId && p.h.seq === h.seq! - 1)) { set('discarded', 'seq diverso da prev.seq+1 (E6)'); continue; }
      }
    } else if (h.seq !== undefined || h.prev !== undefined) { set('discarded', 'evento radice con seq/prev'); continue; }
    let bad = false;
    for (const c of [h.prev, h.auth, ...h.deps, ...h.refs]) if (c && byId.has(c) && !inGroup(c)) bad = true;
    if (bad) { set('discarded', 'cita un evento di un altro gruppo (C0)'); continue; }
    const a = byId.get(h.auth);
    if (a && a.h.family !== 'registry') { set('discarded', 'auth non punta al registro'); continue; }
    if (h.family === 'registry' && h.type === 'CreateGroup') { set('discarded', 'secondo CreateGroup (C0)'); continue; }
    if (h.family === 'registry' && !knownRegistry.has(tk(e)) && entitled(e)) { toUpdate.add('group'); set('pending', 'tipo di registro sconosciuto (E9)'); continue; }
    set('evaluated');
  }
  selfState.set(cg.id, 'evaluated');

  // --- completezza (E5, E7)
  const cites = (e: Ev): Hash[] => {
    const out: Hash[] = [];
    if (e.h.prev) out.push(e.h.prev);
    if (e.h.auth) out.push(e.h.auth);
    out.push(...e.h.deps, ...e.h.refs);
    return out;
  };
  const completeMemo = new Map<Hash, boolean>();
  const completeOpen = new Set<Hash>();
  // senza ricorsione: una catena di migliaia di eventi non deve esaurire la pila
  const complete = (start: Hash): boolean => {
    const stack: Hash[] = [start];
    while (stack.length) {
      const id = stack[stack.length - 1];
      if (completeMemo.get(id) !== undefined && !completeOpen.has(id)) { stack.pop(); continue; }
      const e = byId.get(id);
      if (!e || selfState.get(id) !== 'evaluated') { completeMemo.set(id, false); stack.pop(); continue; }
      completeOpen.add(id);
      completeMemo.set(id, false); // guardia (cicli impossibili con hash veri)
      let ok = true, wait = false;
      for (const c of cites(e)) {
        const m = completeMemo.get(c);
        if (m === undefined) { stack.push(c); wait = true; break; }
        if (!m) { ok = false; break; } // anche se "aperto" (ciclo): non completo
      }
      if (wait) continue;
      completeMemo.set(id, ok); completeOpen.delete(id); stack.pop();
    }
    return completeMemo.get(start)!;
  };
  const V: Ev[] = [];
  for (const e of [cg, ...members]) {
    if (complete(e.id)) V.push(e);
    else if (selfState.get(e.id) === 'evaluated') {
      views.set(e.id, { id: e.id, status: 'pending', why: 'mancano dati' });
      knownGaps.add('eventi in attesa');
    }
  }
  const inV = new Set(V.map((e) => e.id));
  const pastMemo = new Map<Hash, Set<Hash>>();
  const past = (id: Hash): Set<Hash> => {
    let s = pastMemo.get(id);
    if (s) return s;
    s = new Set<Hash>();
    pastMemo.set(id, s);
    const e = byId.get(id);
    if (e) for (const c of cites(e)) { s.add(c); for (const x of past(c)) s.add(x); }
    return s;
  };
  const inPast = (x: Hash, of: Hash) => past(of).has(x);
  const cited = new Set<Hash>();
  for (const e of V) for (const c of cites(e)) cited.add(c);
  const heads = V.filter((e) => !cited.has(e.id)).map((e) => e.id).sort();

  // --- I7: insieme accettato dei dispositivi bloccati
  const deviceOf = (e: Ev) => (e.h.signer.kind === 'device' ? e.h.signer.deviceId : undefined);
  const acceptedMemo = new Map<Hash, Set<Hash>>();
  const acceptedSet = (dev: Hash): Set<Hash> => {
    let acc = acceptedMemo.get(dev);
    if (acc) return acc;
    const d = ident.devices.get(dev)!;
    let result: Set<Hash> | null = null;
    for (const b of d.blocks) {
      const f = b.h.payload?.frontiers?.[groupId];
      if (f === undefined) continue;
      const s = new Set<Hash>();
      const fe = byId.get(f);
      if (!fe || !inV.has(f)) knownGaps.add('frontiera di blocco mancante');
      else if (fe !== cg && deviceOf(fe) === dev) {
        let cur: Ev | undefined = fe;
        while (cur) { s.add(cur.id); cur = cur.h.prev ? byId.get(cur.h.prev) : undefined; }
      }
      result = result === null ? s : new Set([...(result as Set<Hash>)].filter((x) => s.has(x)));
    }
    acc = result ?? new Set();
    acceptedMemo.set(dev, acc);
    return acc;
  };
  /** vero se l'evento è di un dispositivo bloccato, fuori dall'insieme accettato */
  const blockedOut = (e: Ev): boolean => {
    if (e === cg) return false;
    const dev = deviceOf(e);
    if (!dev) return false;
    const d = ident.devices.get(dev)!;
    return d.blocks.length > 0 && !acceptedSet(dev).has(e.id);
  };

  // --- livello 2: registro di controllo (C0-C10)
  const isLinkType = (e: Ev) => e.h.family === 'registry' && REGISTRY_LINK_TYPES.includes(e.h.type) && knownRegistry.has(tk(e));
  const isLink = (e: Ev) => e === cg || (isLinkType(e) && entitled(e));
  const acceptControl = new Set<Hash>();
  const annul = new Set<Hash>();
  for (const e of V) {
    if (e.h.family === 'registry' && REGISTRY_NOTE_TYPES.includes(e.h.type)) {
      const ok = e.h.signer.kind === 'root' && e.h.signer.userId === owner && e.h.refs.length === 1;
      views.set(e.id, { id: e.id, status: 'evaluated', user: userOf(e), registry: 'note', effect: ok });
      if (ok) (e.h.type === 'Annul' ? annul : acceptControl).add(e.h.refs[0]);
    }
  }
  // Annul vale "per sempre" (C5): un anello di un dispositivo bloccato, una volta annullato dalla radice,
  // non riprende azione nemmeno se un blocco successivo lo fa rientrare nella frontiera.
  const signerBlocked = (e: Ev) => { const dev = deviceOf(e); return !!dev && (ident.devices.get(dev)?.blocks.length ?? 0) > 0; };
  const hasAction = (e: Ev) => {
    if (e === cg) return true;
    if (annul.has(e.id) && signerBlocked(e)) return false;
    return !blockedOut(e) || acceptControl.has(e.id);
  };
  const links = V.filter(isLink);
  const effParent = (e: Ev): Ev | null => {
    let p = byId.get(e.h.auth!);
    while (p) {
      if (!isLink(p)) return null;
      if (hasAction(p)) return p;
      p = byId.get(p.h.auth!);
    }
    return null;
  };
  const children = new Map<Hash, Ev[]>();
  for (const l of links) {
    if (l === cg || !hasAction(l)) continue;
    const p = effParent(l);
    if (!p) continue;
    if (!children.has(p.id)) children.set(p.id, []);
    children.get(p.id)!.push(l);
  }
  const path: Ev[] = [cg];
  const registryForks: Hash[] = [];
  if (experiments.c3 === 'spec') {
    for (;;) {
      const kids = (children.get(path[path.length - 1].id) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1));
      if (!kids.length) break;
      if (kids.length > 1) registryForks.push(path[path.length - 1].id);
      path.push(kids[0]); // unico spareggio per hash del protocollo (C3)
    }
  } else {
    let cand: Ev[] = children.get(cg.id) ?? [];
    while (cand.length) {
      // concorrenti veri = candidati che non hanno nessun altro candidato nel proprio passato
      const minimal = cand.filter((c) => !cand.some((o) => o !== c && inPast(o.id, c.id))).sort((a, b) => (a.id < b.id ? -1 : 1));
      if (minimal.length > 1) registryForks.push(path[path.length - 1].id);
      const win = minimal[0];
      path.push(win);
      // chi conosceva il vincitore viene dopo di lui; chi non lo conosceva resta su un ramo nullo
      cand = [...(children.get(win.id) ?? []), ...cand.filter((c) => c !== win && inPast(win.id, c.id))];
    }
  }
  const pathIdx = new Map<Hash, number>();
  path.forEach((e, i) => pathIdx.set(e.id, i));
  const nullLinks: Hash[] = [];
  /** C7: ultimo antenato-o-uguale lungo auth che è un anello sul registro efficace */
  const anchor = (id: Hash | null): number => {
    if (experiments.c3 === 'knowledge' && id) {
      // Regola nuova: se il punto indicato non è sul registro efficace (anello trasparente, nullo o non-anello),
      // vale l'ULTIMO anello del registro efficace che quel punto conosceva (nel suo passato causale).
      // È ben definito perché ogni anello del registro efficace conosce tutti quelli che lo precedono.
      const direct = pathIdx.get(id);
      if (direct !== undefined) return direct;
      let best = 0;
      for (const x of past(id)) { const i = pathIdx.get(x); if (i !== undefined && i > best) best = i; }
      return best;
    }
    let e = id ? byId.get(id) : undefined;
    while (e) {
      const i = pathIdx.get(e.id);
      if (i !== undefined) return i;
      e = e.h.auth ? byId.get(e.h.auth) : undefined;
    }
    return 0;
  };

  // stato accumulato lungo il registro efficace
  type CState = { seats: Map<string, Seat>; relays: string[] };
  const states: CState[] = [];
  const intervals: Interval[] = [];
  const allowed = new Set<string>(['v:1']);
  const linkEffect = new Map<Hash, boolean>();
  {
    let seats = new Map<string, Seat>();
    let relays: string[] = [];
    const holderSeat = (u: string) => [...seats.values()].find((s) => s.holder === u);
    const open = (user: string, seat: string, i: number) => intervals.push({ user, seat, start: i, end: null, closures: [] });
    const close = (user: string, i: number, by: Hash) => {
      const iv = intervals.find((x) => x.user === user && x.end === null);
      if (iv) { iv.end = i; iv.closures.push(by); }
    };
    path.forEach((l, i) => {
      seats = new Map([...seats].map(([k, v]) => [k, { ...v }]));
      const p = l.h.payload ?? {};
      let eff = false;
      if (l === cg) {
        seats.set(String(p.memberId), { memberId: String(p.memberId), holder: owner, createdWithoutUser: false, firstAssign: cg.id });
        relays = Array.isArray(p.relays) ? p.relays.slice(0, 2) : [];
        for (const t of p.allowed ?? DEFAULT_ALLOWED) allowed.add(t);
        open(owner, String(p.memberId), 0);
        eff = true;
      } else if (l.h.type === 'AddMember' && typeof p.memberId === 'string') {
        const seat = seats.get(p.memberId);
        const u: string | null = typeof p.userId === 'string' ? p.userId : null;
        if (u !== null && holderSeat(u)) eff = false;
        else if (!seat) { seats.set(p.memberId, { memberId: p.memberId, holder: u, createdWithoutUser: u === null, firstAssign: u === null ? null : l.id }); eff = true; if (u) open(u, p.memberId, i); }
        else if (seat.holder === null && u !== null) { seat.holder = u; seat.firstAssign ??= l.id; eff = true; open(u, p.memberId, i); }
      } else if (l.h.type === 'RemoveMember' && typeof p.memberId === 'string') {
        const seat = seats.get(p.memberId);
        // 0.6: la decisione dice anche CHI si aspetta di trovare sul posto; se non è più lui, non fa nulla
        if (seat && seat.holder !== null && seat.holder !== owner && p.expect === seat.holder) { close(seat.holder, i, l.id); seat.holder = null; eff = true; }
      } else if (l.h.type === 'Rebind' && typeof p.memberId === 'string' && typeof p.userId === 'string') {
        const seat = seats.get(p.memberId);
        if (seat && seat.holder !== owner && !holderSeat(p.userId) && 'expect' in p && p.expect === seat.holder) {
          if (seat.holder !== null) close(seat.holder, i, l.id);
          seat.holder = p.userId; seat.firstAssign ??= l.id; eff = true; open(p.userId, p.memberId, i);
        }
      } else if (l.h.type === 'SetRelays' && Array.isArray(p.relays)) {
        const nw: string[] = p.relays;
        const shares = nw.some((r) => relays.includes(r));
        const removes = relays.some((r) => !nw.includes(r));
        if (nw.length >= 1 && nw.length <= 2 && shares && (!removes || l.h.signer.kind === 'root')) { relays = nw.slice(); eff = true; }
      } else if (l.h.type === 'SetAllowedTypes' && Array.isArray(p.add)) {
        for (const t of p.add) allowed.add(String(t)); // solo aggiunte: unione (C6)
        eff = true;
      }
      linkEffect.set(l.id, eff);
      states.push({ seats, relays: relays.slice() });
    });
  }
  const finalState = states[states.length - 1];
  for (const l of V) {
    if (l === cg || l.h.family !== 'registry' || REGISTRY_NOTE_TYPES.includes(l.h.type)) continue;
    let registry: EventView['registry'];
    if (!isLink(l)) registry = 'not-a-link';
    else if (pathIdx.has(l.id)) registry = 'link';
    else if (!hasAction(l)) registry = 'transparent';
    else { registry = 'null'; nullLinks.push(l.id); }
    views.set(l.id, { id: l.id, status: 'evaluated', user: userOf(l), registry, effect: registry === 'link' ? linkEffect.get(l.id) : false });
  }
  views.set(cg.id, { id: cg.id, status: 'evaluated', user: owner, registry: 'link', effect: true });

  // versioni d'intestazione sconosciute: scartate se non ammesse, in attesa se ammesse (E9)
  for (const e of laterVersion) {
    if (allowed.has('v:' + e.h.v)) { toUpdate.add('group'); views.set(e.id, { id: e.id, status: 'pending', why: 'versione ammessa ma sconosciuta: aggiornare' }); }
    else views.set(e.id, { id: e.id, status: 'discarded', why: 'versione intestazione non ammessa' });
  }

  // --- livello 3: membership (M1, M2)
  const intervalAt = (user: string, idx: number) => intervals.find((iv) => iv.user === user && iv.start <= idx && (iv.end === null || idx < iv.end));
  const seatOfUserAt = (user: string, authId: Hash): string | null => intervalAt(user, anchor(authId))?.seat ?? null;
  const memberEvents = V.filter((e) => e.h.family === 'members');
  const leaveEffective = new Set<Hash>();
  for (const e of memberEvents) {
    if (e.h.type !== 'Leave' || e.h.domain !== 'service') continue;
    const u = userOf(e)!;
    const iv = e.h.signer.kind === 'device' && u !== owner && !blockedOut(e) ? intervalAt(u, anchor(e.h.auth)) : undefined;
    if (iv) { iv.closures.push(e.id); leaveEffective.add(e.id); }
    views.set(e.id, { id: e.id, status: 'evaluated', user: u, leaveEffective: !!iv });
  }
  for (const iv of intervals) iv.closures.sort();
  const leftUsers = new Set<string>();
  for (const iv of intervals) if (iv.end === null && iv.closures.length) leftUsers.add(iv.user);
  const currentMembers = [...finalState.seats.values()].map((s) => s.holder).filter((u): u is string => !!u && !leftUsers.has(u)).sort();

  // --- livello 4: validità di base (K1), quarantena (K2), rilasci (K3, K4)
  const K: Ev[] = memberEvents.filter((e) => !(e.h.type === 'Leave' && e.h.domain === 'service'));
  const base = new Map<Hash, { ok: boolean; why?: string; opaque: boolean; user: string }>();
  const raw = new Map<Hash, Set<Reason>>();
  const ivOf = new Map<Hash, Interval | undefined>();
  for (const e of K) {
    const u = userOf(e)!;
    const opaque = !knownMember.has(tk(e));
    let why: string | undefined;
    const isAccept = e.h.type === 'Accept' && e.h.domain === 'service';
    if (e.h.signer.kind === 'root' && !isAccept) why = 'la radice non firma contenuti (§8.1)';
    else if (e.h.domain !== 'service' && !allowed.has(tk(e))) why = 'tipo non ammesso (K1)';
    else if (e.h.domain === 'service' && !SERVICE_TYPES.includes(e.h.type) && !allowed.has(tk(e))) why = 'tipo non ammesso (K1)';
    else if (u !== owner) {
      let found = false;
      for (const x of past(e.id)) {
        const xe = byId.get(x)!;
        if (xe.h.family === 'registry' && (xe.h.type === 'AddMember' || xe.h.type === 'Rebind') && xe.h.payload?.userId === u) { found = true; break; }
      }
      if (!found) why = 'da un non membro (K1)';
    }
    base.set(e.id, { ok: !why, why, opaque, user: u });
    const r = new Set<Reason>();
    if (!why && e.h.signer.kind === 'device') {
      if (blockedOut(e)) r.add('a');
      const idx = anchor(e.h.auth);
      const iv = intervalAt(u, idx);
      ivOf.set(e.id, iv);
      if (iv) { if (iv.closures.some((c) => !inPast(e.id, c))) r.add('b'); }
      else if (intervals.some((x) => x.user === u && x.end !== null && x.end <= idx)) r.add('b');
      else r.add('c');
    }
    raw.set(e.id, r);
  }
  const released = new Map<Hash, Set<Reason>>();
  for (const e of K) released.set(e.id, new Set());
  // testimoni (solo motivo b con auth dentro un intervallo)
  const clean = K.filter((e) => base.get(e.id)!.ok && raw.get(e.id)!.size === 0 && e.h.signer.kind === 'device');
  for (const x of K) {
    const iv = ivOf.get(x.id);
    if (!raw.get(x.id)!.has('b') || !iv) continue;
    const ux = base.get(x.id)!.user;
    for (const w of clean) {
      if (base.get(w.id)!.user === ux || !inPast(x.id, w.id)) continue;
      if (iv.closures.some((c) => inPast(c, w.id))) continue;
      released.get(x.id)!.add('b');
      break;
    }
  }
  const inQ = (id: Hash) => { const r = raw.get(id)!; const rel = released.get(id)!; for (const x of r) if (!rel.has(x)) return true; return false; };
  const accepts = K.filter((e) => e.h.type === 'Accept' && e.h.domain === 'service' && base.get(e.id)!.ok && !base.get(e.id)!.opaque && e.h.refs.length === 1);
  const acceptTargets = (a: Ev): Ev[] => {
    const t = byId.get(a.h.refs[0]);
    if (!t || !raw.has(t.id)) return [];
    if (a.h.payload?.mode !== 'upTo') return [t];
    const out: Ev[] = [];
    let cur: Ev | undefined = t;
    while (cur && raw.has(cur.id)) { out.push(cur); cur = cur.h.prev ? byId.get(cur.h.prev) : undefined; }
    return out;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const a of accepts) {
      const isRoot = a.h.signer.kind === 'root';
      if (!isRoot && inQ(a.id)) continue;
      const ua = base.get(a.id)!.user;
      for (const t of acceptTargets(a)) {
        const rel = released.get(t.id)!;
        const ut = base.get(t.id)!.user;
        const add = (r: Reason) => { if (raw.get(t.id)!.has(r) && !rel.has(r)) { rel.add(r); changed = true; } };
        if (ua === ut) { if (isRoot || deviceOf(a) !== deviceOf(t)) add('a'); }
        else if (!isRoot) { add('b'); add('c'); }
      }
    }
  }
  for (const e of K) {
    const b = base.get(e.id)!;
    const r = [...raw.get(e.id)!].sort() as Reason[];
    views.set(e.id, { id: e.id, status: 'evaluated', user: b.user, baseValid: b.ok, invalidWhy: b.why, opaque: b.opaque, rawReasons: r, activeReasons: r.filter((x) => !released.get(e.id)!.has(x)) });
    if (b.ok && b.opaque && !inQ(e.id) && (e.h.domain === 'service' ? !SERVICE_TYPES.includes(e.h.type) : true)) toUpdate.add(e.h.domain === 'chat' || e.h.domain === 'expenses' ? e.h.domain : 'group');
  }
  const usable = (e: Ev) => { const b = base.get(e.id); return !!b && b.ok && !b.opaque && !inQ(e.id); };
  const hadBC = (e: Ev) => raw.get(e.id)!.has('b') || raw.get(e.id)!.has('c');
  /** posto con cui l'autore può esercitare un ruolo (K3): nessuno se ha avuto b o c */
  const roleSeat = (e: Ev): string | null => (hadBC(e) || e.h.signer.kind !== 'device' ? null : seatOfUserAt(base.get(e.id)!.user, e.h.auth!));
  const seatExists = (m: unknown) => typeof m === 'string' && finalState.seats.has(m);
  /** chi occupa i posti indicati nel punto del registro a cui si aggancia `authId` */
  const holdersAt = (authId: Hash | null, ids: string[]): [string, string | null][] => {
    const cs = states[anchor(authId)];
    return [...new Set(ids)].sort().map((m) => [m, cs.seats.get(m)?.holder ?? null]);
  };
  /** 0.6, "impronta dei posti": la voce vale solo se i posti che nomina esistono, nel punto del registro
   *  a cui si aggancia, e sono occupati proprio da chi l'autore dichiara di aver visto (payload.seen). */
  const seatsCheck = (e: Ev, ids: string[]): string | undefined => {
    const cs = states[anchor(e.h.auth)];
    if (ids.some((m) => !cs.seats.has(m))) return 'non applicabile: posto inesistente';
    const seen = e.h.payload?.seen;
    if (!Array.isArray(seen) || canon(seen) !== canon(holdersAt(e.h.auth, ids))) return 'non applicabile: i posti sono cambiati';
    return undefined;
  };

  // E4: fork di dispositivo
  const forked = new Set<Hash>();
  {
    const seen = new Map<string, Hash>();
    for (const e of V) {
      const dev = deviceOf(e);
      if (!dev || e === cg || blockedOut(e)) continue;
      const k = dev + '|' + e.h.prev;
      if (seen.has(k)) forked.add(dev); else seen.set(k, e.id);
    }
  }

  // --- §9.1 versioni
  const parseAmount = (x: unknown): bigint | null => {
    if (typeof x !== 'string' || !/^(0|[1-9][0-9]*)$/.test(x)) return null;
    return BigInt(x);
  };
  const expenseSchema = (e: Ev): string | undefined => {
    if (e.h.type === 'ExpenseDeleted') return undefined;
    const p = e.h.payload ?? {};
    const total = parseAmount(p.total);
    if (total === null || total <= 0n || total > MAX_AMOUNT) return 'importo non valido';
    if (!(p.currency in CURRENCIES)) return 'valuta sconosciuta';
    if (!Array.isArray(p.shares) || p.shares.length > 64) return 'quote non valide';
    let sum = 0n;
    const seen = new Set<string>();
    for (const s of p.shares) {
      const a = parseAmount(s?.amount);
      if (a === null || typeof s.member !== 'string' || seen.has(s.member)) return 'quote non valide';
      seen.add(s.member); sum += a;
    }
    if (sum !== total) return 'le quote non sommano al totale';
    if (typeof p.payer !== 'string') return 'quote non valide';
    return seatsCheck(e, [p.payer, ...p.shares.map((s: any) => s.member)]);
  };
  type Obj = { root: Hash; versions: Ev[]; excl: Map<Hash, string | undefined> };
  const buildObjects = (types: string[], domain: string, schema: (e: Ev) => string | undefined, authorOnly: boolean) => {
    const evs = K.filter((e) => e.h.domain === domain && types.includes(e.h.type));
    const isV = new Set(evs.map((e) => e.id));
    const info = new Map<Hash, { root: Hash | null; excl?: string }>();
    const calc = (e: Ev): { root: Hash | null; excl?: string } => {
      const m = info.get(e.id);
      if (m) return m;
      let res: { root: Hash | null; excl?: string };
      const b = base.get(e.id)!;
      const own = !b.ok ? 'non valida: ' + b.why : b.opaque ? 'opaca' : inQ(e.id) ? 'in sospeso' : schema(e);
      if (e.h.type === types[0]) res = { root: e.id, excl: own ?? (e.h.refs.length ? 'una creazione non ha madri' : undefined) };
      else {
        const ms = e.h.refs.map((r) => (isV.has(r) ? calc(byId.get(r)!) : null));
        const roots = new Set(ms.map((x) => x?.root ?? null));
        const root = roots.size === 1 ? [...roots][0] : null;
        let excl = own;
        if (!excl && (!ms.length || ms.some((x) => x === null))) excl = 'nessuna madre valida';
        if (!excl && root === null) excl = 'madri di oggetti diversi';
        if (!excl && ms.some((x) => x!.excl)) excl = 'orfana: madre esclusa';
        if (!excl && authorOnly && base.get(root!)!.user !== b.user) excl = "non firmata dall'autore";
        res = { root, excl };
      }
      info.set(e.id, res);
      return res;
    };
    const objs = new Map<Hash, Obj>();
    const orphans: Ev[] = [];
    for (const e of evs) {
      const r = calc(e);
      if (r.root === null) { orphans.push(e); continue; }
      if (!objs.has(r.root)) objs.set(r.root, { root: r.root, versions: [], excl: new Map() });
      const o = objs.get(r.root)!;
      o.versions.push(e); o.excl.set(e.id, r.excl);
    }
    return [...objs.values()];
  };
  const resolve = (o: Obj) => {
    const live = o.versions.filter((v) => !o.excl.get(v.id));
    const liveIds = new Set(live.map((v) => v.id));
    const replaced = new Set<Hash>();
    for (const v of live) for (const r of v.h.refs) replaced.add(r);
    const headsV = live.filter((v) => !replaced.has(v.id)).map((v) => v.id).sort();
    const ancMemo = new Map<Hash, Set<Hash>>();
    const anc = (id: Hash): Set<Hash> => {
      let s = ancMemo.get(id);
      if (s) return s;
      s = new Set([id]);
      for (const r of byId.get(id)!.h.refs) if (liveIds.has(r)) for (const x of anc(r)) s.add(x);
      ancMemo.set(id, s);
      return s;
    };
    let cur = headsV;
    while (cur.length > 1) {
      let common = [...anc(cur[0])];
      for (const h of cur.slice(1)) common = common.filter((x) => anc(h).has(x));
      const maximal = common.filter((a) => !common.some((b) => b !== a && anc(b).has(a)));
      cur = maximal.sort();
    }
    return { heads: headsV, current: cur[0] ?? null, live };
  };

  const balances = new Map<string, Map<string, bigint>>();
  const addBal = (cur: string, member: string, delta: bigint) => {
    if (!balances.has(cur)) balances.set(cur, new Map());
    const m = balances.get(cur)!;
    m.set(member, (m.get(member) ?? 0n) + delta);
  };
  const expenses: ExpenseView[] = [];
  for (const o of buildObjects(EXPENSE_TYPES, 'expenses', expenseSchema, false)) {
    const r = resolve(o);
    const cur = r.current ? byId.get(r.current)! : null;
    const deleted = !!cur && cur.h.type === 'ExpenseDeleted';
    if (cur && !deleted) {
      const p = cur.h.payload;
      addBal(p.currency, p.payer, BigInt(p.total));
      for (const s of p.shares) addBal(p.currency, s.member, -BigInt(s.amount));
    }
    expenses.push({ id: o.root, versions: o.versions.map((v) => ({ id: v.id, excluded: o.excl.get(v.id) })).sort((a, b) => (a.id < b.id ? -1 : 1)), heads: r.heads, current: r.current, conflict: r.heads.length > 1, deleted });
  }
  const messages: MessageView[] = [];
  for (const o of buildObjects(MESSAGE_TYPES, 'chat', () => undefined, true)) {
    const r = resolve(o);
    const deleted = r.live.some((v) => v.h.type === 'MessageDeleted');
    const cur = r.current ? byId.get(r.current)! : null;
    const hasText = !!cur && cur.h.erasableHash !== undefined;
    messages.push({ id: o.root, versions: o.versions.map((v) => ({ id: v.id, excluded: o.excl.get(v.id) })).sort((a, b) => (a.id < b.id ? -1 : 1)), heads: r.heads, current: r.current, conflict: r.heads.length > 1, deleted, text: deleted || !cur ? null : cur.erasable ?? null, contentMissing: !deleted && hasText && cur!.erasable === undefined });
  }

  // --- §9.2 pagamenti
  const regs = K.filter((e) => e.h.domain === 'expenses' && e.h.type === 'PaymentRecorded');
  const regIds = new Set(regs.map((e) => e.id));
  const regExcl = new Map<Hash, string | undefined>();
  for (const r of regs) {
    const p = r.h.payload ?? {};
    const b = base.get(r.id)!;
    const amt = parseAmount(p.amount);
    let ex: string | undefined;
    if (!b.ok) ex = 'non valida: ' + b.why;
    else if (inQ(r.id)) ex = 'in sospeso';
    else if (amt === null || amt <= 0n || amt > MAX_AMOUNT || !(p.currency in CURRENCIES) || typeof p.from !== 'string' || typeof p.to !== 'string') ex = 'schema';
    else if (p.from === p.to) ex = 'da e a coincidono';
    else if (r.h.refs.length) ex = 'una registrazione non ha bersagli';
    else ex = seatsCheck(r, [p.from, p.to]);
    regExcl.set(r.id, ex);
  }
  const sameFields = (a: Ev, b: Ev) => ['from', 'to', 'amount', 'currency'].every((k) => a.h.payload?.[k] === b.h.payload?.[k]);
  /** regola dei posti mai assegnati (M3): l'atto vale se F non esiste o se l'atto sta nel passato di F */
  const neverHeldRule = (seatId: string, act: Ev): boolean => {
    const s = finalState.seats.get(seatId);
    if (!s || !s.createdWithoutUser) return false;
    return s.firstAssign === null || inPast(act.id, s.firstAssign);
  };
  const parent = new Map<Hash, Hash>();
  const find = (x: Hash): Hash => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; return r; };
  for (const r of regs) parent.set(r.id, r.id);
  const confirmedRegs = new Set<Hash>();
  const voided = new Set<Hash>();
  for (const e of K) {
    if (e.h.domain !== 'expenses' || !usable(e)) continue;
    if (e.h.type !== 'PaymentConfirmed' && e.h.type !== 'PaymentVoided') continue;
    const t = e.h.refs[0];
    if (!t || !regIds.has(t)) continue;
    const R = byId.get(t)!;
    const rp = R.h.payload ?? {};
    if (!seatExists(rp.from) || !seatExists(rp.to)) continue;
    const seat = roleSeat(e);
    if (e.h.type === 'PaymentConfirmed') {
      if (seat === null || seat !== rp.to) continue;
      confirmedRegs.add(t);
      const q = e.h.payload?.sameAs;
      if (typeof q === 'string' && e.h.refs.includes(q) && regIds.has(q) && q !== t && sameFields(R, byId.get(q)!)) {
        const a = find(t), b = find(q);
        if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
      }
    } else {
      const party = seat !== null && (seat === rp.from || seat === rp.to);
      const special = seat !== null && (neverHeldRule(rp.from, e) || neverHeldRule(rp.to, e));
      if (party || special) voided.add(t);
    }
  }
  const groups = new Map<Hash, Ev[]>();
  for (const r of regs) { const k = find(r.id); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); }
  const payments: LogicalPaymentView[] = [];
  const registrations: RegistrationView[] = regs.map((r) => ({ id: r.id, excluded: regExcl.get(r.id), voided: voided.has(r.id), logical: find(r.id) }));
  for (const [k, rs] of groups) {
    const liveRegs = rs.filter((r) => !regExcl.get(r.id) && !voided.has(r.id));
    const confirmed = rs.some((r) => confirmedRegs.has(r.id) || (!regExcl.get(r.id) && (roleSeat(r) === r.h.payload.to || neverHeldRule(r.h.payload.to, r))));
    const counts = liveRegs.length > 0 && confirmed;
    const p = (liveRegs[0] ?? rs[0]).h.payload ?? {};
    if (counts) { addBal(p.currency, p.from, BigInt(p.amount)); addBal(p.currency, p.to, -BigInt(p.amount)); }
    payments.push({ id: k, registrations: rs.map((r) => r.id).sort(), counts, confirmed, from: p.from, to: p.to, amount: p.amount, currency: p.currency });
  }
  payments.sort((a, b) => (a.id < b.id ? -1 : 1));
  const possibleDuplicates: [Hash, Hash][] = [];
  for (let i = 0; i < payments.length; i++) for (let j = i + 1; j < payments.length; j++) {
    const A = payments[i], B = payments[j];
    if (!A.counts || !B.counts || A.from !== B.from || A.to !== B.to || A.amount !== B.amount || A.currency !== B.currency) continue;
    const la = A.registrations.filter((r) => !regExcl.get(r) && !voided.has(r));
    const lb = B.registrations.filter((r) => !regExcl.get(r) && !voided.has(r));
    if (la.some((x) => lb.some((y) => !inPast(x, y) && !inPast(y, x)))) possibleDuplicates.push([A.id, B.id]);
  }

  const balOut: Record<string, Record<string, string>> = {};
  for (const [c, m] of [...balances].sort()) {
    balOut[c] = {};
    for (const [k, v] of [...m].sort()) balOut[c][k] = v.toString();
  }
  const st: GroupState = {
    groupId, exists: true, owner, events: views, path: path.map((e) => e.id), nullLinks: nullLinks.sort(), registryForks,
    seats: finalState.seats, relays: finalState.relays, allowed: [...allowed].sort(), intervals, currentMembers,
    balances: balOut, expenses: expenses.sort((a, b) => (a.id < b.id ? -1 : 1)), messages: messages.sort((a, b) => (a.id < b.id ? -1 : 1)),
    registrations: registrations.sort((a, b) => (a.id < b.id ? -1 : 1)), payments, possibleDuplicates,
    forkedDevices: [...forked].sort(), toUpdate: [...toUpdate].sort(), knownGaps: [...knownGaps].sort(), heads,
    past, seatOfUserAt, holdersAt,
    canonical() {
      return canon({
        ev: [...views.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
        path: st.path, nul: st.nullLinks, seats: [...st.seats.values()].sort((a, b) => (a.memberId < b.memberId ? -1 : 1)),
        relays: st.relays, allowed: st.allowed, iv: st.intervals, cur: st.currentMembers, bal: st.balances, exp: st.expenses,
        msg: st.messages, reg: st.registrations, pay: st.payments, dup: st.possibleDuplicates, fork: st.forkedDevices, upd: st.toUpdate,
      });
    },
  };
  return st;
}
