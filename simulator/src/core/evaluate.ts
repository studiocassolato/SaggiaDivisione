// Calcolo "da zero" dello stato di un gruppo: è il RIFERIMENTO (§17).
// Volutamente ingenuo: ogni chiamata ricalcola tutto dall'insieme degli eventi.
// Stesso insieme di eventi => stesso stato, qualunque sia l'ordine di arrivo.
import { eventIdOf, groupIdOf, userIdOf, verify } from './crypto.js';
import { H, canon } from './hash.js';
import { cleanCopy, mergeCopies } from './copies.js';
import type { Ev, Hash, Header } from './types.js';

export const MAX_AMOUNT = 10n ** 12n;
export const MAX_MEMBERS = 20; // posti con un titolare (C10)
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

/** Forma dell'intestazione (E2): un evento firmato ma con campi mancanti o del tipo sbagliato si scarta subito. */
const isStr = (x: unknown): x is string => typeof x === 'string';
/** identificativi di posti e utenti: testo non vuoto (red team R-11) */
const isName = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const isPosInt = (x: unknown) => Number.isInteger(x) && (x as number) >= 1;
/** Il minimo per poter anche solo guardare un oggetto ricevuto: un id e un'intestazione con chi firma. Il resto lo giudica wellFormed. */
export function shaped(e: unknown): e is Ev {
  const x = e as any;
  return x !== null && typeof x === 'object' && typeof x.id === 'string' && x.h !== null && typeof x.h === 'object' && x.h.signer !== null && typeof x.h.signer === 'object';
}

export function wellFormed(h: Header): boolean {
  if (h === null || typeof h !== 'object') return false;
  const s = h.signer as any;
  if (s === null || typeof s !== 'object') return false;
  if (s.kind === 'device' ? !isStr(s.deviceId) : s.kind === 'root' ? !isStr(s.userId) || !isStr(s.rootPub) : true) return false;
  return isPosInt(h.v) && isPosInt(h.schemaVersion) && isStr(h.family) && isStr(h.type) && (h.groupId === null || isStr(h.groupId))
    && (h.auth === null || isStr(h.auth)) && Array.isArray(h.deps) && h.deps.every(isStr) && Array.isArray(h.refs) && h.refs.every(isStr)
    && new Set(h.deps).size === h.deps.length && new Set(h.refs).size === h.refs.length // nessun hash ripetuto (E2)
    && (h.prev === undefined || h.prev === null || isStr(h.prev)) && (h.domain === undefined || isStr(h.domain))
    && (h.erasableHash === undefined || isStr(h.erasableHash));
}

function rootAuthentic(e: Ev): boolean {
  const s = e.h.signer;
  return s.kind === 'root' && userIdOf(s.rootPub) === s.userId && e.id === eventIdOf(e.h) && verify(s.rootPub, e.id, e.sig);
}

/**
 * Un evento d'identità che conta: AddDevice o BlockDevice nella forma giusta, firmato dalla radice del proprio utente.
 * Tutto il resto (firma sbagliata, tipo sconosciuto, schema nuovo) è opaco e il telefono non lo fa girare (audit TEL-01).
 */
export function identityKind(e: Ev): 'AddDevice' | 'BlockDevice' | null {
  if (!shaped(e) || !wellFormed(e.h) || e.h.family !== 'identity') return null;
  if (e.h.schemaVersion !== 1 || e.h.v !== 1) return null; // schema o intestazione sconosciuti: opachi, non aggiungono e non bloccano nulla (E9)
  // forma di un evento d'identità (I1): niente deps, auth, prev, seq, dominio; un AddDevice non cita nulla, un BlockDevice cita un solo dispositivo
  if (e.h.deps.length || e.h.auth !== null || e.h.prev !== undefined || e.h.seq !== undefined || e.h.domain !== undefined) return null;
  if (e.h.refs.length !== (e.h.type === 'BlockDevice' ? 1 : 0)) return null;
  if (!rootAuthentic(e)) return null;
  const s = e.h.signer as { kind: 'root'; userId: string };
  if (e.h.groupId !== s.userId) return null;
  if (e.h.type === 'AddDevice') {
    const p = e.h.payload ?? {};
    if (![1, 2, 3, 4].includes(p.slot)) return null;
    if (p.role !== 'principal' && p.role !== 'simple') return null;
    if (typeof p.signPub !== 'string' || !verify(p.signPub, H('enroll', p.signPub), p.pop)) return null;
    return 'AddDevice';
  }
  return e.h.type === 'BlockDevice' ? 'BlockDevice' : null; // tipi d'identità sconosciuti: opachi, non bloccano nulla (E9)
}

export function evalIdentity(all: Iterable<Ev>): Identity {
  const devices = new Map<Hash, DeviceInfo>();
  const blocks = new Map<Hash, Ev>();
  for (const e of all) {
    const k = identityKind(e);
    if (k === 'AddDevice') {
      const p = e.h.payload, s = e.h.signer as { kind: 'root'; userId: string };
      devices.set(e.id, { deviceId: e.id, userId: s.userId, signPub: p.signPub, slot: p.slot, role: p.role, blocks: [] });
    } else if (k === 'BlockDevice') blocks.set(e.id, e);
  }
  for (const b of blocks.values()) {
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
  /** versioni che non si riescono ad attribuire a nessun oggetto: non spariscono, sono elencate col motivo */
  orphans: { id: Hash; kind: string; why: string }[];
  toUpdate: string[]; // 'group' | 'chat' | 'expenses'
  knownGaps: string[];
  /** le lacune che possono nascondere un anello del registro: solo queste fermano la firma degli anelli (C3, E6) */
  registryGaps: string[];
  /** membri attuali i cui eventi incompleti potrebbero nascondere un anello: il proprietario può solo rimuoverli (C3) */
  registryGapAuthors: string[];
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
  // Una versione d'intestazione non ammessa si sa solo a registro calcolato; chi la cita va scartato a catena (E6),
  // non lasciato "in attesa" per sempre (red team RTC-10). Si rifà il calcolo con quegli eventi già scartati:
  // l'insieme cresce soltanto, quindi si ferma.
  const input = [...all];
  const refused = new Set<Hash>();
  for (;;) {
    const st = evaluateOnce(input, groupId, opts, refused);
    let grew = false;
    for (const v of st.events.values()) if (v.status === 'discarded' && v.why === 'versione intestazione non ammessa' && !refused.has(v.id)) { refused.add(v.id); grew = true; }
    if (!grew || ![...st.events.values()].some((v) => v.status === 'pending')) return st;
  }
}

function evaluateOnce(all: Iterable<Ev>, groupId: string, opts: EvalOptions, refused: Set<Hash>): GroupState {
  const knownMember = new Set(opts.knownMemberTypes ?? KNOWN_MEMBER_TYPES.map((t) => t + '@1'));
  const knownRegistry = new Set(opts.knownRegistryTypes ?? [...REGISTRY_LINK_TYPES, ...REGISTRY_NOTE_TYPES].map((t) => t + '@1'));
  const knownVersions = new Set(opts.knownHeaderVersions ?? KNOWN_HEADER_VERSIONS);
  // un oggetto senza nemmeno intestazione o firmatario non è un evento: si ignora (audit A-4.1.7). Così pure una copia
  // il cui identificativo non è l'hash della sua intestazione: non è quell'evento, e non deve poterne occupare il posto
  // (red team R-03: un falso con l'id di un evento non ancora arrivato faceva scartare chi lo citava).
  const input = [...all].filter((e) => shaped(e) && e.id === eventIdOf(e.h));
  const ident = evalIdentity(input);
  // più copie dello stesso evento: si tiene la più completa tra quelle autentiche, in qualunque ordine arrivino
  const copySigOk = (e: Ev): boolean | undefined => {
    const s = e.h.signer;
    if (s.kind === 'root') return userIdOf(s.rootPub) === s.userId && verify(s.rootPub, e.id, e.sig);
    const d = ident.devices.get(s.deviceId);
    return d ? verify(d.signPub, e.id, e.sig) : undefined;
  };
  const byId = new Map<Hash, Ev>();
  for (const e of input) {
    const old = byId.get(e.id);
    byId.set(e.id, old === undefined ? cleanCopy(e) : mergeCopies(old, e, copySigOk) ?? old);
  }
  const views = new Map<Hash, EventView>();
  const toUpdate = new Set<string>();
  const knownGaps = new Set<string>();
  const registryGaps = new Set<string>();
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
    possibleDuplicates: [], forkedDevices: [], orphans: [], toUpdate: [], knownGaps: members.length ? ['gruppo non ancora noto'] : [], registryGaps: members.length ? ['gruppo non ancora noto'] : [], registryGapAuthors: [], heads: [],
    past: () => new Set(), seatOfUserAt: () => null, holdersAt: (_a, ids) => ids.map((m) => [m, null]),
    canonical() { return canon({ exists: false, ev: [...views.values()].sort((a, b) => (a.id < b.id ? -1 : 1)) }); },
  });

  // --- livello 0: autenticità e forma (E2, E6, E8, C0)
  const sigOk = (e: Ev): boolean | 'unknown-device' => {
    if (e.id !== eventIdOf(e.h)) return false;
    if (e.h.signer.kind === 'root') return rootAuthentic(e);
    const d = ident.devices.get(e.h.signer.deviceId);
    if (!d) return 'unknown-device';
    return verify(d.signPub, e.id, e.sig);
  };
  const cgOk = (() => {
    if (!cg || !wellFormed(cg.h)) return false;
    const s = sigOk(cg);
    if (s !== true) return false;
    const h = cg.h;
    if (h.auth !== null || h.deps.length || h.refs.length || h.prev !== undefined || h.seq !== undefined) return false;
    if (h.signer.kind === 'device' && ident.devices.get(h.signer.deviceId)!.role !== 'principal') return false;
    // contenuto ben fatto (C0): posto del proprietario come testo; relay e tipi ammessi, se ci sono, elenchi di testi
    const p = h.payload;
    const strList = (x: unknown) => Array.isArray(x) && x.every(isStr) && new Set(x).size === x.length;
    if (h.v !== 1 || h.schemaVersion !== 1 || h.domain !== undefined) return false; // atto di nascita di una versione che non conosco: il gruppo per me non è ancora noto (E9)
    // i relay ci sono sempre, da 1 a 2: un gruppo senza relay non potrebbe mai riceverne uno (C8 vuole un relay in comune)
    if (p === null || typeof p !== 'object' || !isName(p.memberId) || !strList(p.relays) || p.relays.length < 1 || p.relays.length > 2 || (p.allowed !== undefined && !strList(p.allowed))) return false;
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
  /** review B7-01: un tipo di registro sconosciuto firmato da un telefono principale bloccato, fuori dal suo insieme
   *  accettato (I7) e non ripreso con AcceptControl, è un anello senza azione: non mette in pausa nessuno.
   *  Si decide dalle sole intestazioni: catena `prev` dalla frontiera di ogni blocco che cita il gruppo. */
  // solo una nota vera della radice del proprietario (firma che verifica, un solo bersaglio). Una copia con firma
  // inventata non deve riaccendere la pausa (attacco K-03)
  const rootNoteOn = (e: Ev, x: Ev, type: string) => x.h.type === type && x.h.family === 'registry' && x.h.signer.kind === 'root' && x.h.signer.userId === owner && x.h.refs.length === 1 && x.h.refs[0] === e.id && rootAuthentic(x);
  /** un anello annullato dalla radice non ha mai conseguenze, nemmeno "da aggiornare": Annul prevale sempre (C2, verifica NUOVO-07) */
  const rootAnnulled = (e: Ev) => members.some((x) => rootNoteOn(e, x, 'Annul'));
  const thiefRegistry = (e: Ev): boolean => {
    if (e.h.signer.kind !== 'device') return false;
    const dev = e.h.signer.deviceId;
    const d = ident.devices.get(dev);
    if (!d || !d.blocks.length) return false;
    // e mai se la radice lo ha anche annullato: Annul prevale sempre (C2)
    const rootNote = (x: Ev, type: string) => rootNoteOn(e, x, type);
    const taken = members.some((x) => rootNote(x, 'AcceptControl')) && !members.some((x) => rootNote(x, 'Annul'));
    if (taken) return false;
    let inside: boolean | null = null;
    for (const b of d.blocks) {
      const f = b.h.payload?.frontiers?.[groupId];
      if (f === undefined) continue;
      let ok = false;
      let cur = typeof f === 'string' ? byId.get(f) : undefined;
      if (cur && cur !== cg && cur.h.signer?.kind === 'device' && cur.h.signer.deviceId === dev) {
        for (let n = 0; cur && n < 1_000_000; n++) { if (cur.id === e.id) { ok = true; break; } cur = typeof cur.h.prev === 'string' ? byId.get(cur.h.prev) : undefined; }
      }
      inside = inside === null ? ok : inside && ok;
    }
    return !inside;
  };
  for (const e of members) {
    const h = e.h;
    const set = (status: Status, why?: string) => {
      selfState.set(e.id, status);
      if (status !== 'evaluated') views.set(e.id, { id: e.id, status, why });
    };
    if (!wellFormed(h)) { set('discarded', 'intestazione malformata (E2)'); continue; }
    if (refused.has(e.id)) { set('discarded', 'versione intestazione non ammessa'); continue; }
    if (!knownVersions.has(h.v)) { laterVersion.push(e); set('pending', 'versione intestazione sconosciuta'); continue; }
    if (h.family !== 'registry' && h.family !== 'members') { set('discarded', 'famiglia sconosciuta (E2)'); continue; }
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
    if (h.family === 'registry' && !knownRegistry.has(tk(e)) && entitled(e) && !thiefRegistry(e) && !rootAnnulled(e)) { toUpdate.add('group'); set('pending', 'tipo di registro sconosciuto (E9)'); continue; }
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
  // chi cita un evento posseduto e scartato si scarta a sua volta (E6: si citano solo eventi valutati). Altrimenti
  // resterebbe "in attesa" per sempre, e una lacuna che non si chiude mai ferma la firma degli anelli (red team R-05).
  {
    const citers = new Map<Hash, Hash[]>();
    for (const e of members) if (selfState.get(e.id) === 'evaluated') for (const c of cites(e)) {
      if (!citers.has(c)) citers.set(c, []);
      citers.get(c)!.push(e.id);
    }
    const work = members.filter((e) => selfState.get(e.id) === 'discarded').map((e) => e.id);
    while (work.length) {
      const d = work.pop()!;
      for (const x of citers.get(d) ?? []) {
        if (selfState.get(x) !== 'evaluated') continue;
        selfState.set(x, 'discarded');
        views.set(x, { id: x, status: 'discarded', why: 'cita un evento scartato (E6)' });
        work.push(x);
      }
    }
  }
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
  const gapCands: Ev[] = [];
  for (const e of [cg, ...members]) {
    if (complete(e.id)) V.push(e);
    else if (selfState.get(e.id) === 'evaluated') {
      views.set(e.id, { id: e.id, status: 'pending', why: 'mancano dati' });
      knownGaps.add('eventi in attesa');
      // è una lacuna del registro solo se manca un evento del registro o qualcosa sotto il suo `auth`: un contenuto
      // che cita un hash inesistente non può nascondere un anello (review V7-01, red team R-05)
      if (e.h.family === 'registry' || (e.h.auth && !complete(e.h.auth))) gapCands.push(e);
    }
  }
  const inV = new Set(V.map((e) => e.id));
  const pastMemo = new Map<Hash, Set<Hash>>();
  // senza ricorsione, come `complete`: prima i citati, poi chi li cita
  const past = (start: Hash): Set<Hash> => {
    const done = pastMemo.get(start);
    if (done) return done;
    const open = new Set<Hash>();
    const stack: Hash[] = [start];
    while (stack.length) {
      const id = stack[stack.length - 1];
      if (pastMemo.has(id)) { stack.pop(); continue; }
      const cs = byId.has(id) ? cites(byId.get(id)!) : [];
      if (!open.has(id)) {
        open.add(id);
        let wait = false;
        for (const c of cs) if (!pastMemo.has(c) && !open.has(c)) { stack.push(c); wait = true; }
        if (wait) continue;
      }
      const s = new Set<Hash>();
      for (const c of cs) { s.add(c); const pc = pastMemo.get(c); if (pc) for (const x of pc) s.add(x); }
      pastMemo.set(id, s); stack.pop();
    }
    return pastMemo.get(start)!;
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
      if (!fe || !inV.has(f)) {
        knownGaps.add('frontiera di blocco mancante');
        if (d.userId === owner) registryGaps.add('frontiera di blocco mancante'); // solo i telefoni del proprietario firmano anelli
      }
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
  // Un tipo di registro sconosciuto firmato da chi può scrivere anelli arriva qui solo se è del ladro (B7-01): è un
  // anello senza azione, quindi trasparente (E9, C3), non "un evento che non è un anello" (red team RTC-09)
  const isLinkType = (e: Ev) => e.h.family === 'registry' && !REGISTRY_NOTE_TYPES.includes(e.h.type)
    && (knownRegistry.has(tk(e)) ? REGISTRY_LINK_TYPES.includes(e.h.type) : e.h.type !== 'CreateGroup');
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

  /** C7 per un evento: il punto del registro che indica (auth), se è sul registro efficace; altrimenti
   *  l'ultimo anello del registro efficace che L'EVENTO conosceva (nel passato causale dell'evento stesso,
   *  non solo in quello del suo auth). */
  const anchorOf = (e: Ev): number => {
    if (experiments.c3 !== 'knowledge') return anchor(e.h.auth);
    const direct = e.h.auth ? pathIdx.get(e.h.auth) : undefined;
    if (direct !== undefined) return direct;
    let best = 0;
    for (const x of past(e.id)) { const i = pathIdx.get(x); if (i !== undefined && i > best) best = i; }
    return best;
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
    const held = () => [...seats.values()].filter((s) => s.holder !== null).length;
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
      } else if (l.h.type === 'AddMember' && isName(p.memberId) && (p.userId === undefined || p.userId === null || isName(p.userId))) {
        const seat = seats.get(p.memberId);
        const u: string | null = isName(p.userId) ? p.userId : null;
        if (u !== null && (holderSeat(u) || held() >= MAX_MEMBERS)) eff = false;
        else if (!seat) { seats.set(p.memberId, { memberId: p.memberId, holder: u, createdWithoutUser: u === null, firstAssign: u === null ? null : l.id }); eff = true; if (u) open(u, p.memberId, i); }
        else if (seat.holder === null && u !== null) { seat.holder = u; seat.firstAssign ??= l.id; eff = true; open(u, p.memberId, i); }
      } else if (l.h.type === 'RemoveMember' && typeof p.memberId === 'string') {
        const seat = seats.get(p.memberId);
        // 0.6: la decisione dice anche CHI si aspetta di trovare sul posto; se non è più lui, non fa nulla
        if (seat && seat.holder !== null && seat.holder !== owner && p.expect === seat.holder) { close(seat.holder, i, l.id); seat.holder = null; eff = true; }
      } else if (l.h.type === 'Rebind' && isName(p.memberId) && isName(p.userId)) {
        const seat = seats.get(p.memberId);
        if (seat && seat.holder !== owner && !holderSeat(p.userId) && 'expect' in p && p.expect === seat.holder && (seat.holder !== null || held() < MAX_MEMBERS)) {
          if (seat.holder !== null) close(seat.holder, i, l.id);
          seat.holder = p.userId; seat.firstAssign ??= l.id; eff = true; open(p.userId, p.memberId, i);
        }
      } else if (l.h.type === 'SetRelays' && Array.isArray(p.relays) && p.relays.every(isStr) && new Set(p.relays).size === p.relays.length) {
        const nw: string[] = p.relays;
        const shares = nw.some((r) => relays.includes(r));
        const removes = relays.some((r) => !nw.includes(r));
        if (nw.length >= 1 && nw.length <= 2 && shares && (!removes || l.h.signer.kind === 'root')) { relays = nw.slice(); eff = true; }
      } else if (l.h.type === 'SetAllowedTypes' && Array.isArray(p.add) && p.add.every(isStr)) {
        for (const t of p.add) allowed.add(t); // solo aggiunte: unione (C6); un elenco con qualcosa che non è un testo non ha effetto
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
    // un Leave con uno schema che questo client non conosce non ha effetto; se il proprietario l'ha ammesso, il client è da aggiornare (E9)
    const known = knownMember.has(tk(e));
    const could = e.h.signer.kind === 'device' && u !== owner && !blockedOut(e) ? intervalAt(u, anchorOf(e)) : undefined;
    // "da aggiornare" solo se quel Leave, letto, potrebbe avere effetto: un estraneo, un ex membro o un telefono
    // bloccato non devono poter mettere in pausa il gruppo (red team R-07, E9)
    if (!known && allowed.has(tk(e)) && could) toUpdate.add('group');
    // un'uscita chiude il soggiorno in cui cade, a meno che conosca già l'anello che lo termina: un Leave firmato
    // DOPO la rimozione, agganciato al vecchio soggiorno, non chiude nulla (red team RTC-04). Un Leave contemporaneo
    // alla rimozione invece chiude: altrimenti chi esce e intanto viene rimosso potrebbe continuare a scrivere spese
    // valide dopo la propria uscita (storie piccole, P-01). Tanto un Leave pesa solo sulle voci che lo conoscono (K2b).
    const iv = known && could && (could.end === null || !inPast(path[could.end].id, e.id)) ? could : undefined;
    if (iv) { iv.closures.push(e.id); leaveEffective.add(e.id); }
    views.set(e.id, { id: e.id, status: 'evaluated', user: u, leaveEffective: !!iv });
  }
  for (const iv of intervals) iv.closures.sort();
  // una frontiera che indica un evento che non possiedo è una lacuna da dichiarare subito, anche se di quel
  // dispositivo non ho (ancora) nessun altro evento. Solo per chi ha, o ha avuto, un posto nel gruppo (e per il
  // proprietario): il blocco di un estraneo non deve poter cambiare nulla.
  {
    const concerned = new Set<string>(intervals.map((iv) => iv.user));
    if (owner) concerned.add(owner);
    for (const d of ident.devices.values()) if (d.blocks.length && concerned.has(d.userId)) acceptedSet(d.deviceId);
  }
  // Lacune del registro (C3), decise solo dopo aver saputo chi firma (red team RTC-03). Un evento del registro in
  // attesa conta solo se l'ha firmato chi può scrivere anelli. Un evento con `auth` incompleto conta se è del
  // proprietario; se è di un membro attuale, ferma le decisioni ma non la rimozione di quel membro
  // (registryGapAuthors); se è di chi non ha più un posto, o di un telefono bloccato fuori frontiera, non conta.
  const registryGapAuthors = new Set<string>();
  // ciò che manca davvero sotto un evento, senza passare da eventi di telefoni bloccati fuori frontiera: quelli non
  // avranno mai azione, quindi ciò che manca sotto di loro non può nascondere un anello (I7, verifica NUOVO-04)
  const missingBelow = (start: Ev): boolean => {
    const seen = new Set<Hash>();
    const stack: Hash[] = [...cites(start)];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const x = byId.get(id);
      if (!x) return true;
      if (complete(id) || blockedOut(x)) continue;
      stack.push(...cites(x));
    }
    return false;
  };
  for (const e of gapCands) {
    // un anello in attesa firmato da un telefono bloccato fuori frontiera non conta, e nemmeno uno (per esempio un
    // Annul del proprietario) che aspetta solo eventi di un telefono così (I7, verifica NUOVO-04)
    if (e.h.family === 'registry') { if (entitled(e) && !blockedOut(e) && missingBelow(e)) registryGaps.add('anelli del registro in attesa'); continue; }
    const u = userOf(e);
    if (!u || blockedOut(e)) continue;
    if (u === owner) registryGaps.add('anelli del registro in attesa');
    else if ([...finalState.seats.values()].some((x) => x.holder === u)) registryGapAuthors.add(u);
  }
  const leftUsers = new Set<string>();
  for (const iv of intervals) if (iv.end === null && iv.closures.length) leftUsers.add(iv.user);
  const currentMembers = [...finalState.seats.values()].map((s) => s.holder).filter((u): u is string => !!u && !leftUsers.has(u)).sort();

  // --- livello 4: validità di base (K1), quarantena (K2), rilasci (K3, K4)
  const K: Ev[] = memberEvents.filter((e) => !(e.h.type === 'Leave' && e.h.domain === 'service'));
  const base = new Map<Hash, { ok: boolean; why?: string; opaque: boolean; user: string }>();
  const raw = new Map<Hash, Set<Reason>>();
  const ivOf = new Map<Hash, Interval | undefined>();
  /** i tipi di servizio sono sempre ammessi solo nello schema 1; gli altri schemi li ammette il proprietario */
  const isBaseService = (e: Ev) => SERVICE_TYPES.includes(e.h.type) && e.h.schemaVersion === 1;
  for (const e of K) {
    const u = userOf(e)!;
    const opaque = !knownMember.has(tk(e));
    let why: string | undefined;
    const isAccept = e.h.type === 'Accept' && e.h.domain === 'service';
    const wantDomain = SERVICE_TYPES.includes(e.h.type) ? 'service' : MESSAGE_TYPES.includes(e.h.type) ? 'chat' : EXPENSE_TYPES.includes(e.h.type) || PAYMENT_TYPES.includes(e.h.type) ? 'expenses' : undefined;
    if (e.h.signer.kind === 'root' && !isAccept) why = 'la radice non firma contenuti (§8.1)';
    else if (!opaque && wantDomain !== undefined && e.h.domain !== wantDomain) why = 'dominio diverso da quello del tipo (E9)'; // review P-08, RTC-31
    else if (e.h.domain !== 'service' && !allowed.has(tk(e))) why = 'tipo non ammesso (K1)';
    else if (e.h.domain === 'service' && !isBaseService(e) && !allowed.has(tk(e))) why = 'tipo non ammesso (K1)';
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
      const idx = anchorOf(e);
      const iv = intervalAt(u, idx);
      ivOf.set(e.id, iv);
      // una rimozione o un cambio titolare colpiscono ciò che la decisione non conosceva; un'uscita colpisce solo ciò che
      // l'autore ha scritto DOPO averla firmata (chi esce non ritira così i propri atti passati, red team RTC-04)
      if (iv) { if (iv.closures.some((c) => (leaveEffective.has(c) ? c !== e.id && inPast(c, e.id) : !inPast(e.id, c)))) r.add('b'); }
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
    if (!t || !inV.has(t.id) || t === cg) return [];
    const upTo = a.h.payload?.mode === 'upTo' && t.h.signer.kind === 'device' && userOf(a) === userOf(t);
    if (!upTo) return raw.has(t.id) ? [t] : [];
    // "fino a qui" vale solo tra dispositivi dello stesso utente (motivo a); un altro utente rilascia una voce alla volta
    // Si risale tutta la catena del dispositivo: decisioni del registro e Leave che stanno in mezzo non sono
    // "voci in sospeso" ma non interrompono la risalita.
    const out: Ev[] = [];
    let cur: Ev | undefined = t;
    while (cur && cur !== cg && inV.has(cur.id)) { if (raw.has(cur.id)) out.push(cur); cur = cur.h.prev ? byId.get(cur.h.prev) : undefined; }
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
    if (b.ok && b.opaque && !inQ(e.id) && (e.h.domain === 'service' ? !isBaseService(e) : true)) toUpdate.add(e.h.domain === 'chat' || e.h.domain === 'expenses' ? e.h.domain : 'group');
  }
  const usable = (e: Ev) => { const b = base.get(e.id); return !!b && b.ok && !b.opaque && !inQ(e.id); };
  const hadBC = (e: Ev) => raw.get(e.id)!.has('b') || raw.get(e.id)!.has('c');
  /** posto con cui l'autore può esercitare un ruolo (K3): nessuno se ha avuto b o c */
  const roleSeat = (e: Ev): string | null => (hadBC(e) || e.h.signer.kind !== 'device' ? null : intervalAt(base.get(e.id)!.user, anchorOf(e))?.seat ?? null);
  const seatExists = (m: unknown) => typeof m === 'string' && finalState.seats.has(m);
  /** chi occupa i posti indicati nel punto del registro a cui si aggancia `authId` */
  const holdersAt = (authId: Hash | null, ids: string[]): [string, string | null][] => {
    const cs = states[anchor(authId)];
    return [...new Set(ids)].sort().map((m) => [m, cs.seats.get(m)?.holder ?? null]);
  };
  /** 0.6, "impronta dei posti": la voce vale solo se i posti che nomina esistono, nel punto del registro
   *  a cui si aggancia, e sono occupati proprio da chi l'autore dichiara di aver visto (payload.seen). */
  const seatsCheck = (e: Ev, ids: string[]): string | undefined => {
    const cs = states[anchorOf(e)];
    if (ids.some((m) => !cs.seats.has(m))) return 'non applicabile: posto inesistente';
    const seen = e.h.payload?.seen;
    const now = [...new Set(ids)].sort().map((m) => [m, cs.seats.get(m)?.holder ?? null]);
    if (!Array.isArray(seen) || canon(seen) !== canon(now)) return 'non applicabile: i posti sono cambiati';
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
  const isCurrency = (c: unknown): c is string => typeof c === 'string' && Object.hasOwn(CURRENCIES, c);
  const expenseSchema = (e: Ev): string | undefined => {
    if (e.h.type === 'ExpenseDeleted') return undefined;
    const p = e.h.payload ?? {};
    const total = parseAmount(p.total);
    if (total === null || total <= 0n || total > MAX_AMOUNT) return 'importo non valido';
    if (!isCurrency(p.currency)) return 'valuta sconosciuta';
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
  const orphans: { id: Hash; kind: string; why: string }[] = [];
  type Obj = { root: Hash; versions: Ev[]; excl: Map<Hash, string | undefined> };
  const buildObjects = (types: string[], domain: string, schema: (e: Ev) => string | undefined, authorOnly: boolean) => {
    const evs = K.filter((e) => e.h.domain === domain && types.includes(e.h.type));
    const isV = new Set(evs.map((e) => e.id));
    const info = new Map<Hash, { root: Hash | null; excl?: string }>();
    // senza ricorsione, come `complete` e `past`: una catena lunghissima di modifiche non deve esaurire la pila (audit A-2.5E)
    const calc = (start: Ev): { root: Hash | null; excl?: string } => {
      const stack: Ev[] = [start];
      while (stack.length) {
        const x = stack[stack.length - 1];
        if (info.has(x.id)) { stack.pop(); continue; }
        const todo = x.h.type === types[0] ? [] : x.h.refs.filter((r) => isV.has(r) && !info.has(r));
        if (todo.length) { for (const r of todo) stack.push(byId.get(r)!); continue; }
        calc1(x); stack.pop();
      }
      return info.get(start.id)!;
    };
    const calc1 = (e: Ev): { root: Hash | null; excl?: string } => {
      let res: { root: Hash | null; excl?: string };
      const b = base.get(e.id)!;
      // prima i controlli definitivi, "in sospeso" per ultimo: una versione che non potrà mai valere non deve
      // sembrare rilasciabile con un Accept (red team R-01)
      const own = !b.ok ? 'non valida: ' + b.why : b.opaque ? 'opaca' : schema(e);
      if (e.h.type === types[0]) res = { root: e.id, excl: own ?? (e.h.refs.length ? 'una creazione non ha madri' : inQ(e.id) ? 'in sospeso' : undefined) };
      else {
        const ms = e.h.refs.map((r) => (isV.has(r) ? info.get(r)! : null));
        const roots = new Set(ms.map((x) => x?.root ?? null));
        const root = roots.size === 1 ? [...roots][0] : null;
        let excl = own;
        if (!excl && (!ms.length || ms.some((x) => x === null))) excl = 'nessuna madre valida';
        if (!excl && root === null) excl = 'madri di oggetti diversi';
        if (!excl && ms.some((x) => x!.excl)) excl = 'orfana: madre esclusa';
        if (!excl && authorOnly && base.get(root!)!.user !== b.user) excl = "non firmata dall'autore";
        if (!excl && inQ(e.id)) excl = 'in sospeso';
        res = { root, excl };
      }
      info.set(e.id, res);
      return res;
    };
    const objs = new Map<Hash, Obj>();
    for (const e of evs) {
      const r = calc(e);
      if (r.root === null) { orphans.push({ id: e.id, kind: domain, why: r.excl ?? 'nessuna madre valida' }); continue; }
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
    const anc = (start: Hash): Set<Hash> => { // senza ricorsione: una spesa con migliaia di versioni non esaurisce la pila
      const stack: Hash[] = [start];
      while (stack.length) {
        const id = stack[stack.length - 1];
        if (ancMemo.has(id)) { stack.pop(); continue; }
        const ms = byId.get(id)!.h.refs.filter((r) => liveIds.has(r));
        const todo = ms.filter((r) => !ancMemo.has(r));
        if (todo.length) { stack.push(...todo); continue; }
        const s = new Set([id]);
        for (const r of ms) for (const x of ancMemo.get(r)!) s.add(x);
        ancMemo.set(id, s); stack.pop();
      }
      return ancMemo.get(start)!;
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
    else if (b.opaque) ex = 'opaca';
    else if (amt === null || amt <= 0n || amt > MAX_AMOUNT || !isCurrency(p.currency) || typeof p.from !== 'string' || typeof p.to !== 'string') ex = 'schema';
    else if (p.from === p.to) ex = 'da e a coincidono';
    else if (r.h.refs.length) ex = 'una registrazione non ha bersagli';
    else ex = seatsCheck(r, [p.from, p.to]) ?? (inQ(r.id) ? 'in sospeso' : undefined); // "in sospeso" per ultimo (R-01)
    regExcl.set(r.id, ex);
  }
  // "stesso pagamento": stessi dati E stessa impronta dei posti (le stesse persone ai due capi). Così dopo un cambio di
  // titolare nessuno può fondere un pagamento ricevuto da lui con uno ricevuto da chi occupava il posto prima.
  // "Persona" di un capo del pagamento: quella dell'impronta; se allora il posto era vuoto, il PRIMO titolare assegnato
  // dopo il punto del registro della registrazione (red team RTC-05: non chiunque occuperà mai quel posto).
  const personOf = (R: Ev, m: string): string | null => {
    const seen = R.h.payload?.seen;
    const x = Array.isArray(seen) ? seen.find((y: unknown) => Array.isArray(y) && y[0] === m) : undefined;
    if (!x) return null;
    if (x[1] !== null) return typeof x[1] === 'string' ? x[1] : null;
    for (let i = anchorOf(R) + 1; i < states.length; i++) { const h = states[i].seats.get(m)?.holder; if (h) return h; }
    return null;
  };
  const sameFields = (a: Ev, b: Ev) => ['from', 'to', 'amount', 'currency'].every((k) => a.h.payload?.[k] === b.h.payload?.[k])
    && (['from', 'to'] as const).every((k) => personOf(a, a.h.payload[k]) === personOf(b, b.h.payload[k]));
  /** regola dei posti mai assegnati (M3): l'atto vale se F non esiste o se l'atto sta nel passato di F */
  const neverHeldRule = (seatId: string, act: Ev): boolean => {
    const s = finalState.seats.get(seatId);
    if (!s || !s.createdWithoutUser) return false;
    return s.firstAssign === null || inPast(act.id, s.firstAssign);
  };
  const parent = new Map<Hash, Hash>();
  const find = (x: Hash): Hash => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; return r; };
  for (const r of regs) parent.set(r.id, r.id);
  /** una registrazione che non è mai stata valida (non applicabile, malformata, opaca...) è come se non ci fosse:
   *  non si conferma, non si annulla e non collega altre registrazioni. "In sospeso" è diverso: può ancora rientrare. */
  const absent = (id: Hash) => { const x = regExcl.get(id); return x !== undefined && x !== 'in sospeso'; };
  const confirmedRegs = new Set<Hash>();
  const voided = new Set<Hash>();
  for (const e of K) {
    if (e.h.domain !== 'expenses' || !usable(e)) continue;
    if (e.h.type !== 'PaymentConfirmed' && e.h.type !== 'PaymentVoided') continue;
    const t = e.h.refs[0];
    // riferimenti esatti (§9.2): un annullamento cita una sola registrazione; una conferma una, oppure due con la seconda uguale a sameAs
    const sa = e.h.payload?.sameAs;
    const refsOk = e.h.type === 'PaymentVoided' ? e.h.refs.length === 1 : e.h.refs.length === 1 || (e.h.refs.length === 2 && e.h.refs[1] === sa);
    if (!t || !refsOk || !regIds.has(t) || absent(t)) continue;
    const R = byId.get(t)!;
    const rp = R.h.payload ?? {};
    if (!seatExists(rp.from) || !seatExists(rp.to)) continue;
    const seat = roleSeat(e);
    // Solo l'ANNULLAMENTO è legato alla persona (§9.2): serve la persona dell'impronta, o, se allora il posto era vuoto,
    // il primo titolare dopo la registrazione. Chi subentra dopo non annulla i pagamenti di chi c'era prima (R-02,
    // K-01, RTC-05). Una conferma di chi subentra invece vale: può solo far contare un pagamento a carico del proprio
    // posto (dopo un Rebind è l'unico modo di confermare ciò che il titolare precedente aveva ricevuto, K-02).
    const ue = base.get(e.id)!.user;
    const heldBy = (m: string) => personOf(R, m) === ue;
    if (e.h.type === 'PaymentConfirmed') {
      if (seat === null || seat !== rp.to) continue;
      confirmedRegs.add(t);
      const q = e.h.payload?.sameAs;
      // collegare due registrazioni spetta solo alla persona che riceve (impronta, o primo titolare dopo un posto vuoto):
      // chi subentra conferma, ma non fonde pagamenti ricevuti da altri (RTC-05, T85)
      if (typeof q === 'string' && personOf(R, rp.to) === ue && e.h.refs.includes(q) && regIds.has(q) && !absent(q) && q !== t && sameFields(R, byId.get(q)!)) {
        const a = find(t), b = find(q);
        if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
      }
    } else {
      const party = seat !== null && ((seat === rp.from && heldBy(rp.from)) || (seat === rp.to && heldBy(rp.to)));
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

  // oggetti senza prototipo: un posto può chiamarsi "__proto__" o "constructor" senza fare danni
  const balOut: Record<string, Record<string, string>> = Object.create(null);
  for (const [c, m] of [...balances].sort()) {
    balOut[c] = Object.create(null);
    for (const [k, v] of [...m].sort()) balOut[c][k] = v.toString();
  }
  const st: GroupState = {
    groupId, exists: true, owner, events: views, path: path.map((e) => e.id), nullLinks: nullLinks.sort(), registryForks,
    seats: finalState.seats, relays: finalState.relays, allowed: [...allowed].sort(), intervals, currentMembers,
    balances: balOut, expenses: expenses.sort((a, b) => (a.id < b.id ? -1 : 1)), messages: messages.sort((a, b) => (a.id < b.id ? -1 : 1)),
    registrations: registrations.sort((a, b) => (a.id < b.id ? -1 : 1)), payments, possibleDuplicates,
    forkedDevices: [...forked].sort(), orphans: orphans.sort((a, b) => (a.id < b.id ? -1 : 1)), toUpdate: [...toUpdate].sort(), knownGaps: [...knownGaps].sort(), registryGaps: [...registryGaps].sort(), registryGapAuthors: [...registryGapAuthors].sort(), heads,
    past, seatOfUserAt, holdersAt,
    canonical() {
      return canon({
        ev: [...views.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
        path: st.path, nul: st.nullLinks, seats: [...st.seats.values()].sort((a, b) => (a.memberId < b.memberId ? -1 : 1)),
        relays: st.relays, allowed: st.allowed, iv: st.intervals, cur: st.currentMembers, bal: st.balances, exp: st.expenses,
        msg: st.messages, reg: st.registrations, pay: st.payments, dup: st.possibleDuplicates, fork: st.forkedDevices, upd: st.toUpdate,
        orph: st.orphans, gaps: st.knownGaps, rgaps: st.registryGaps, rauth: st.registryGapAuthors, heads: st.heads, forks: st.registryForks,
      });
    },
  };
  return st;
}
