// Il "gruppo finto": persone, telefoni e le 24 parole. Niente rete: ogni telefono
// ha il suo scatolone di eventi (store) e "sincronizzare" vuol dire copiarne
// alcuni da uno scatolone all'altro, anche in disordine o solo in parte.
import { eventIdOf, groupIdOf, keypair, makeEvent, sign, userIdOf, verify } from '../core/crypto.js';
import { cleanCopy, mergeCopies } from '../core/copies.js';
import { evaluate, shaped, type EvalOptions, type GroupState } from '../core/evaluate.js';
import { H } from '../core/hash.js';
import type { Domain, Ev, Family, Hash, Header } from '../core/types.js';

export class Replica {
  store = new Map<Hash, Ev>();
  /** copie con una firma diversa da quella tenuta, quando non si può ancora dire quale sia la buona */
  undecided: Ev[] = [];
  private sigOk = (e: Ev): boolean | undefined => {
    const s = e.h.signer;
    if (s.kind === 'root') return userIdOf(s.rootPub) === s.userId && verify(s.rootPub, e.id, e.sig);
    const d = this.store.get(s.deviceId);
    const pub = d && d.id === eventIdOf(d.h) ? d.h.payload?.signPub : undefined;
    return typeof pub === 'string' ? verify(pub, e.id, e.sig) : undefined;
  };
  /** Una copia in più non peggiora mai ciò che si ha già: vedi core/copies.ts. */
  add(...evs: Ev[]) {
    for (const e of evs) {
      if (!shaped(e)) continue; // non è nemmeno un evento: non si conserva e non si inoltra
      const kept = this.store.get(e.id);
      const m = mergeCopies(kept, e, this.sigOk);
      if (m !== null) { this.store.set(e.id, m); continue; }
      this.undecided.push(e);
      // firme non ancora verificabili: il testo, se corrisponde all'impronta, si tiene comunque nella copia tenuta
      const c = cleanCopy(e);
      if (kept && kept.erasable === undefined && c.erasable !== undefined) this.store.set(e.id, { ...kept, erasable: c.erasable });
    }
    // appena arriva la chiave che mancava, le copie in attesa si riuniscono: chi inoltra ciò che ha non passa mai la copia sbagliata
    if (this.undecided.length) {
      const wait = this.undecided; this.undecided = [];
      for (const u of wait) { const m = mergeCopies(this.store.get(u.id), u, this.sigOk); if (m === null) this.undecided.push(u); else this.store.set(u.id, m); }
    }
  }
  state(groupId: string, opts?: EvalOptions): GroupState {
    return evaluate(this.undecided.length ? [...this.store.values(), ...this.undecided] : this.store.values(), groupId, opts);
  }
}

export interface SignOpts {
  prev?: Hash | null; // forzare (avversario: fork)
  seq?: number;
  deps?: Hash[]; // forzare (avversario: omissione)
  auth?: Hash; // forzare (avversario: auth vecchio)
  erasable?: string;
  schemaVersion?: number;
  v?: number;
  seen?: [string, string | null][]; // forzare l'impronta dei posti (per non ricalcolare lo stato)
  expect?: string | null; // forzare "chi mi aspetto sul posto"
  detached?: boolean; // non salvare nello store del firmatario (evento tenuto nascosto)
}

export class User {
  readonly userId: string;
  readonly devices: Device[] = [];
  private root;
  constructor(readonly world: World, readonly name: string) {
    this.root = keypair('root/' + name);
    this.userId = userIdOf(this.root.pub);
  }
  private rootSigner() { return { kind: 'root' as const, userId: this.userId, rootPub: this.root.pub }; }

  /** Le 24 parole aggiungono un dispositivo (I2). */
  addDevice(opts: { slot?: number; role?: 'principal' | 'simple'; name?: string } = {}): Device {
    const n = this.devices.length + 1;
    const name = opts.name ?? `${this.name}${n}`;
    const k = keypair('dev/' + name + '/' + this.world.nonce());
    const h: Header = {
      v: 1, groupId: this.userId, signer: this.rootSigner(), deps: [], auth: null, refs: [], family: 'identity', type: 'AddDevice', schemaVersion: 1,
      payload: { signPub: k.pub, slot: opts.slot ?? Math.min(n, 4), role: opts.role ?? 'principal', pop: sign(k.secret, H('enroll', k.pub)) },
    };
    const ev = makeEvent(h, this.root.secret);
    const d = new Device(this, name, k.secret, ev);
    this.devices.push(d);
    d.add(ev);
    this.world.identity.push(ev);
    return d;
  }

  /** Le 24 parole bloccano un dispositivo (I3). frontiers: gruppo -> ultimo evento buono. */
  block(target: Device, frontiers: Record<string, Hash> = {}, on?: Replica): Ev {
    const h: Header = {
      v: 1, groupId: this.userId, signer: this.rootSigner(), deps: [], auth: null, refs: [target.deviceId], family: 'identity', type: 'BlockDevice', schemaVersion: 1,
      payload: { frontiers, nonce: this.world.nonce() },
    };
    const ev = makeEvent(h, this.root.secret);
    on?.add(ev);
    this.world.identity.push(ev);
    return ev;
  }

  /** Evento di gruppo firmato dalla radice, digitando le 24 parole sul dispositivo `on`. */
  rootSign(on: Replica, groupId: string, family: Family, type: string, payload: any, refs: Hash[] = [], o: SignOpts & { domain?: Domain } = {}): Ev {
    let st = on.state(groupId);
    // E6: la radice non può concatenare Join. Se le teste sono più di 16, prima le copre il dispositivo
    // su cui si digitano le 24 parole, con le proprie chiavi; così l'evento radice "conosce" tutto.
    if (o.deps === undefined && st.heads.length > 16 && on instanceof Device && on.user === this) { on.join(groupId); st = on.state(groupId); }
    const h: Header = {
      v: o.v ?? 1, groupId, signer: this.rootSigner(), deps: o.deps ?? st.heads.slice(0, 16),
      auth: o.auth ?? st.path[st.path.length - 1] ?? null, refs, family, type, schemaVersion: o.schemaVersion ?? 1, payload,
    };
    if (o.domain) h.domain = o.domain;
    const ev = makeEvent(h, this.root.secret);
    if (!o.detached) on.add(ev);
    return ev;
  }
  /** firma grezza con la radice (oggetti di trasporto: liste d'accesso, challenge) */
  rootSignRaw(msg: string): string { return sign(this.root.secret, msg); }
  get rootPub(): string { return this.root.pub; }
  acceptControl(on: Replica, g: string, target: Hash) { return this.rootSign(on, g, 'registry', 'AcceptControl', {}, [target]); }
  annul(on: Replica, g: string, target: Hash) { return this.rootSign(on, g, 'registry', 'Annul', {}, [target]); }
  rootAccept(on: Replica, g: string, target: Hash, upTo = false) { return this.rootSign(on, g, 'members', 'Accept', upTo ? { mode: 'upTo' } : {}, [target], { domain: 'service' }); }
}

export class Device extends Replica {
  readonly deviceId: Hash;
  last = new Map<string, Ev>(); // ultimo evento firmato, per gruppo
  constructor(readonly user: User, readonly name: string, private secret: string, readonly addDeviceEvent: Ev) {
    super();
    this.deviceId = addDeviceEvent.id;
  }

  /** firma grezza con la chiave del dispositivo (oggetti di trasporto: buste, checkpoint, liste, inviti) */
  signRaw(msg: string): string { return sign(this.secret, msg); }

  /** se c'è, il processo che firma (I9, keystore.ts): ogni firma normale di un evento di gruppo passa da lì */
  gate: ((g: string, make: () => Ev) => Ev) | null = null;
  private inGate = false;
  insideGate<T>(f: () => T): T { const was = this.inGate; this.inGate = true; try { return f(); } finally { this.inGate = was; } }

  /** Firma grezza: un client onesto usa i valori predefiniti; un avversario li forza. */
  sign(groupId: string, family: Family, type: string, payload: any, refs: Hash[] = [], o: SignOpts & { domain?: Domain } = {}): Ev {
    // firma onesta fuori dal processo che firma (per esempio dentro una funzione di libreria): la faccio passare da lì.
    // Le firme che forzano prev/seq o non si salvano sono quelle di un client guasto o di un avversario (audit TEL-03)
    if (this.gate && !this.inGate && o.prev === undefined && o.seq === undefined && !o.detached) return this.gate(groupId, () => this.sign(groupId, family, type, payload, refs, o));
    // lo stato si calcola solo se serve (un avversario che forza auth e deps non ne ha bisogno)
    const st = o.auth !== undefined && o.deps !== undefined ? null : this.state(groupId);
    const lastEv = this.last.get(groupId);
    let prev = o.prev !== undefined ? o.prev : lastEv ? lastEv.id : null;
    let seq = o.seq !== undefined ? o.seq : prev === null ? 0 : (this.store.get(prev)?.h.seq ?? -1) + 1;
    const auth = o.auth ?? st!.path[st!.path.length - 1] ?? null;
    let deps = o.deps ?? st!.heads.filter((x) => x !== prev);
    // E6: più di 16 teste -> eventi Join concatenati
    while (deps.length > 16) {
      const j = makeEvent({ v: 1, groupId, signer: { kind: 'device', deviceId: this.deviceId }, seq, prev, deps: deps.slice(0, 16), auth, refs: [], family: 'members', domain: 'service', type: 'Join', schemaVersion: 1, payload: {} }, this.secret);
      this.add(j); this.last.set(groupId, j);
      deps = deps.slice(16); prev = j.id; seq += 1;
    }
    const h: Header = {
      v: o.v ?? 1, groupId, signer: { kind: 'device', deviceId: this.deviceId }, seq, prev, deps, auth, refs, family, type,
      schemaVersion: o.schemaVersion ?? 1, payload,
    };
    if (o.domain) h.domain = o.domain;
    const ev = makeEvent(h, this.secret, o.erasable);
    if (!o.detached) { this.add(ev); if (o.prev === undefined) this.last.set(groupId, ev); }
    return ev;
  }

  createGroup(memberId: string, extra: any = {}): string {
    const h: Header = { v: 1, groupId: null, signer: { kind: 'device', deviceId: this.deviceId }, deps: [], auth: null, refs: [], family: 'registry', type: 'CreateGroup', schemaVersion: 1, payload: { memberId, relays: ['relay-1'], nonce: this.user.world.nonce(), ...extra } };
    const ev = makeEvent(h, this.secret);
    this.add(ev);
    return groupIdOf(this.user.userId, ev.id);
  }
  // registro
  addMember(g: string, memberId: string, user?: User, o?: SignOpts) { return this.sign(g, 'registry', 'AddMember', user ? { memberId, userId: user.userId } : { memberId }, [], o); }
  /** chi vede questo telefono sui posti indicati, nel punto del registro a cui aggancerà l'evento */
  private seenAt(g: string, ids: string[], o?: SignOpts): [string, string | null][] {
    if (o?.seen) return o.seen;
    const st = this.state(g);
    return st.holdersAt(o?.auth ?? st.path[st.path.length - 1] ?? null, ids);
  }
  private expectAt(g: string, memberId: string, o?: SignOpts): string | null {
    return o && 'expect' in o ? o.expect ?? null : this.seenAt(g, [memberId], o)[0][1];
  }
  removeMember(g: string, memberId: string, o?: SignOpts) { return this.sign(g, 'registry', 'RemoveMember', { memberId, expect: this.expectAt(g, memberId, o) }, [], o); }
  rebind(g: string, memberId: string, user: User, o?: SignOpts) { return this.sign(g, 'registry', 'Rebind', { memberId, userId: user.userId, expect: this.expectAt(g, memberId, o) }, [], o); }
  setAllowed(g: string, add: string[], o?: SignOpts) { return this.sign(g, 'registry', 'SetAllowedTypes', { add }, [], o); }
  setRelays(g: string, relays: string[], o?: SignOpts) { return this.sign(g, 'registry', 'SetRelays', { relays }, [], o); }
  // servizio
  accept(g: string, target: Hash, upTo = false, o?: SignOpts) { return this.sign(g, 'members', 'Accept', upTo ? { mode: 'upTo' } : {}, [target], { ...o, domain: 'service' }); }
  leave(g: string, o?: SignOpts) { return this.sign(g, 'members', 'Leave', {}, [], { ...o, domain: 'service' }); }
  join(g: string, o?: SignOpts) { return this.sign(g, 'members', 'Join', {}, [], { ...o, domain: 'service' }); }
  // spese
  expense(g: string, payer: string, total: bigint | number, shares: Record<string, bigint | number>, currency = 'EUR', o?: SignOpts) {
    return this.sign(g, 'members', 'ExpenseCreated', { ...expensePayload(payer, total, shares, currency), seen: this.seenAt(g, [payer, ...Object.keys(shares)], o) }, [], { ...o, domain: 'expenses' });
  }
  editExpense(g: string, mothers: Hash[], payer: string, total: bigint | number, shares: Record<string, bigint | number>, currency = 'EUR', o?: SignOpts) {
    return this.sign(g, 'members', 'ExpenseEdited', { ...expensePayload(payer, total, shares, currency), seen: this.seenAt(g, [payer, ...Object.keys(shares)], o) }, mothers, { ...o, domain: 'expenses' });
  }
  deleteExpense(g: string, mothers: Hash[], o?: SignOpts) { return this.sign(g, 'members', 'ExpenseDeleted', {}, mothers, { ...o, domain: 'expenses' }); }
  pay(g: string, from: string, to: string, amount: bigint | number, currency = 'EUR', o?: SignOpts) {
    return this.sign(g, 'members', 'PaymentRecorded', { from, to, amount: String(amount), currency, nonce: this.user.world.nonce(), seen: this.seenAt(g, [from, to], o) }, [], { ...o, domain: 'expenses' });
  }
  confirm(g: string, reg: Hash, sameAs?: Hash, o?: SignOpts) { return this.sign(g, 'members', 'PaymentConfirmed', sameAs ? { sameAs } : {}, sameAs ? [reg, sameAs] : [reg], { ...o, domain: 'expenses' }); }
  void(g: string, reg: Hash, o?: SignOpts) { return this.sign(g, 'members', 'PaymentVoided', {}, [reg], { ...o, domain: 'expenses' }); }
  // chat
  msg(g: string, text: string, o?: SignOpts) { return this.sign(g, 'members', 'MessageCreated', { nonce: this.user.world.nonce() }, [], { erasable: text, ...o, domain: 'chat' }); }
  editMsg(g: string, mothers: Hash[], text: string, o?: SignOpts) { return this.sign(g, 'members', 'MessageEdited', {}, mothers, { erasable: text, ...o, domain: 'chat' }); }
  deleteMsg(g: string, mothers: Hash[], o?: SignOpts) { return this.sign(g, 'members', 'MessageDeleted', {}, mothers, { ...o, domain: 'chat' }); }
}

export function expensePayload(payer: string, total: bigint | number, shares: Record<string, bigint | number>, currency: string) {
  return { payer, total: String(total), currency, shares: Object.entries(shares).map(([member, amount]) => ({ member, amount: String(amount) })) };
}

export class World {
  private n = 0;
  users: User[] = [];
  identity: Ev[] = []; // tutti gli eventi d'identità creati (per comodità dei test)
  nonce(): string { return 'n' + ++this.n; }
  user(name: string): User { const u = new User(this, name); this.users.push(u); return u; }
  get devices(): Device[] { return this.users.flatMap((u) => u.devices); }
  /** copia eventi da una replica all'altra; filter permette consegne parziali */
  sync(from: Replica, to: Replica, filter?: (e: Ev) => boolean) { for (const e of from.store.values()) if (!filter || filter(e)) to.add(e); }
  /** tutti ricevono tutto (rete finalmente tranquilla) */
  syncAll(reps: Replica[] = this.devices) {
    const all = new Map<Hash, Ev>();
    for (const r of reps) for (const e of r.store.values()) all.set(e.id, e);
    for (const e of this.identity) all.set(e.id, e);
    for (const r of reps) r.add(...all.values());
  }
}
