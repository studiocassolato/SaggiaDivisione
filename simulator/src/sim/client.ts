// Il TELEFONO visto dal lato della rete: cosa fa un client onesto con il relay (§10, §12, §13).
// Usa le regole del nucleo (evaluate) per sapere chi è membro; il relay non decide mai nulla.
import { eventIdOf, groupIdOf, verify } from '../core/crypto.js';
import { MAX_MEMBERS, evalIdentity, identityKind, shaped, type GroupState } from '../core/evaluate.js';
import { H, canon } from '../core/hash.js';
import type { Ev, Hash } from '../core/types.js';
import { DAY, LIMITS, VirtualRelay, Clock, entryMsg, inviteMsg, listHash, open as openEnv, type AccessList, type Checkpoint, type CheckpointBody, type Envelope, type EntryRequest, type Invite, type Manifest } from './relay.js';
import type { Device, User } from './world.js';

export class Net {
  clock = new Clock();
  relays = new Map<string, VirtualRelay>();
  bootstrap: string[] = []; // l'elenco iniziale dell'app
  down = new Set<string>(); // relay irraggiungibili
  private n = 0;
  addRelay(id: string, opts: { open?: boolean; bootstrap?: boolean } = {}): VirtualRelay {
    const r = new VirtualRelay(id, this.clock, !!opts.open);
    this.relays.set(id, r);
    if (opts.bootstrap) this.bootstrap.push(id);
    return r;
  }
  get(id: string): VirtualRelay | undefined { return this.down.has(id) ? undefined : this.relays.get(id); }
  nonce() { return 'net' + ++this.n; }
}

const signerDevice = (e: Ev) => (e.h.signer.kind === 'device' ? e.h.signer.deviceId : undefined);

/** l'atto di nascita del gruppo g, se la replica lo possiede */
export function findCreateGroup(store: Map<Hash, Ev>, g: string): Ev | undefined {
  for (const e of store.values()) {
    if (e.h.type !== 'CreateGroup' || e.h.groupId !== null) continue;
    const s = e.h.signer;
    const user = s.kind === 'root' ? s.userId : (store.get(s.deviceId)?.h.signer as any)?.userId;
    if (user && groupIdOf(user, e.id) === g) return e;
  }
  return undefined;
}

/**
 * Le persone di cui serve la catena d'identità per valutare il gruppo: il proprietario e CHIUNQUE abbia occupato un posto,
 * anche se ora è uscito. Chi entra dopo una rimozione deve poter verificare gli eventi vecchi di chi è uscito.
 */
export function identityUsers(st: GroupState): string[] {
  return [...new Set<string>([st.owner!, ...st.intervals.map((i) => i.user), ...[...st.seats.values()].map((s) => s.holder).filter((u): u is string => !!u)])].sort();
}

/** la catena d'identità di un utente, come la fanno girare i telefoni: solo AddDevice e BlockDevice autentici (audit TEL-01) */
export function chainOf(store: Map<Hash, Ev>, u: string): Ev[] {
  return [...store.values()].filter((e) => e.h.family === 'identity' && e.h.groupId === u && identityKind(e) !== null);
}

/** Il riepilogo (checkpoint, S5) di ciò che una replica possiede e ha valutato per un gruppo. Dimensione sempre limitata. */
export function checkpointBody(store: Map<Hash, Ev>, g: string, st: GroupState): CheckpointBody {
  const cg = findCreateGroup(store, g);
  const body: CheckpointBody = { hasCreateGroup: !!cg && st.exists, heads: {}, noErasable: {}, roots: { ids: [], count: 0, hash: H('ids') }, identity: {} };
  if (!st.exists) return body;
  const byDev = new Map<Hash, Ev[]>();
  const roots: Hash[] = [];
  for (const e of store.values()) {
    if (e.h.groupId !== g || st.events.get(e.id)?.status !== 'evaluated') continue;
    const dev = signerDevice(e);
    if (!dev) { roots.push(e.id); continue; }
    if (!byDev.has(dev)) byDev.set(dev, []);
    byDev.get(dev)!.push(e);
  }
  for (const [dev, evs] of byDev) {
    evs.sort((a, b) => (a.h.seq! - b.h.seq!) || (a.id < b.id ? -1 : 1));
    const missing = evs.filter((e) => e.h.erasableHash !== undefined && e.erasable === undefined);
    // la testa è sempre quella vera; dei testi mancanti se ne elencano 8, e dal nono in poi si dice solo "da qui in
    // avanti, ciò che dichiara un testo potrebbe non averlo" (review V7-09, red team R-17: fermare la testa
    // bloccava per sempre le attestazioni degli eventi successivi, che venivano rispediti a ogni giro)
    const replaced = new Set(evs.map((e) => e.h.prev).filter((p): p is Hash => !!p));
    body.heads[dev] = evs.filter((e) => !replaced.has(e.id)).map((e) => e.id).sort();
    const m = missing.slice(0, 64).map((e) => e.id); // fino a 64: oltre, solo "da qui in poi" (attacco T-04)
    if (m.length) body.noErasable[dev] = m;
    if (missing.length > 64) (body.noErasableFrom ??= {})[dev] = missing[64].h.seq!;
  }
  roots.sort();
  body.roots = roots.length <= 128 ? { ids: roots, count: roots.length, hash: H('ids', ...roots) } : { count: roots.length, hash: H('ids', ...roots) };
  for (const u of identityUsers(st)) {
    const ids = chainOf(store, u).map((e) => e.id).sort();
    body.identity[u] = { count: ids.length, hash: H('ids', ...ids) };
  }
  // limite di 64 KB: se un dispositivo ha prodotto una valanga di fork, le sue teste si omettono
  while (canon(body).length > LIMITS.checkpointBytes) {
    const worst = Object.entries(body.heads).sort((a, b) => b[1].length - a[1].length)[0];
    if (!worst || worst[1].length <= 1) break;
    body.heads[worst[0]] = [];
  }
  return body;
}

/** eventi in ordine causale: ognuno dopo tutti quelli che cita (tra quelli dati); a parità, per eventId */
export function causalOrder(evs: Ev[]): Ev[] {
  const ids = new Set(evs.map((e) => e.id));
  const cites = (e: Ev) => [e.h.prev, e.h.auth, ...e.h.deps, ...e.h.refs].filter((c): c is Hash => typeof c === 'string' && ids.has(c) && c !== e.id);
  const need = new Map<Hash, number>(), users = new Map<Hash, Ev[]>();
  for (const e of evs) {
    const cs = [...new Set(cites(e))];
    need.set(e.id, cs.length);
    for (const c of cs) { if (!users.has(c)) users.set(c, []); users.get(c)!.push(e); }
  }
  const ready = evs.filter((e) => need.get(e.id) === 0).sort((a, b) => (a.id < b.id ? 1 : -1));
  const out: Ev[] = [];
  while (ready.length) {
    const e = ready.pop()!;
    out.push(e);
    const add: Ev[] = [];
    for (const u of users.get(e.id) ?? []) { const n = need.get(u.id)! - 1; need.set(u.id, n); if (n === 0) add.push(u); }
    if (add.length) { ready.push(...add); ready.sort((a, b) => (a.id < b.id ? 1 : -1)); }
  }
  if (out.length < evs.length) { const seen = new Set(out.map((e) => e.id)); out.push(...evs.filter((e) => !seen.has(e.id))); }
  return out;
}

/** riepilogo degli eventi firmati da radici che una replica possiede e ha valutato */
export function rootSummary(store: Map<Hash, Ev>, g: string, st: GroupState): { count: number; hash: Hash } {
  const ids = [...store.values()].filter((e) => e.h.groupId === g && !signerDevice(e) && st.events.get(e.id)?.status === 'evaluated').map((e) => e.id).sort();
  return { count: ids.length, hash: H('ids', ...ids) };
}

/**
 * Un riepilogo "copre" un evento se chi l'ha scritto dichiara di averlo, testo compreso. Conta l'hash, non il numero.
 * Per gli eventi radice oltre i 128 l'elenco non c'è: l'evento è coperto solo se l'altro ha esattamente il MIO stesso elenco (`myRoots`).
 */
export function covers(body: CheckpointBody, e: Ev, store: Map<Hash, Ev>, myRoots?: { count: number; hash: Hash }): boolean {
  if (e.h.type === 'CreateGroup' && e.h.groupId === null) return body.hasCreateGroup;
  const dev = signerDevice(e);
  if (!dev) return body.roots.ids ? body.roots.ids.includes(e.id) : !!myRoots && myRoots.count === body.roots.count && myRoots.hash === body.roots.hash;
  if (body.noErasable[dev]?.includes(e.id)) return false;
  const from = body.noErasableFrom?.[dev];
  if (from !== undefined && e.h.erasableHash !== undefined && (e.h.seq ?? 0) >= from) return false;
  for (const h of body.heads[dev] ?? []) {
    let cur: Ev | undefined = store.get(h);
    while (cur) { if (cur.id === e.id) return true; cur = cur.h.prev ? store.get(cur.h.prev) : undefined; }
  }
  return false;
}

export interface Delivery { saved: true; replicated: boolean; reached: number; waiting: number; inactive: number; total: number; deliveredToAll: boolean }
export type HistoryStatus = 'non verificabile, nessuna fonte' | 'con lacune note' | 'allineato a una sola fonte' | `allineato a ${number} fonti`;

export class Phone {
  /** quanto l'orologio di questo telefono è avanti (o indietro, se negativo) rispetto al relay */
  skew = 0;
  now() { return this.net.clock.now + this.skew; }
  cursors = new Map<string, { epoch: string; offset: number; hash: Hash }>();
  closed = new Set<Hash>(); // outbox chiusa: l'evento è "replicato"
  private membersSeen = new Map<string, string>();
  posted = new Map<string, number>(); // relay|evento -> scadenza della busta
  mailboxed = new Set<string>();
  cps = new Map<string, Map<Hash, Checkpoint>>();
  private cpCounter = new Map<string, number>();
  private cpLast = new Map<string, string>();
  private cpAt = new Map<string, number>();
  private asked = new Map<string, number>(); // gruppo -> da quando aspetto lo storico
  hints = new Map<string, string[]>(); // gruppo -> relay conosciuti da un invito o da un manifest, prima di avere il registro
  alerts: string[] = [];
  noSign = new Set<string>(); // gruppi in cui questo telefono ha smesso di firmare (I9, seconda difesa)
  private listSeen = new Map<string, number>();
  private manifestCounter = 0;
  private helped = new Set<string>();
  private farewelled = new Set<string>();
  /** se c'è, ogni firma del telefono passa da qui (I9): vedi keystore.ts */
  gate: ((g: string, make: () => Ev) => Ev) | null = null;
  private signed(g: string, make: () => Ev): Ev {
    if (this.gate) return this.gate(g, make);
    if (this.noSign.has(g)) throw new Error('questo telefono non firma in questo gruppo');
    return make();
  }
  /** da quando un evento è disponibile sul relay, per quanto ne so (l'ho letto da lì, o l'ho pubblicato io) */
  private avail = new Map<Hash, number>();
  resets = 0;
  constructor(readonly d: Device, readonly net: Net) {}
  get me() { return this.d.deviceId; }
  get user(): User { return this.d.user; }
  st(g: string) { return this.d.state(g); }
  private ident() { return evalIdentity(this.d.store.values()); }
  private sess(r: VirtualRelay) { return r.session(this.me, (m) => this.d.signRaw(m)); }
  private alert(a: string) { if (!this.alerts.includes(a)) this.alerts.push(a); }

  relaysOf(g: string): VirtualRelay[] {
    const st = this.st(g);
    const ids = new Set<string>([...(st.exists ? st.relays : []), ...(this.hints.get(g) ?? [])]);
    return [...ids].map((id) => this.net.get(id)).filter((r): r is VirtualRelay => !!r);
  }
  /**
   * I relay su cui SCRIVO (scheda, lista, identità, eventi): per un gruppo che conosco sono solo quelli del registro.
   * I relay di un invito servono solo a leggere e a lasciare il mio riepilogo: un membro non può farmi pubblicare
   * scheda, lista e catene su un relay che il proprietario non ha mai messo nel registro (audit NUOVO-03).
   */
  ownRelays(g: string): VirtualRelay[] {
    const st = this.st(g);
    return st.exists ? this.relaysOf(g).filter((r) => st.relays.includes(r.id)) : this.relaysOf(g);
  }
  /** I wrap vanno a TUTTI i dispositivi attivi dei membri attuali secondo il MIO registro, mai secondo la lista del relay. */
  recipients(g: string): Hash[] {
    const st = this.st(g);
    if (!st.exists) return [];
    const id = this.ident();
    return [...id.devices.values()].filter((x) => st.currentMembers.includes(x.userId) && id.access(x.deviceId) === 'active').map((x) => x.deviceId).sort();
  }
  private envelope(g: string, e: Ev, wraps: Hash[], days = 90): Envelope {
    const env: Envelope = { groupId: g, sender: this.me, ttl: days * DAY, wraps, event: e, nonce: this.net.nonce() };
    // i blocchi viaggiano con gli eventi: chi riceve li applica prima di valutare e di aiutare altri, così un telefono
    // a cui il relay ha nascosto un blocco non rispedisce eventi nuovi al telefono bloccato (modello Tamarin N3)
    const blocks = this.knownBlocks(g);
    if (blocks.length) env.blocks = blocks;
    return env;
  }
  /** i BlockDevice che conosco per i telefoni del proprietario e dei membri attuali, secondo il mio registro */
  private knownBlocks(g: string): Ev[] {
    const st = this.st(g);
    if (!st.exists) return [];
    const users = new Set<string>([...st.currentMembers, ...(st.owner ? [st.owner] : [])]);
    return [...users].flatMap((u) => chainOf(this.d.store, u)).filter((e) => identityKind(e) === 'BlockDevice').sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  /** apre una busta: prima i blocchi che porta con sé, poi l'evento */
  private openOne(env: Envelope) {
    const ev = openEnv(env, this.me);
    if (!ev) return;
    for (const b of Array.isArray(env.blocks) ? env.blocks : []) if (shaped(b) && b.h.family === 'identity' && identityKind(b) === 'BlockDevice') this.incoming(b);
    this.incoming(ev);
  }
  /** eventi che questo telefono deve far arrivare agli altri: quelli firmati da lui, e quelli firmati qui con le 24 parole */
  private outbox(g: string): Ev[] {
    const cg = findCreateGroup(this.d.store, g);
    return [...this.d.store.values()].filter((e) => !this.closed.has(e.id) && (e.h.groupId === g || e === cg)
      && (signerDevice(e) === this.me || (e.h.signer.kind === 'root' && e.h.signer.userId === this.user.userId)));
  }

  private outboxHas(e: Ev) { return !this.closed.has(e.id) && (signerDevice(e) === this.me || (e.h.signer.kind === 'root' && e.h.signer.userId === this.user.userId)); }

  /** identità: deposito ciò che il relay non ha (anche un blocco che il relay ha "perso") e prendo ciò che manca a me */
  syncIdentity(g: string) {
    const own = new Set(this.ownRelays(g).map((r) => r.id));
    for (const r of this.relaysOf(g)) {
      const s = this.sess(r);
      const users = new Set<string>([this.user.userId, ...(r.readList(s, g)?.users ?? [])]);
      const st = this.st(g);
      if (st.exists) for (const u of identityUsers(st)) users.add(u);
      for (const u of users) {
        // i blocchi per primi: il relay limita gli AddDevice dei soli dispositivi non bloccati
        const mine = chainOf(this.d.store, u).sort((a, b) => Number(b.h.type === 'BlockDevice') - Number(a.h.type === 'BlockDevice'));
        const theirs = r.readIdentity(s, u);
        const have = new Set(theirs.map((e) => e.id));
        if (own.has(r.id)) for (const e of mine) if (!have.has(e.id)) r.depositIdentity(e, false, mine);
        for (const e of theirs) this.incoming(e);
      }
    }
  }
  private incoming(e: Ev) {
    if (!shaped(e)) return; // non è nemmeno un evento
    // un evento d'identità si verifica sempre da solo: se non è un AddDevice/BlockDevice autentico non lo tengo,
    // altrimenti un co-membro potrebbe farmi girare per sempre una catena "sporca" (audit TEL-01)
    if (e.h.family === 'identity' && identityKind(e) === null) return;
    // seconda difesa di I9: un evento autentico firmato con la MIA chiave che il mio database non ha = database tornato indietro
    if (signerDevice(e) === this.me && e.h.groupId && !this.d.store.has(e.id) && e.id === eventIdOf(e.h) && this.d.signRaw(e.id) === e.sig) {
      this.noSign.add(e.h.groupId);
      this.alert('database più vecchio delle mie firme: non firmo più finché non mi riarruoli con le 24 parole');
    }
    if (!this.avail.has(e.id)) this.avail.set(e.id, this.net.clock.now);
    this.d.add(e);
  }

  /** pubblica sul relay ciò che è ancora in outbox; ripubblica prima della scadenza finché non è "replicato" */
  push(g: string) {
    const wraps = this.recipients(g);
    if (!wraps.length) return;
    for (const r of this.ownRelays(g)) {
      const s = this.sess(r);
      if (!s.ok(g)) continue;
      for (const e of this.outbox(g)) {
        const k = r.id + '|' + e.id;
        const exp = this.posted.get(k);
        if (exp !== undefined && exp - this.now() > DAY) continue;
        for (let i = 0; i < wraps.length; i += LIMITS.wraps) { // oltre 64 destinatari: più buste con lo stesso evento
          const env = this.envelope(g, e, wraps.slice(i, i + LIMITS.wraps));
          if (r.post(s, env).ok) { this.posted.set(k, this.now() + env.ttl); if (!this.avail.has(e.id)) this.avail.set(e.id, this.net.clock.now); }
        }
      }
    }
  }

  /** legge dai relay; restituisce true se ha potuto confrontarsi con il proprio ultimo riepilogo su almeno un relay (I9) */
  pull(g: string): boolean {
    let compared = false;
    if (!this.relaysOf(g).length) this.alert('nessun relay raggiungibile: potresti essere stato spostato o rimosso, chiedi un nuovo invito a un membro');
    this.syncIdentity(g);
    for (const r of this.relaysOf(g)) {
      const s = this.sess(r);
      if (!s.ok(g)) {
        // fuori dalla lista posso ancora svuotare la mia casella: se sono stato rimosso, lì c'è l'avviso
        for (const env of r.takeMailbox(s)) this.openOne(env);
        const st = this.st(g);
        if (st.exists && !st.currentMembers.includes(this.user.userId)) this.alert('sei stato rimosso da questo gruppo: resta consultabile, ma non ricevi più nulla');
        // due telefoni sullo stesso posto (I5): sono "in eccesso" tutti e due, va bloccato uno (red team RTC-36)
        else if (this.ident().access(this.me) === 'excess') this.alert('questo telefono e un altro occupano lo stesso posto: bloccane uno con le 24 parole');
        else this.alert(`accesso negato da ${r.id}: potresti essere stato spostato o rimosso, chiedi un nuovo invito a un membro`);
        continue;
      }
      const ck = r.id + '|' + g;
      let res = r.read(s, g, this.cursors.get(ck));
      // relay tornato indietro o nuova epoch: le mie buste di prima potrebbero non esserci più, le ripubblico (RTC-35)
      if (res.ok && res.reset) { this.resets++; this.cursors.delete(ck); for (const k of [...this.posted.keys()]) if (k.startsWith(r.id + '|')) this.posted.delete(k); res = r.read(s, g); } // rileggo da zero: i doppioni si riconoscono dall'eventId
      if (res.ok) for (const it of res.items) {
        this.openOne(it.env);
        this.cursors.set(ck, { epoch: res.epoch, offset: it.offset, hash: it.hash });
      }
      for (const env of r.takeMailbox(s)) this.openOne(env);
      const seen = this.cps.get(g) ?? new Map<Hash, Checkpoint>();
      compared = true; // accesso concesso: i miei riepiloghi su questo relay li vedo (anche se non ce n'è nessuno)
      for (const c of r.checkpoints(s, g)) {
        if (c.device === this.me) {
          // seconda difesa di I9: il MIO ultimo riepilogo mostra eventi miei che il database non ha più
          if ((c.body.heads[this.me] ?? []).some((h) => !this.d.store.has(h))) { this.noSign.add(g); this.alert('database più vecchio delle mie firme: non firmo più finché non mi riarruoli con le 24 parole'); }
          if ((this.cpCounter.get(g) ?? 0) < c.counter) this.cpCounter.set(g, c.counter);
          continue;
        }
        if (!c.wraps.includes(this.me)) continue;
        const old = seen.get(c.device);
        if (!old || c.counter > old.counter) seen.set(c.device, c); // contatore non superiore all'ultimo visto: ignorato
      }
      this.cps.set(g, seen);
    }
    this.syncIdentity(g); // ora conosco meglio i membri
    for (const e of this.outbox(g)) if (this.delivery(g, e.id).replicated) this.closed.add(e.id);
    // se cambiano i membri (per esempio esce l'unico che attestava un mio evento), riapro l'outbox di ciò che non
    // risulta più replicato, così lo ripubblico prima che la busta scada (review C7-03)
    const who = this.st(g).currentMembers.join(',');
    if (this.membersSeen.get(g) !== who) {
      this.membersSeen.set(g, who);
      const cg = findCreateGroup(this.d.store, g);
      for (const id of [...this.closed]) {
        const e = this.d.store.get(id);
        if (e && (e.h.groupId === g || e === cg) && !this.delivery(g, id).replicated) this.closed.delete(id);
      }
    }
    return compared;
  }

  private validCps(g: string): Checkpoint[] { return [...(this.cps.get(g)?.values() ?? [])].filter((c) => c.expiresAt > this.net.clock.now); }

  /** pubblica il proprio riepilogo. Senza registro (dispositivo appena recuperato) è vuoto e cifrato per gli utenti della lista. */
  publishCheckpoint(g: string) {
    const st = this.st(g);
    const body = checkpointBody(this.d.store, g, st);
    if (canon(body).length > LIMITS.checkpointBytes) this.alert('il riepilogo supera il limite anche dopo i tagli: gli altri non potranno confrontarsi con questo telefono');
    let counter = 0; // un solo numero per questa pubblicazione, lo stesso su tutti i relay
    for (const r of this.relaysOf(g)) {
      const s = this.sess(r);
      if (!s.ok(g)) continue;
      let wraps = this.recipients(g);
      if (!st.exists) {
        const id = this.ident();
        const users = r.readList(s, g)?.users ?? [];
        wraps = [...id.devices.values()].filter((x) => users.includes(x.userId) && id.access(x.deviceId) === 'active').map((x) => x.deviceId).sort();
      }
      const key = r.id + '|' + g;
      const sig = canon({ body, wraps });
      // a ogni collegamento lo ripubblico con la data di adesso: così gli altri sanno che mi sono collegato DOPO un certo evento
      if (this.cpLast.get(key) === sig && this.cpAt.get(key) === this.net.clock.now) continue;
      // un solo contatore per gruppo, lo stesso su tutti i relay: chi mi legge da due relay sa qual è il più recente
      counter ||= (this.cpCounter.get(g) ?? 0) + 1;
      const res = r.putCheckpoint(s, { groupId: g, device: this.me, counter, ttl: LIMITS.checkpointDays * DAY, wraps, body });
      if (res.ok) { this.cpCounter.set(g, counter); this.cpLast.set(key, sig); this.cpAt.set(key, this.net.clock.now); }
    }
    // S7: la richiesta di storico è il riepilogo stesso; dopo 7 giorni senza risposta lo si dice all'utente
    if (!st.exists) {
      if (!this.asked.has(g)) this.asked.set(g, this.net.clock.now);
      else if (this.net.clock.now - this.asked.get(g)! >= 7 * DAY) this.alert('nessun altro dispositivo si è ancora collegato');
    } else this.asked.delete(g);
  }

  /** S6: i tre stati di consegna di un evento, basati solo su riepiloghi che lo coprono (mai sull'assenza di notizie) */
  delivery(g: string, eventId: Hash): Delivery {
    const e = this.d.store.get(eventId)!;
    const st = this.st(g);
    const id = this.ident();
    const targets = this.recipients(g).filter((x) => x !== this.me);
    const cps = new Map(this.validCps(g).map((c) => [c.device, c]));
    const myRoots = e.h.signer.kind === 'root' ? rootSummary(this.d.store, g, st) : undefined;
    let reached = 0, waiting = 0, inactive = 0, replicated = false;
    const others = st.exists ? st.currentMembers.filter((u) => u !== this.user.userId) : [];
    for (const t of targets) {
      const c = cps.get(t);
      if (!c) { inactive++; continue; }
      if (covers(c.body, e, this.d.store, myRoots)) {
        reached++;
        const tu = id.devices.get(t)!.userId;
        if (tu !== this.user.userId || others.length === 0) replicated = true;
      } else waiting++;
    }
    return { saved: true, replicated, reached, waiting, inactive, total: targets.length, deliveredToAll: targets.length > 0 && reached === targets.length };
  }

  /** S5/S7: mando nella casella di un altro dispositivo ciò che il suo riepilogo mostra che gli manca */
  help(g: string): number {
    const st = this.st(g);
    if (!st.exists) return 0;
    const id = this.ident();
    let sent = 0;
    const cg = findCreateGroup(this.d.store, g)!;
    const mine = [cg, ...[...this.d.store.values()].filter((e) => e.h.groupId === g && st.events.get(e.id)?.status === 'evaluated')];
    // in ordine causale (prima ciò che viene citato): se la quota della casella fa arrivare lo storico a rate, ogni
    // rata si può valutare subito, e il riepilogo successivo chiede la rata dopo (review V7-10)
    mine.splice(0, mine.length, ...causalOrder(mine));
    const myRoots = rootSummary(this.d.store, g, st);
    const mineId: Record<string, Ev[]> = {};
    for (const u of identityUsers(st))
      mineId[u] = chainOf(this.d.store, u).sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const r of this.ownRelays(g)) {
      const s = this.sess(r);
      if (!s.ok(g)) continue;
      for (const c of this.validCps(g)) {
        // rispondo solo a chi, secondo il MIO registro, è un dispositivo attivo di un membro attuale
        const dv = id.devices.get(c.device);
        if (!dv || id.access(c.device) !== 'active' || !st.currentMembers.includes(dv.userId)) continue;
        // elenco degli eventi radice troppo lungo per stare nel riepilogo: se il suo conto è diverso dal mio, gli mando i miei (una volta)
        const longRoots = !c.body.roots.ids;
        // un evento che risulta scoperto solo per la soglia "oltre i testi mancanti" (noErasableFrom) si manda una volta
        // sola a quel dispositivo, non a ogni suo riepilogo nuovo: altrimenti partirebbero buste per sempre (attacco T-04)
        const beyond = (e: Ev) => { const d = signerDevice(e); const f = d ? c.body.noErasableFrom?.[d] : undefined; return f !== undefined && e.h.erasableHash !== undefined && (e.h.seq ?? 0) >= f; };
        // (una volta per ogni suo conto diverso degli eventi radice, non una volta per sempre: red team RTC-23)
        const key = (e: Ev) => (longRoots && !signerDevice(e) && e !== cg ? `${c.device}|radici|${c.body.roots.count}|${c.body.roots.hash}|${e.id}` : beyond(e) ? `${c.device}|testo|${e.id}` : `${c.device}|${c.counter}|${e.id}`);
        const todo = mine.filter((e) => {
          if (covers(c.body, e, this.d.store, myRoots)) return false;
          // gli manca il testo e non l'ho nemmeno io: non c'è nulla da rispedire
          if (e.h.erasableHash !== undefined && e.erasable === undefined) return false;
          // il suo riepilogo è più vecchio dell'evento: non dice che gli manca, dice solo che non si è ancora collegato.
          // Mando solo ciò che gli manca ANCHE DOPO essersi collegato (busta scaduta, senza wrap per lui, o nascosta dal relay).
          if (c.at <= (this.avail.get(e.id) ?? 0)) return false;
          if (this.outboxHas(e) && !this.avail.has(e.id)) return false; // mio e non ancora pubblicato: prima lo pubblico
          return !this.helped.has(key(e));
        });
        // identità: se il suo riepilogo di una catena è diverso dal mio, gli mando gli eventi d'identità che ho (per esempio un blocco che il relay nasconde)
        for (const u of Object.keys(mineId)) {
          const his = c.body.identity[u];
          if (st.exists && c.body.hasCreateGroup && his && his.count === mineId[u].length && his.hash === H('ids', ...mineId[u].map((e) => e.id))) continue;
          for (const e of mineId[u]) if (!this.helped.has(`${c.device}|${c.counter}|id|${e.id}`)) todo.unshift(e);
        }
        if (!todo.length) continue;
        if (!r.reserve(s, c.device, c.counter).ok) continue; // sta già rispondendo un altro: aspetto
        for (const e of todo) {
          if (!r.postMailbox(s, c.device, this.envelope(g, e, [c.device])).ok) break;
          this.helped.add(e.h.family === 'identity' ? `${c.device}|${c.counter}|id|${e.id}` : key(e)); sent++;
        }
      }
    }
    return sent;
  }

  /** un giro completo, come fa l'app quando si collega */
  sync(g: string) { this.pull(g); this.push(g); this.publishCheckpoint(g); this.help(g); this.checkList(g); this.pull(g); this.publishCheckpoint(g); }

  /** S7: quanto posso fidarmi di avere tutto. Mai "completo". */
  historyStatus(g: string): HistoryStatus {
    const st = this.st(g);
    const id = this.ident();
    // una fonte è il riepilogo NON vuoto di un dispositivo attivo di un altro membro attuale (secondo il mio registro, se ne ho uno)
    const sources = this.validCps(g).filter((c) => { const u = id.devices.get(c.device)?.userId; return u !== undefined && u !== this.user.userId && c.body.hasCreateGroup && id.access(c.device) === 'active' && (!st.exists || st.currentMembers.includes(u)); });
    if (!sources.length) return 'non verificabile, nessuna fonte';
    const pending = [...st.events.values()].some((v) => v.status === 'pending');
    // una fonte con più eventi radice, o con una catena d'identità più lunga della mia (o lunga uguale ma diversa),
    // dice che mi manca qualcosa anche quando il riepilogo non elenca gli id (review P-04, red team RTC-23)
    const myRoots = rootSummary(this.d.store, g, st);
    const myId = (u: string) => { const ids = chainOf(this.d.store, u).map((e) => e.id).sort(); return { count: ids.length, hash: H('ids', ...ids) }; };
    // qualunque differenza conta: una fonte con MENO eventi può avere proprio quello che manca a me (audit NUOVO-05)
    const ahead = (his: { count: number; hash: string }, mine: { count: number; hash: string }) => his.hash !== mine.hash;
    const unknownHead = sources.some((c) => (!st.exists && c.body.hasCreateGroup) || Object.values(c.body.heads).some((hs) => hs.some((h) => !this.d.store.has(h)))
      || (c.body.roots.ids ? c.body.roots.ids.some((h) => !this.d.store.has(h)) : ahead(c.body.roots, myRoots))
      || Object.entries(c.body.identity).some(([u, sum]) => ahead(sum, myId(u))));
    const noText = [...this.d.store.values()].some((e) => e.h.groupId === g && e.h.erasableHash !== undefined && e.erasable === undefined);
    if (!st.exists || st.knownGaps.length || pending || unknownHead || noText) return 'con lacune note';
    const n = new Set(sources.map((c) => id.devices.get(c.device)!.userId)).size;
    return n === 1 ? 'allineato a una sola fonte' : `allineato a ${n} fonti`;
  }

  // ------------------------------------------------------------------ S1 lista d'accesso (client del proprietario)
  /** la lista ricavata dal MIO registro: chi occupa un posto nel punto più recente */
  private wantedUsers(st: GroupState): string[] { return [...new Set([...st.seats.values()].map((s) => s.holder).filter((u): u is string => !!u))].sort(); }
  /** Pubblica la lista. Una lista che TOGLIE utenti parte solo con una conferma esplicita del proprietario. */
  publishList(g: string, o: { confirmRemovals?: boolean; root?: User; counter?: number; users?: string[]; keepListed?: boolean } = {}): { ok: boolean; why?: string } {
    const st = this.st(g);
    let all = true;
    let why: string | undefined;
    for (const r of this.ownRelays(g)) {
      const cur = r.readList(this.sess(r), g);
      // keepListed: aggiunge chi manca e lascia per ora chi c'è, relay per relay (audit TEL-05, NUOVO-06)
      const users = o.users ?? (o.keepListed ? [...new Set([...(cur?.users ?? []), ...this.wantedUsers(st)])].sort() : this.wantedUsers(st));
      if (cur && cur.users.some((u) => !users.includes(u)) && !o.confirmRemovals) { this.alert('la lista corretta toglierebbe utenti: serve la conferma del proprietario'); all = false; why = 'serve conferma'; continue; }
      const cg = findCreateGroup(this.d.store, g);
      const l: AccessList = {
        groupId: g, relayId: r.id, users, counter: o.counter ?? (cur ? cur.counter + 1 : 0), prevHash: cur ? listHash(cur) : null, fromLink: st.path[st.path.length - 1],
        signer: o.root ? { kind: 'root', userId: o.root.userId, rootPub: o.root.rootPub } : { kind: 'device', deviceId: this.me }, sig: '',
      };
      if (!cur && cg) l.card = { creator: st.owner!, createGroupId: cg.id };
      const former = [...new Set(st.intervals.map((iv) => iv.user))].filter((u) => !users.includes(u)).sort();
      if (former.length) l.former = former;
      l.sig = o.root ? o.root.rootSignRaw(listHash(l)) : this.d.signRaw(listHash(l));
      if (cur) this.farewell(g, r, cur.users.filter((u) => !users.includes(u)));
      const res = r.publishList(l, cur ? [] : chainOf(this.d.store, this.user.userId));
      if (!res.ok) { all = false; why = res.why; } else { r.admitted(g); this.listSeen.set(r.id + '|' + g, l.counter); }
    }
    return { ok: all, why };
  }
  /**
   * Avviso di rimozione: PRIMA di pubblicare una lista che toglie qualcuno, gli lascio in casella il registro fino al punto
   * in cui esce (con ciò che serve a valutarlo), cifrato per i suoi dispositivi attivi. È l'ultima busta che riceve.
   * Vale solo per chi, secondo il MIO registro, è stato davvero membro: a un intruso aggiunto da un ladro non mando nulla.
   */
  private farewell(g: string, r: VirtualRelay, leaving: string[]) {
    const st = this.st(g);
    if (!st.exists || !leaving.length) return;
    const s = this.sess(r);
    if (!s.ok(g)) return;
    const id = this.ident();
    const cg = findCreateGroup(this.d.store, g);
    const cps = new Map(this.validCps(g).map((c) => [c.device, c]));
    for (const u of leaving) {
      if (st.currentMembers.includes(u)) continue;
      // l'anello del registro con cui questa persona esce per l'ultima volta: l'avviso arriva fin lì, non oltre
      const last = st.intervals.filter((i) => i.user === u && i.end !== null).sort((a, b) => b.end! - a.end!)[0];
      if (!last || st.intervals.some((i) => i.user === u && i.end === null)) continue;
      const exit = st.path[last.end!];
      if (!exit) continue;
      const need = new Set<Hash>([...st.past(exit), exit]);
      // con le catene d'identità di chi ha firmato quegli eventi: dopo la lista nuova il relay non gliele fa più leggere,
      // e senza di loro un telefono nuovo o un membro entrato nel frattempo restano "da verificare" (review P-03)
      const groupEvs = [...this.d.store.values()].filter((e) => need.has(e.id) || e === cg);
      const signers = new Set<string>(groupEvs.map((e) => (e.h.signer.kind === 'root' ? e.h.signer.userId : id.devices.get(e.h.signer.deviceId)?.userId)).filter((u): u is string => !!u));
      const evs = [...[...signers].flatMap((u) => chainOf(this.d.store, u)), ...groupEvs];
      for (const dv of id.devices.values()) {
        if (dv.userId !== u || id.access(dv.deviceId) !== 'active') continue;
        const c = cps.get(dv.deviceId);
        for (const e of evs) {
          const k = `${r.id}|${dv.deviceId}|${e.id}`;
          if (this.farewelled.has(k) || (c && covers(c.body, e, this.d.store))) continue;
          if (r.postMailbox(s, dv.deviceId, this.envelope(g, e, [dv.deviceId])).ok) this.farewelled.add(k);
        }
      }
    }
  }
  /** Cosa cambierebbe sul relay pubblicando ora la lista ricavata dal mio registro: l'app lo mostra al proprietario prima di chiedere conferma (per esempio subito dopo un blocco). */
  listDiff(g: string): { entering: string[]; leaving: string[] } {
    const want = this.wantedUsers(this.st(g));
    const entering = new Set<string>(), leaving = new Set<string>();
    for (const r of this.ownRelays(g)) {
      const cur = r.readList(this.sess(r), g)?.users ?? [];
      for (const u of want) if (!cur.includes(u)) entering.add(u);
      for (const u of cur) if (!want.includes(u)) leaving.add(u);
    }
    return { entering: [...entering].sort(), leaving: [...leaving].sort() };
  }
  /** S8, aiuto alla decisione prima di togliere il relay vecchio: chi ha un riepilogo valido sul vecchio ne ha uno anche sul nuovo? */
  migration(g: string, oldId: string, newId: string): { device: Hash; moved: boolean }[] {
    const o = this.net.get(oldId), n = this.net.get(newId);
    if (!o || !n) return [];
    const onNew = new Set(n.checkpoints(this.sess(n), g).map((c) => c.device));
    const active = new Set(this.recipients(g));
    return o.checkpoints(this.sess(o), g).filter((c) => active.has(c.device)).map((c) => ({ device: c.device, moved: onNew.has(c.device) })).sort((a, b) => (a.device < b.device ? -1 : 1));
  }
  /** Chi ha già il gruppo usa i relay di un invito solo per farsi trovare e ricevere eventi; l'invito deve essere firmato da un dispositivo attivo di un membro attuale secondo il MIO registro, e non scaduto. */
  followInvite(inv: Invite): boolean {
    const st = this.st(inv.groupId), id = this.ident();
    const dv = id.devices.get(inv.signer);
    if (!st.exists || !dv || id.access(inv.signer) !== 'active' || !st.currentMembers.includes(dv.userId) || inv.expiresAt + LIMITS.clockSkew <= this.now()
      || inv.expiresAt > this.now() + LIMITS.inviteMaxDays * DAY + LIMITS.clockSkew || !verify(dv.signPub, inviteMsg(inv), inv.sig)) return false;
    this.hints.set(inv.groupId, [...new Set([...(this.hints.get(inv.groupId) ?? []), ...inv.relays])]);
    return true;
  }
  /** A ogni sincronizzazione: la lista del relay corrisponde al registro? Si avvisa, senza cambiare comportamento. */
  checkList(g: string) {
    const st = this.st(g);
    if (!st.exists) return;
    const iAmOwnerMain = this.user.userId === st.owner && this.ident().devices.get(this.me)?.role === 'principal' && this.ident().access(this.me) === 'active';
    for (const r of this.ownRelays(g)) {
      const l = r.readList(this.sess(r), g);
      if (!l) {
        // il relay ha perso tutto (o è nuovo): il telefono del proprietario rimette scheda e lista
        if (iAmOwnerMain && !st.registryGaps.length) { this.alert(`il relay ${r.id} non ha più la lista d'accesso: ripubblicata`); this.publishList(g); }
        continue;
      }
      const k = r.id + '|' + g;
      const seen = this.listSeen.get(k);
      let wrong = false;
      if (seen !== undefined && l.counter < seen) { this.alert(`il relay ${r.id} è tornato a una lista vecchia`); wrong = true; }
      else this.listSeen.set(k, l.counter);
      const view = st.events.get(l.fromLink);
      if (!st.path.includes(l.fromLink)) { if (view) { this.alert('la lista d\'accesso è ricavata da un ramo nullo o senza effetto del registro'); wrong = true; } }
      else {
        const at = st.holdersAt(l.fromLink, [...st.seats.keys()]).map((x) => x[1]).filter((u): u is string => !!u).sort();
        if (canon(at) !== canon([...l.users].sort())) { this.alert('la lista d\'accesso non coincide con i membri del registro'); wrong = true; }
      }
      const want = this.wantedUsers(st);
      if (canon(want) !== canon([...l.users].sort())) wrong = true;
      // il client del proprietario rimette la lista giusta appena si collega, ma non toglie mai utenti da solo
      if (wrong && iAmOwnerMain && !st.registryGaps.length) {
        const res = this.publishList(g);
        if (!res.ok && res.why !== 'serve conferma') this.alert('non riesco a ripubblicare la lista: serve la radice (24 parole)');
      }
    }
  }

  // ------------------------------------------------------------------ S8 inviti
  invite(g: string, days = 7): Invite {
    const st = this.st(g);
    const i: Invite = { groupId: g, relays: st.relays.slice(), controlHead: st.path[st.path.length - 1], id: this.net.nonce(), expiresAt: this.now() + days * DAY, signer: this.me, sig: '' };
    if (this.noSign.has(g)) throw new Error('questo telefono non firma in questo gruppo');
    i.sig = this.d.signRaw(inviteMsg(i));
    return i;
  }
  /** codice breve da confrontare a voce: 40 bit (10 cifre esadecimali). Con 24 bit chi vede la richiesta della vittima
   *  potrebbe fabbricarsi in pochi secondi un'identità con lo stesso codice (red team R-18.3) */
  static codeOf(userId: string) { return H('code', userId).slice(0, 15); }
  get code() { return Phone.codeOf(this.user.userId); }
  requestEntry(inv: Invite): { ok: boolean; why?: string; perRelay?: Record<string, string> } {
    this.hints.set(inv.groupId, [...new Set([...(this.hints.get(inv.groupId) ?? []), ...inv.relays])]);
    const chain = chainOf(this.d.store, this.user.userId);
    // basta che UN relay accetti: il proprietario vede la richiesta lì (audit TEL-06). Si dice anche l'esito di ciascuno.
    const perRelay: Record<string, string> = {};
    let ok = false, why = 'nessun relay raggiungibile';
    for (const id of inv.relays) {
      const r = this.net.get(id);
      if (!r) continue;
      const nonce = r.challenge();
      const res = r.requestEntry(inv, this.me, chain, { nonce, sig: this.d.signRaw(H('challenge', r.id, nonce)) }, this.d.signRaw(entryMsg(inv, this.user.userId, this.me)));
      perRelay[id] = res.ok ? 'ok' : res.why;
      if (res.ok) ok = true; else why = res.why;
    }
    return ok ? { ok: true, perRelay } : { ok: false, why, perRelay };
  }
  /** solo le richieste che il MIO telefono riesce a verificare: invito di un dispositivo attivo di un membro attuale secondo
   *  il mio registro, per questo gruppo, non scaduto, e richiesta firmata da un dispositivo di chi chiede (RTC-20) */
  pendingRequests(g: string): (EntryRequest & { code: string })[] {
    return this.ownRelays(g).flatMap((r) => r.requests(this.sess(r), g).filter((q) => this.requestValid(g, r, q))).map((q) => ({ ...q, code: Phone.codeOf(q.userId) }));
  }
  private requestValid(g: string, r: VirtualRelay, q: EntryRequest): boolean {
    const st = this.st(g), id = this.ident(), inv = q.invite;
    if (!st.exists || !inv || !q.sig || inv.groupId !== g || inv.id !== q.inviteId) return false;
    const dv = id.devices.get(inv.signer);
    if (!dv || id.access(inv.signer) !== 'active' || !st.currentMembers.includes(dv.userId) || !verify(dv.signPub, inviteMsg(inv), inv.sig)) return false;
    if (inv.expiresAt + LIMITS.clockSkew <= this.now() || inv.expiresAt > this.now() + LIMITS.inviteMaxDays * DAY + LIMITS.clockSkew) return false;
    // la chiave del dispositivo di chi chiede si ricava dalla sua catena d'identità, che si verifica da sola
    const theirs = evalIdentity([...chainOf(this.d.store, q.userId), ...r.readIdentity(this.sess(r), q.userId)]);
    const nd = theirs.devices.get(q.deviceId);
    return !!nd && nd.userId === q.userId && verify(nd.signPub, entryMsg(inv, q.userId, q.deviceId), q.sig);
  }
  /** il proprietario ammette: legge dal relay la catena d'identità di chi chiede, firma l'AddMember e pubblica la nuova lista */
  admit(g: string, req: EntryRequest, memberId: string): { ok: boolean; why?: string } {
    const st0 = this.st(g);
    // con anelli del registro in attesa non si firma un ingresso (C3, E6); a gruppo pieno l'ingresso non avrebbe effetto (C10)
    if (!st0.exists || st0.registryGaps.length) return { ok: false, why: 'registro con lacune: prima va completato' };
    if ([...st0.seats.values()].filter((x) => x.holder).length >= MAX_MEMBERS) return { ok: false, why: 'gruppo pieno' };
    if (!this.ownRelays(g).some((r) => this.requestValid(g, r, req))) return { ok: false, why: 'richiesta non verificabile: invito o firma non validi' };
    for (const r of this.relaysOf(g)) for (const e of r.readIdentity(this.sess(r), req.userId)) this.d.add(e);
    this.signed(g, () => this.d.addMember(g, memberId, { userId: req.userId } as User));
    if (!this.st(g).currentMembers.includes(req.userId)) return { ok: false, why: 'ingresso senza effetto' };
    // S8.2: AddMember E nuova lista. Se c'è una rimozione non ancora confermata, la lista intera non parte: allora
    // pubblico intanto una lista che AGGIUNGE il nuovo membro e lascia per ora chi è in uscita (audit TEL-05)
    let res = this.publishList(g);
    if (!res.ok) res = this.publishList(g, { keepListed: true });
    this.push(g);
    return res;
  }
  /** per il processo che firma: membro attuale senza aggiornamenti in sospeso, oppure creatore prima del primo AddMember (S8.5, E9) */
  mayStartSigning(g: string): boolean {
    const st = this.st(g);
    if (st.exists && st.currentMembers.includes(this.user.userId)) return st.toUpdate.length === 0;
    const cg = findCreateGroup(this.d.store, g);
    return st.exists && !!cg && signerDevice(cg) === this.me && !st.currentMembers.length;
  }
  /** un membro non firma né pubblica nulla finché non ha valutato il proprio AddMember efficace */
  canSign(g: string): boolean { const st = this.st(g); return st.exists && st.currentMembers.includes(this.user.userId) && !this.noSign.has(g) && st.toUpdate.length === 0; }

  // ------------------------------------------------------------------ S9 manifest
  /** dopo la validazione, ogni voce di un manifest finisce in una di tre scatole */
  groupKind(g: string): 'gruppo attuale' | 'gruppo passato' | 'indizio scaduto' {
    const st = this.st(g);
    if (!st.exists) return 'indizio scaduto';
    return st.currentMembers.includes(this.user.userId) ? 'gruppo attuale' : 'gruppo passato';
  }
  writeManifest(groups: string[]) {
    const id = this.ident();
    const own = [...id.devices.values()].filter((x) => x.userId === this.user.userId && id.access(x.deviceId) === 'active').map((x) => x.deviceId);
    const m: Manifest = {
      user: this.user.userId, device: this.me, counter: ++this.manifestCounter, writtenAt: this.net.clock.now,
      groups: groups.map((g) => ({ groupId: g, relays: this.st(g).exists ? this.st(g).relays.slice() : (this.hints.get(g) ?? []) })), recipients: [...own, 'recovery:' + this.user.userId],
    };
    const where = new Set<string>([...this.net.bootstrap, ...m.groups.flatMap((x) => x.relays)]);
    const out: Record<string, boolean> = {};
    for (const rid of where) {
      const r = this.net.get(rid);
      if (!r) continue;
      const mine = chainOf(this.d.store, this.user.userId).sort((a, b) => Number(b.h.type === 'BlockDevice') - Number(a.h.type === 'BlockDevice'));
      for (const e of mine) r.depositIdentity(e, false, mine);
      const nonce = r.challenge();
      out[rid] = r.putManifest(m, { nonce, sig: this.d.signRaw(H('challenge', r.id, nonce)) }).ok;
    }
    return out;
  }
}

/**
 * Installazione nuova con le sole 24 parole (§13): stessa identità, dispositivo NUOVO. Legge catena d'identità e manifest
 * dai relay che riesce a raggiungere (elenco iniziale + indirizzi che l'utente si era annotato). I gruppi trovati sono indizi.
 */
export function recoverWithWords(user: User, net: Net, extraRelays: string[] = []): { phone: Phone; groups: string[] } {
  const d = user.addDevice();
  const phone = new Phone(d, net);
  for (const rid of new Set([...net.bootstrap, ...extraRelays])) {
    const r = net.get(rid);
    if (!r) continue;
    const nonce = r.challenge();
    for (const e of r.readIdentityAsRoot(user.userId, { rootPub: user.rootPub, nonce, sig: user.rootSignRaw(H('challenge', r.id, nonce)) })) d.add(e);
  }
  const found = readManifestsWithWords(user, net, extraRelays);
  for (const [g, relays] of found) phone.hints.set(g, relays);
  return { phone, groups: [...found.keys()].sort() };
}

/** Recupero con le sole 24 parole (§13): l'unione dei manifest trovati sui relay raggiungibili. Ogni voce è solo un indizio. */
export function readManifestsWithWords(user: User, net: Net, extraRelays: string[] = []): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const rid of new Set([...net.bootstrap, ...extraRelays])) {
    const r = net.get(rid);
    if (!r) continue;
    const nonce = r.challenge();
    for (const m of r.manifests(user.userId, { rootPub: user.rootPub, nonce, sig: user.rootSignRaw(H('challenge', r.id, nonce)) }))
      for (const gr of m.groups) groups.set(gr.groupId, [...new Set([...(groups.get(gr.groupId) ?? []), ...gr.relays])]);
  }
  return groups;
}
