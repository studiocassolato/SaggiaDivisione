// Il RELAY FINTO: il "postino" del protocollo (§10), con il tempo simulato.
// Non capisce nulla dei contenuti: conserva buste chiuse fino alla scadenza, decide chi può
// entrare guardando solo identità e lista d'accesso, tiene un riepilogo per dispositivo.
// Si può anche farlo comportare male (nascondere, tornare indietro, perdere tutto) per provare
// che i telefoni se la cavano lo stesso.
import { eventIdOf, groupIdOf, userIdOf, verify } from '../core/crypto.js';
import { evalIdentity, shaped, wellFormed, type Identity } from '../core/evaluate.js';
import { H, canon } from '../core/hash.js';
import type { Ev, Hash, Signer } from '../core/types.js';

export const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
export class Clock {
  now = 0;
  advance(ms: number) { this.now += ms; }
}

export const LIMITS = {
  envelopeMinDays: 7, envelopeMaxDays: 90, wraps: 64, checkpointDays: 90, checkpointBytes: 64_000,
  addDevicePer30d: 8, extraBlocksPer30d: 4, envPerDeviceHour: 600, envPerUserDay: 5000,
  mailboxBytes: 200_000_000, requestsPerInvite: 5, pendingPerInviter: 10, inviteMaxDays: 7,
  manifestBytes: 16_000, manifestMonths: 36, reservationIdle: 60 * SEC, reservationWait: 10 * MIN,
  clockSkew: 5 * MIN, // tolleranza sull'orologio di chi scrive, dove resta una data (inviti)
};

export interface AccessList {
  groupId: string; relayId: string; users: string[]; counter: number; prevHash: Hash | null;
  fromLink: Hash; // anello del registro da cui è ricavata (opaco per il relay)
  card?: { creator: string; createGroupId: Hash }; // solo con la prima lista
  former?: string[]; // ex membri secondo il registro: non entrano, ma possono depositare blocchi e la loro identità resta leggibile (S0, S5)
  signer: Signer; sig: string;
}
export const listHash = (l: AccessList) => H('list', canon({ ...l, sig: undefined }));

export interface Envelope {
  groupId: string; sender: Hash;
  ttl: number; // durata scelta da chi scrive (ms): il telefono non dichiara date (red team RTC-06)
  expiresAt?: number; // la mette il relay, con il suo orologio, quando accetta la busta
  wraps: Hash[]; // dispositivi che possono aprirla (nel protocollo vero: chiavi sigillate, senza nomi)
  event: Ev; // "cifrato": lo legge solo chi sta in wraps (vedi open())
  blocks?: Ev[]; // "cifrati" con l'evento: i BlockDevice che il mittente conosce per i telefoni dei membri (S3)
  nonce: string;
}
export const envHash = (e: Envelope) => H('env', canon({ g: e.groupId, s: e.sender, x: e.ttl, w: e.wraps, e: e.event.id, er: e.event.erasable !== undefined, b: (e.blocks ?? []).map((x) => x.id), n: e.nonce }));
/** Aprire una busta: riesce solo a un dispositivo per cui esiste un wrap. */
export const open = (env: Envelope, deviceId: Hash): Ev | null => (env.wraps.includes(deviceId) ? env.event : null);

export interface CheckpointBody {
  hasCreateGroup: boolean;
  heads: Record<Hash, Hash[]>; // per dispositivo autore: teste della catena possedute e valutate
  noErasable: Record<Hash, Hash[]>; // per dispositivo autore: eventi posseduti senza il testo dichiarato (max 8)
  noErasableFrom?: Record<Hash, number>; // se ne mancano più di 8: dal `seq` del nono in poi, un evento che dichiara un testo non è coperto
  roots: { ids?: Hash[]; count: number; hash: Hash }; // eventi firmati da radici
  identity: Record<string, { count: number; hash: Hash }>; // per membro: riepilogo della catena d'identità
}
/** `at` ed `expiresAt` li mette il relay quando accetta il riepilogo; chi scrive dichiara solo la durata (`ttl`). */
export interface Checkpoint { groupId: string; device: Hash; counter: number; ttl: number; at: number; expiresAt: number; wraps: Hash[]; body: CheckpointBody }
export type CheckpointIn = Omit<Checkpoint, 'at' | 'expiresAt'> & { at?: number; expiresAt?: number };

export interface Invite { groupId: string; relays: string[]; controlHead: Hash; id: string; expiresAt: number; signer: Hash; sig: string }
export const inviteMsg = (i: Invite) => H('invite', canon({ ...i, sig: undefined }));
/** richiesta d'ingresso: porta l'invito ed è firmata dal dispositivo di chi entra, così il telefono del proprietario la
 *  verifica da sé e non si fida del relay (red team RTC-20, modello Tamarin 2) */
export interface EntryRequest { groupId: string; inviteId: string; inviter: string; userId: string; deviceId: Hash; expiresAt: number; invite?: Invite; sig?: string }
export const entryMsg = (inv: Invite, userId: string, deviceId: Hash) => H('ingresso', inviteMsg(inv), userId, deviceId);

export interface Manifest { user: string; device: Hash; counter: number; groups: { groupId: string; relays: string[] }[]; recipients: string[]; writtenAt: number }

export type Refusal = { ok: false; why: string };
export type Ok<T = {}> = { ok: true } & T;
const no = (why: string): Refusal => ({ ok: false, why });

interface LogEntry { hash: Hash; env: Envelope | null }
interface State {
  identity: Map<string, Map<Hash, Ev>>;
  idTimes: { user: string; kind: string; target?: Hash; at: number }[];
  lists: Map<string, AccessList>;
  cards: Map<string, { creator: string; createGroupId: Hash }>;
  logs: Map<string, { epoch: string; entries: LogEntry[] }>;
  sent: { device: Hash; user: string; at: number }[];
  checkpoints: Map<string, Map<Hash, Checkpoint>>;
  mailboxes: Map<Hash, { env: Envelope; from: string; bytes: number }[]>;
  mailboxUsed: Map<string, number>;
  reservations: Map<Hash, { user: string; counter: number; at: number; last: number }>;
  /** per casella: chi ha avuto l'ultimo turno e chi l'ha chiesto mentre era occupato */
  turns: Map<Hash, { last: string; wanted: Record<string, number> }>;
  lapsed: Set<string>;
  requests: EntryRequest[];
  manifests: Map<string, Map<Hash, Manifest>>;
  waitingChains: Map<string, number>; // userId in sala d'attesa -> scadenza della richiesta
  /** per gruppo, gli utenti che sono stati almeno una volta in una sua lista (S0: le loro catene restano utili al gruppo) */
  everListed: Map<string, Set<string>>;
  /** per gruppo, gli utenti che si sono collegati con un dispositivo ammesso */
  joined: Map<string, Set<string>>;
}

export class VirtualRelay {
  private s: State = this.fresh();
  /** guasti simulati */
  hiddenIdentity = new Set<Hash>(); // eventi d'identità che il relay "perde" o nasconde
  withhold: ((env: Envelope, reader: Hash) => boolean) | null = null; // buste del registro che non consegna a quel lettore
  dropMailbox: ((env: Envelope, target: Hash) => boolean) | null = null; // buste che fa sparire dalle caselle
  private epochN = 0;
  /** sessioni aperte da QUESTO relay dopo una challenge firmata: un oggetto costruito a mano non vale */
  private sessions = new WeakSet<Session>();
  private issued = new Set<string>(); // challenge emesse e non ancora usate (monouso)
  private nonceN = 0;
  /** una challenge nuova: casuale, monouso, legata a questo relay */
  challenge(): string { const n = `${this.id}/c${++this.nonceN}/${this.clock.now}`; this.issued.add(n); return n; }
  private spend(nonce: string): boolean { return this.issued.delete(nonce); }
  private sok(s: Session, g: string) {
    const ok = this.sessions.has(s) && this.admits(s.deviceId, g, s.proof);
    // chi è entrato davvero in un gruppo (si è collegato con un dispositivo ammesso): solo così due utenti sono
    // "nello stesso gruppo" per caselle e catene d'identità. Una lista non basta: chiunque crea un gruppo e ci scrive
    // dentro chi vuole (attacco T-05)
    if (ok) { const u = this.userOfDevice(s.deviceId); if (u) { const j = this.s.joined.get(g) ?? new Set<string>(); j.add(u); this.s.joined.set(g, j); } }
    return ok;
  }
  private sknown(s: Session) { return this.sessions.has(s) && this.knownDevice(s.deviceId, s.proof); }
  private sany(s: Session) { return this.sessions.has(s) && [...this.s.lists.keys()].some((g) => this.admits(s.deviceId, g, s.proof)); }
  /** un relay può accettare identità e manifest di chiunque (elenco iniziale dell'app) oppure solo dei membri dei suoi gruppi */
  constructor(readonly id: string, readonly clock: Clock, readonly open = false) {}

  private fresh(): State {
    return { identity: new Map(), idTimes: [], lists: new Map(), cards: new Map(), logs: new Map(), sent: [], checkpoints: new Map(), mailboxes: new Map(),
      mailboxUsed: new Map(), reservations: new Map(), turns: new Map(), lapsed: new Set(), requests: [], manifests: new Map(), waitingChains: new Map(), everListed: new Map(), joined: new Map() };
  }
  snapshot(): unknown { return structuredClone(this.s); }
  /** il relay torna a uno stato vecchio (ripristino da un backup, o malafede) */
  rollback(snap: unknown) { this.s = structuredClone(snap as State); }
  /** il relay perde tutto */
  wipe() { this.s = this.fresh(); }

  // ------------------------------------------------------------------ S0 identità
  private ident(): Identity { const all: Ev[] = []; for (const m of this.s.identity.values()) for (const e of m.values()) if (!this.hiddenIdentity.has(e.id)) all.push(e); return evalIdentity(all); }
  /** il relay perde davvero un evento d'identità (guasto) */
  loseIdentity(id: Hash) { for (const m of this.s.identity.values()) m.delete(id); }
  private userOfDevice(dev: Hash): string | undefined { return this.ident().devices.get(dev)?.userId; }
  /** un ex membro resta "conosciuto": il blocco del telefono che gli hanno rubato mentre era nel gruppo deve
   *  poter arrivare al gruppo anche dopo la sua uscita (review V7-08, red team R-15) */
  private wasListed(u: string): boolean { return [...this.s.everListed.values()].some((x) => x.has(u)); }
  private knowsUser(u: string): boolean { return this.open || [...this.s.lists.values()].some((l) => l.users.includes(u)) || this.wasListed(u) || (this.s.waitingChains.get(u) ?? -1) >= this.clock.now; }

  /**
   * `batch`: il resto della catena che il chiamante sta depositando insieme (sala d'attesa, prima lista, ripubblicazione).
   * Serve perché un blocco si accetta solo se il relay conosce il dispositivo bloccato, e i blocchi si depositano per primi.
   */
  depositIdentity(e: Ev, creating = false, batch: Ev[] = []): Ok | Refusal {
    if (!shaped(e) || !wellFormed(e.h)) return no('evento scritto male');
    const s = e.h.signer;
    if (e.h.family !== 'identity' || s.kind !== 'root' || userIdOf(s.rootPub) !== s.userId || e.h.groupId !== s.userId || !verify(s.rootPub, e.id, e.sig)) return no('non verifica sotto la radice di quell\'utente');
    if (e.id !== eventIdOf(e.h)) return no('identificativo che non corrisponde al contenuto');
    if (!creating && !this.knowsUser(s.userId)) return no('utente sconosciuto a questo relay');
    const chain = this.s.identity.get(s.userId) ?? new Map<Hash, Ev>();
    if (chain.has(e.id) || this.hiddenIdentity.has(e.id)) return { ok: true }; // un relay in malafede dice "ricevuto" e continua a nasconderlo
    const since = this.clock.now - 30 * DAY;
    // il relay conserva solo i tipi d'identità che conosce, nella forma giusta: niente "spazzatura" illimitata sulla catena (audit A-4.1.4b)
    if (e.h.type !== 'AddDevice' && e.h.type !== 'BlockDevice') return no('tipo d\'identità sconosciuto a questo relay');
    const now = evalIdentity([...chain.values()]);
    const blocked = (dev?: Hash) => !!dev && (now.devices.get(dev)?.blocks.length ?? 0) > 0; // blocchi VERI, valutati come li valuta un client (audit A-4.1.4)
    if (e.h.type === 'AddDevice') {
      if (!evalIdentity([e]).devices.has(e.id)) return no('AddDevice non valido');
      // il limite conta ogni AddDevice al momento del deposito, anche se poi il dispositivo viene bloccato (attacco T-02:
      // coppie aggiungi-blocca all'infinito). Passa sempre solo l'AddDevice di un dispositivo GIÀ bloccato: così chi
      // ridiposita una catena lunga (sala d'attesa, relay che ha perso tutto) non resta fuori, depositando prima i blocchi.
      const after = evalIdentity([...chain.values(), e]);
      if (!after.devices.get(e.id)!.blocks.length) {
        if (this.s.idTimes.filter((t) => t.user === s.userId && t.kind === 'add' && t.at > since).length >= LIMITS.addDevicePer30d) return no('troppi AddDevice in 30 giorni');
        this.s.idTimes.push({ user: s.userId, kind: 'add', target: e.id, at: this.clock.now });
      }
    } else {
      const target = e.h.refs[0];
      // un blocco vale solo per un dispositivo che esiste: lo deve conoscere il relay, o deve arrivare nello stesso deposito
      const add = chain.get(target) ?? batch.find((x) => x.id === target);
      if (!add || !evalIdentity([add, e]).devices.get(target)?.blocks.length) return no('blocco di un dispositivo sconosciuto');
      // il PRIMO blocco di un dispositivo è sempre accettato, qualunque cosa sia successa prima
      if (blocked(target) || [...chain.values()].some((x) => x.h.type === 'BlockDevice' && x.h.refs[0] === target)) {
        if (this.s.idTimes.filter((t) => t.kind === 'block+' && t.target === target && t.at > since).length >= LIMITS.extraBlocksPer30d) return no('troppi blocchi ulteriori in 30 giorni');
        this.s.idTimes.push({ user: s.userId, kind: 'block+', target, at: this.clock.now });
      }
    }
    chain.set(e.id, e);
    this.s.identity.set(s.userId, chain);
    return { ok: true };
  }
  /** Catena d'identità: la legge chi condivide una lista con il titolare, il titolare stesso, e i membri di un gruppo in cui il titolare ha una richiesta d'ingresso pendente. */
  readIdentity(session: Session, user: string): Ev[] {
    if (!this.sknown(session)) return [];
    const me = this.userOfDevice(session.deviceId)!;
    const waiting = this.s.requests.some((r) => r.userId === user && this.s.lists.get(r.groupId)?.users.includes(me));
    // anche la catena di chi È STATO nella lista di un gruppo di cui chi legge fa parte ora
    const exMate = [...this.s.lists.values()].some((l) => l.users.includes(me) && !!this.s.joined.get(l.groupId)?.has(me) && !!this.s.joined.get(l.groupId)?.has(user)); // entrati davvero tutti e due (T-05)
    return me === user || this.open || this.coMembers(me, user) || waiting || exMate ? this.identityOf(user) : [];
  }
  /** ...e la radice del titolare, firmando una challenge */
  readIdentityAsRoot(user: string, proof: { rootPub: string; nonce: string; sig: string }): Ev[] {
    if (userIdOf(proof.rootPub) !== user || !verify(proof.rootPub, H('challenge', this.id, proof.nonce), proof.sig) || !this.spend(proof.nonce)) return [];
    return this.identityOf(user);
  }
  /** SOLO PER I TEST: guardare dentro il relay senza autenticarsi. Un client non la usa mai. */
  identityOf(user: string): Ev[] { return [...(this.s.identity.get(user)?.values() ?? [])].filter((e) => !this.hiddenIdentity.has(e.id)); }
  identitySummary(user: string): { count: number; hash: Hash } { const ids = this.identityOf(user).map((e) => e.id).sort(); return { count: ids.length, hash: H('ids', ...ids) }; }

  // ------------------------------------------------------------------ S1 accesso
  /** Il dispositivo firma una challenge; il relay lo ammette se è attivo e il suo utente è nella lista del gruppo. */
  admits(deviceId: Hash, groupId: string, proof: { nonce: string; sig: string }): boolean {
    const id = this.ident();
    const d = id.devices.get(deviceId);
    if (!d || id.access(deviceId) !== 'active') return false;
    if (!verify(d.signPub, H('challenge', this.id, proof.nonce), proof.sig)) return false;
    return !!this.s.lists.get(groupId)?.users.includes(d.userId);
  }
  /** dispositivo attivo che il relay conosce e che ha firmato la challenge, a prescindere dalle liste */
  knownDevice(deviceId: Hash, proof: { nonce: string; sig: string }): boolean {
    const id = this.ident();
    const d = id.devices.get(deviceId);
    return !!d && id.access(deviceId) === 'active' && verify(d.signPub, H('challenge', this.id, proof.nonce), proof.sig);
  }
  /** SOLO PER I TEST: guardare dentro il relay. Un client usa readList. */
  list(groupId: string): AccessList | undefined { return this.s.lists.get(groupId); }
  /** la lista la leggono i dispositivi che essa stessa ammette, e i dispositivi del proprietario indicato dalla scheda (devono poterla correggere) */
  readList(session: Session, groupId: string): AccessList | undefined {
    if (this.sok(session, groupId)) return this.s.lists.get(groupId);
    if (this.sknown(session) && this.userOfDevice(session.deviceId) === this.s.cards.get(groupId)?.creator) return this.s.lists.get(groupId);
    return undefined;
  }
  card(groupId: string) { return this.s.cards.get(groupId); }

  /** `chain`: con la PRIMA lista il creatore deposita anche la propria catena d'identità (si verifica da sola, come in sala d'attesa). */
  publishList(l: AccessList, chain: Ev[] = []): Ok | Refusal {
    if (l.relayId !== this.id) return no('lista firmata per un altro relay');
    const cur = this.s.lists.get(l.groupId);
    const card = this.s.cards.get(l.groupId) ?? l.card;
    if (!card) return no('manca la scheda del gruppo');
    if (groupIdOf(card.creator, card.createGroupId) !== l.groupId) return no('la scheda non corrisponde al gruppo');
    if (!l.users.includes(card.creator)) return no('lista senza il proprietario');
    if (!cur && !this.knowsUser(card.creator)) {
      const before = this.s.identity.get(card.creator);
      const keep = before ? new Map(before) : undefined;
      const times = this.s.idTimes.length; // anche i conteggi dei limiti tornano com'erano: un deposito rifiutato non consuma nulla (audit A-3.2)
      const order = [...chain].sort((a, b) => Number(b.h.type === 'BlockDevice') - Number(a.h.type === 'BlockDevice'));
      for (const e of order) if (e.h.signer.kind === 'root' && e.h.signer.userId === card.creator) this.depositIdentity(e, true, chain);
      const r = this.publishList2(l, cur, card);
      if (!r.ok) { if (keep) this.s.identity.set(card.creator, keep); else this.s.identity.delete(card.creator); this.s.idTimes.length = times; }
      return r;
    }
    return this.publishList2(l, cur, card);
  }
  private publishList2(l: AccessList, cur: AccessList | undefined, card: { creator: string; createGroupId: Hash }): Ok | Refusal {
    const id = this.ident();
    const msg = listHash(l);
    const byRoot = l.signer.kind === 'root';
    if (l.signer.kind === 'root') {
      if (l.signer.userId !== card.creator || userIdOf(l.signer.rootPub) !== card.creator || !verify(l.signer.rootPub, msg, l.sig)) return no('firma della radice non valida');
    } else {
      const d = id.devices.get(l.signer.deviceId);
      if (!d || d.userId !== card.creator || d.role !== 'principal' || id.access(l.signer.deviceId) !== 'active' || !verify(d.signPub, msg, l.sig)) return no('non firmata da un dispositivo principale valido del proprietario');
    }
    if (!cur) {
      if (l.counter !== 0 || l.prevHash !== null) return no('la prima lista ha contatore 0 e nessuna precedente');
    } else if (byRoot) {
      if (l.counter <= cur.counter) return no('la radice deve usare un contatore più alto');
    } else {
      // un dispositivo avanza di uno e deve citare la lista in vigore: così un telefono rubato non può "bruciare" il contatore
      if (l.counter !== cur.counter + 1 || l.prevHash !== listHash(cur)) return no('contatore o lista precedente non corrispondono');
    }
    this.s.cards.set(l.groupId, card);
    this.s.lists.set(l.groupId, l);
    const ever = this.s.everListed.get(l.groupId) ?? new Set<string>();
    for (const u of l.users) ever.add(u);
    // gli ex membri dichiarati dal proprietario: dopo una perdita dati il relay non li dimentica (review P-05)
    const j = this.s.joined.get(l.groupId) ?? new Set<string>();
    // gli ex membri possono depositare la propria catena (S0), ma non contano come "entrati davvero": una lista la
    // scrive chiunque crei un gruppo, e non deve aprire a un estraneo identità e caselle di altri (verifica NUOVO-01)
    for (const u of l.former ?? []) if (typeof u === 'string') ever.add(u);
    this.s.everListed.set(l.groupId, ever);
    this.s.joined.set(l.groupId, j);
    return { ok: true };
  }

  // ------------------------------------------------------------------ S2/S3 buste
  private log(g: string) { let l = this.s.logs.get(g); if (!l) { l = { epoch: `${this.id}/e${++this.epochN}`, entries: [] }; this.s.logs.set(g, l); } return l; }
  private expire() {
    for (const l of this.s.logs.values()) for (const e of l.entries) if (e.env && e.env.expiresAt! <= this.clock.now) e.env = null; // resta l'hash, sparisce la busta
    for (const m of this.s.checkpoints.values()) for (const [k, c] of m) if (c.expiresAt <= this.clock.now) m.delete(k);
    this.s.requests = this.s.requests.filter((r) => r.expiresAt > this.clock.now);
    // anche le buste nelle caselle scadono, e liberano la quota di chi le ha mandate (review V7-10)
    for (const [target, box] of this.s.mailboxes) {
      const keep = box.filter((x) => x.env.expiresAt! > this.clock.now);
      for (const x of box) if (x.env.expiresAt! <= this.clock.now) { const k = `${x.from}|${target}`; this.s.mailboxUsed.set(k, Math.max(0, (this.s.mailboxUsed.get(k) ?? 0) - x.bytes)); }
      if (keep.length) this.s.mailboxes.set(target, keep); else this.s.mailboxes.delete(target);
    }
    const mm = LIMITS.manifestMonths * 30 * DAY;
    for (const m of this.s.manifests.values()) for (const [k, x] of m) if (x.writtenAt + mm <= this.clock.now) m.delete(k);
    for (const [u, exp] of this.s.waitingChains) if (exp + 30 * DAY <= this.clock.now && !this.open && ![...this.s.lists.values()].some((l) => l.users.includes(u)) && !this.wasListed(u)) { this.s.waitingChains.delete(u); this.s.identity.delete(u); }
  }
  post(session: Session, env: Envelope): Ok | Refusal {
    if (!this.sok(session, env.groupId)) return no('accesso negato');
    if (env.sender !== session.deviceId) return no('il mittente dichiarato non è il dispositivo autenticato');
    if (typeof env.ttl !== 'number' || !(env.ttl >= LIMITS.envelopeMinDays * DAY && env.ttl <= LIMITS.envelopeMaxDays * DAY)) return no('scadenza fuori dai limiti');
    if (env.wraps.length > LIMITS.wraps) return no('troppi wrap');
    const user = this.userOfDevice(session.deviceId)!;
    if (this.s.sent.filter((x) => x.device === session.deviceId && x.at > this.clock.now - HOUR).length >= LIMITS.envPerDeviceHour) return no('quota oraria del dispositivo');
    if (this.s.sent.filter((x) => x.user === user && x.at > this.clock.now - DAY).length >= LIMITS.envPerUserDay) return no('quota giornaliera dell\'utente');
    const l = this.log(env.groupId);
    const h = envHash(env);
    if (l.entries.some((e) => e.hash === h)) return { ok: true }; // buste identiche: una volta sola
    l.entries.push({ hash: h, env: { ...env, expiresAt: this.clock.now + env.ttl } });
    this.s.sent.push({ device: session.deviceId, user, at: this.clock.now });
    return { ok: true };
  }
  /** Lettura dal punto in cui il client era arrivato. Se il punto non corrisponde più (relay tornato indietro, nuova epoch): "reset". */
  read(session: Session, g: string, cursor?: { epoch: string; offset: number; hash: Hash }): Refusal | Ok<{ reset: boolean; epoch: string; items: { offset: number; hash: Hash; env: Envelope }[] }> {
    if (!this.sok(session, g)) return no('accesso negato');
    this.expire();
    const l = this.log(g);
    let from = 0, reset = false;
    if (cursor) {
      if (cursor.epoch === l.epoch && l.entries[cursor.offset]?.hash === cursor.hash) from = cursor.offset + 1;
      else reset = true;
    }
    const items: { offset: number; hash: Hash; env: Envelope }[] = [];
    l.entries.forEach((e, i) => { if (i >= from && e.env && !(this.withhold?.(e.env, session.deviceId))) items.push({ offset: i, hash: e.hash, env: e.env }); });
    return { ok: true, reset, epoch: l.epoch, items };
  }
  /** Per non crescere all'infinito: nuova epoch, senza le buste scadute. Per i client è un normale "reset". */
  newEpoch(g: string) { this.expire(); const l = this.log(g); this.s.logs.set(g, { epoch: `${this.id}/e${++this.epochN}`, entries: l.entries.filter((e) => e.env) }); }

  // ------------------------------------------------------------------ S5 checkpoint
  putCheckpoint(session: Session, cin: CheckpointIn): Ok | Refusal {
    if (!this.sok(session, cin.groupId) || cin.device !== session.deviceId) return no('accesso negato');
    if (typeof cin.ttl !== 'number' || !(cin.ttl > 0 && cin.ttl <= LIMITS.checkpointDays * DAY)) return no('durata del checkpoint fuori dai limiti');
    // la data del riepilogo è quella del relay: confrontarla con l'orologio di un altro telefono non avrebbe senso (RTC-06)
    const c: Checkpoint = { ...cin, at: this.clock.now, expiresAt: this.clock.now + cin.ttl };
    if (canon(c.body).length > LIMITS.checkpointBytes) return no('checkpoint troppo grande');
    const m = this.s.checkpoints.get(c.groupId) ?? new Map<Hash, Checkpoint>();
    const old = m.get(c.device);
    if (old && old.counter >= c.counter) return no('contatore non crescente');
    m.set(c.device, c);
    this.s.checkpoints.set(c.groupId, m);
    return { ok: true };
  }
  checkpoints(session: Session, g: string): Checkpoint[] {
    if (!this.sok(session, g)) return [];
    this.expire();
    return [...(this.s.checkpoints.get(g)?.values() ?? [])];
  }

  // ------------------------------------------------------------------ S7 caselle
  private coMembers(a: string, b: string) { return [...this.s.lists.values()].some((l) => l.users.includes(a) && l.users.includes(b) && !!this.s.joined.get(l.groupId)?.has(a) && !!this.s.joined.get(l.groupId)?.has(b)); }
  /** "Rispondo io": prenota la risposta alla richiesta (contatore del checkpoint) di un dispositivo. */
  reserve(session: Session, target: Hash, counter: number): Ok | (Refusal & { waitMs?: number }) {
    const me = this.userOfDevice(session.deviceId), tu = this.userOfDevice(target);
    if (!this.sany(session) || !me || !tu || !this.coMembers(me, tu)) return no('non siete nello stesso gruppo');
    // una prenotazione scaduta (silenzio o turno finito) non difende più il suo contatore: altrimenti un contatore enorme
    // terrebbe la casella prenotata per sempre (attacco T-01)
    const before = this.s.reservations.get(target);
    const expired = !!before && (this.clock.now - before.last >= LIMITS.reservationIdle || this.clock.now - before.at >= LIMITS.reservationWait);
    // anche chi viene respinto qui risulta in coda: un contatore gonfiato non deve togliere agli altri il diritto al turno (verifica NUOVO-02)
    if (before && counter < before.counter && !expired) { const tw = this.s.turns.get(target); if (tw && me) tw.wanted[me] = this.clock.now; return no('richiesta più vecchia di quella in corso'); }
    const key = `${me}|${target}|${counter}`;
    const cur = this.s.reservations.get(target);
    // il turno vale per la CASELLA, non per il contatore: chi lo tiene non lo rinnova passando a un contatore nuovo, e
    // dopo 10 minuti (o 60 secondi di silenzio), se un altro l'ha chiesto, tocca all'altro (review V7-07, red team R-14)
    const turn = this.s.turns.get(target);
    // conta solo chi l'ha chiesto da poco (2 minuti): chi aspetta riprova a ogni collegamento; se smette, non tiene ferma la
    // casella per gli altri (partita 96 delle 2000 sulla rete)
    const othersWaiting = !!turn && Object.entries(turn.wanted).some(([u, t]) => u !== me && this.clock.now - t < 2 * LIMITS.reservationIdle);
    if (cur && cur.user !== me) {
      if (this.clock.now - cur.last >= LIMITS.reservationIdle) this.s.lapsed.add(`${cur.user}|${target}|${cur.counter}`); // chi tace perde il turno
      else if (this.clock.now - cur.at < LIMITS.reservationWait) {
        if (turn) turn.wanted[me] = this.clock.now;
        return { ok: false, why: 'sta già rispondendo un altro', waitMs: Math.min(cur.at + LIMITS.reservationWait, cur.last + LIMITS.reservationIdle) - this.clock.now };
      }
    }
    if (cur && cur.user === me) {
      const idle = this.clock.now - cur.last >= LIMITS.reservationIdle;
      if (idle) { this.s.lapsed.add(`${me}|${target}|${cur.counter}`); this.s.reservations.delete(target); if (cur.counter === counter) return no('prenotazione decaduta: non si può ripetere per lo stesso contatore'); }
      else if (this.clock.now - cur.at >= LIMITS.reservationWait && othersWaiting) { this.s.reservations.delete(target); return no('turno finito: ora tocca a un altro'); }
      else {
        if (this.clock.now - cur.at >= LIMITS.reservationWait) cur.at = this.clock.now; // nessun altro aspetta: il turno si rinnova
        if (counter > cur.counter) cur.counter = counter;
        // rinnovare la prenotazione non conta come "rispondere": il silenzio si misura dalle buste (postMailbox), così chi
        // si limita a prenotare senza mandare nulla perde il turno dopo 60 secondi (verifica NUOVO-02)
        return { ok: true };
      }
    }
    if (this.s.lapsed.has(key)) return no('prenotazione decaduta: non si può ripetere per lo stesso contatore');
    if (turn && turn.last === me && othersWaiting) return no('turno finito: ora tocca a un altro');
    this.s.turns.set(target, { last: me, wanted: {} });
    this.s.reservations.set(target, { user: me, counter, at: this.clock.now, last: this.clock.now });
    return { ok: true };
  }
  postMailbox(session: Session, target: Hash, env: Envelope): Ok | Refusal {
    const me = this.userOfDevice(session.deviceId), tu = this.userOfDevice(target);
    if (!me || !tu || !this.sany(session) || !this.coMembers(me, tu)) return no('casella scrivibile solo dai co-membri');
    this.expire();
    if (env.sender !== session.deviceId) return no('il mittente dichiarato non è il dispositivo autenticato');
    // stesse verifiche di S2: almeno 7 giorni, al massimo 90 (verifica NUOVO-09)
    if (typeof env.ttl !== 'number' || !(env.ttl >= LIMITS.envelopeMinDays * DAY && env.ttl <= LIMITS.envelopeMaxDays * DAY)) return no('scadenza fuori dai limiti');
    if (env.wraps.length > LIMITS.wraps) return no('troppi wrap');
    const bytes = canon(env.event).length + canon(env.blocks ?? []).length;
    const k = `${me}|${target}`;
    if ((this.s.mailboxUsed.get(k) ?? 0) + bytes > LIMITS.mailboxBytes) return no('quota della casella esaurita');
    this.s.mailboxUsed.set(k, (this.s.mailboxUsed.get(k) ?? 0) + bytes);
    const box = this.s.mailboxes.get(target) ?? [];
    if (!this.dropMailbox?.(env, target)) box.push({ env: { ...env, expiresAt: this.clock.now + env.ttl }, from: me, bytes });
    this.s.mailboxes.set(target, box);
    const r = this.s.reservations.get(target);
    if (r && r.user === me) r.last = this.clock.now;
    return { ok: true };
  }
  /** La propria casella si può sempre svuotare, anche se non si è più in nessuna lista: è così che arriva l'avviso di rimozione. */
  takeMailbox(session: Session): Envelope[] {
    if (!this.sknown(session)) return [];
    this.expire();
    const box = this.s.mailboxes.get(session.deviceId) ?? [];
    this.s.mailboxes.delete(session.deviceId);
    for (const x of box) { const k = `${x.from}|${session.deviceId}`; this.s.mailboxUsed.set(k, Math.max(0, (this.s.mailboxUsed.get(k) ?? 0) - x.bytes)); }
    return box.map((x) => x.env);
  }
  mailboxSize(target: Hash) { return (this.s.mailboxes.get(target) ?? []).length; }

  // ------------------------------------------------------------------ S8 sala d'attesa
  /**
   * Sala d'attesa. Il nuovo arrivato porta l'invito, la propria catena d'identità e la prova di avere la chiave del
   * dispositivo (firma una challenge di questo relay). Il codice breve NON lo dichiara lui: lo ricava il client del proprietario dallo userId.
   */
  requestEntry(inv: Invite, deviceId: Hash, chain: Ev[], proof: { nonce: string; sig: string }, reqSig?: string): Ok | Refusal {
    this.expire();
    // l'invito resta una data scritta dal telefono di chi invita (passa di mano in mano): qui si tollera un orologio un
    // po' avanti o indietro, così un invito di 7 giorni non viene rifiutato per un millisecondo (red team RTC-06)
    if (inv.expiresAt + LIMITS.clockSkew <= this.clock.now) return no('invito scaduto');
    if (inv.expiresAt - this.clock.now > LIMITS.inviteMaxDays * DAY + LIMITS.clockSkew) return no('invito con scadenza troppo lunga');
    const id = this.ident();
    const d = id.devices.get(inv.signer);
    const l = this.s.lists.get(inv.groupId);
    if (!d || !l || !l.users.includes(d.userId) || id.access(inv.signer) !== 'active' || !verify(d.signPub, inviteMsg(inv), inv.sig)) return no('invito non valido');
    const s0 = chain[0]?.h.signer;
    if (!s0 || s0.kind !== 'root' || chain.some((e) => e.h.signer.kind !== 'root' || e.h.signer.userId !== s0.userId)) return no('catena d\'identità mancante');
    const again = this.s.requests.find((r) => r.inviteId === inv.id && r.userId === s0.userId);
    if (!again) {
      if (this.s.requests.filter((r) => r.inviteId === inv.id).length >= LIMITS.requestsPerInvite) return no('troppe richieste per questo invito');
      if (this.s.requests.filter((r) => r.inviter === d.userId).length >= LIMITS.pendingPerInviter) return no('sala d\'attesa piena per chi ha invitato');
    }
    // deposito la catena (blocchi per primi: vedi il limite sugli AddDevice); se qualcosa non va, torno com'ero
    const before = this.s.identity.get(s0.userId);
    const keep = before ? new Map(before) : undefined;
    const times = this.s.idTimes.length;
    const undo = (why: string) => { if (keep) this.s.identity.set(s0.userId, keep); else this.s.identity.delete(s0.userId); this.s.idTimes.length = times; return no(why); };
    // un elemento rifiutato (firma sbagliata, tipo che il relay non conosce) non fa rifiutare il resto della catena:
    // decide solo se il dispositivo che chiede risulta davvero di quell'utente (audit TEL-01, S0)
    for (const e of [...chain].sort((a, b) => Number(b.h.type === 'BlockDevice') - Number(a.h.type === 'BlockDevice'))) this.depositIdentity(e, true, chain);
    const nd = this.ident().devices.get(deviceId);
    if (!nd || nd.userId !== s0.userId) return undo('il dispositivo non appartiene a quella identità');
    if (!verify(nd.signPub, H('challenge', this.id, proof.nonce), proof.sig) || !this.spend(proof.nonce)) return undo('manca la prova di possesso della chiave del dispositivo');
    if (![...this.s.lists.values()].some((x) => x.users.includes(s0.userId))) this.s.waitingChains.set(s0.userId, Math.max(inv.expiresAt, this.s.waitingChains.get(s0.userId) ?? 0));
    if (again) { again.deviceId = deviceId; again.invite = inv; again.sig = reqSig; return { ok: true }; }
    // la richiesta scade con il suo invito, con la stessa tolleranza sull'orologio: accettata nei 5 minuti di tolleranza, non
    // deve sparire prima che il proprietario la veda (verifica NUOVO-09)
    this.s.requests.push({ groupId: inv.groupId, inviteId: inv.id, inviter: d.userId, userId: s0.userId, deviceId, expiresAt: inv.expiresAt + LIMITS.clockSkew, invite: inv, sig: reqSig });
    return { ok: true };
  }
  requests(session: Session, g: string): EntryRequest[] { this.expire(); return this.sok(session, g) ? this.s.requests.filter((r) => r.groupId === g) : []; }
  rejectRequest(session: Session, g: string, userId: string) { if (this.sok(session, g) && this.userOfDevice(session.deviceId) === this.s.cards.get(g)?.creator) this.s.requests = this.s.requests.filter((r) => !(r.groupId === g && r.userId === userId)); }
  private clearRequests(g: string, users: string[]) { this.s.requests = this.s.requests.filter((r) => !(r.groupId === g && users.includes(r.userId))); }

  // ------------------------------------------------------------------ S9 manifest
  putManifest(m: Manifest, proof: { nonce: string; sig: string }): Ok | Refusal {
    const id = this.ident();
    const d = id.devices.get(m.device);
    if (!d || d.userId !== m.user || id.access(m.device) !== 'active' || !verify(d.signPub, H('challenge', this.id, proof.nonce), proof.sig) || !this.spend(proof.nonce)) return no('dispositivo non valido');
    m = { ...m, writtenAt: this.clock.now }; // la data la mette il relay, non chi scrive
    if (!this.knowsUser(m.user)) return no('questo relay non accetta manifest di utenti sconosciuti');
    if (canon(m).length > LIMITS.manifestBytes) return no('manifest troppo grande');
    const mine = this.s.manifests.get(m.user) ?? new Map<Hash, Manifest>();
    const old = mine.get(m.device);
    if (old && old.counter >= m.counter) return no('contatore non crescente');
    mine.set(m.device, m); this.s.manifests.set(m.user, mine);
    return { ok: true };
  }
  /** Li legge un dispositivo dell'utente oppure la sua radice (che firma la challenge). Il manifest di un dispositivo bloccato resta. */
  manifests(user: string, reader: { rootPub: string; nonce: string; sig: string } | { deviceId: Hash; nonce: string; sig: string }): Manifest[] {
    this.expire();
    if (!this.spend(reader.nonce)) return [];
    if ('rootPub' in reader) { if (userIdOf(reader.rootPub) !== user || !verify(reader.rootPub, H('challenge', this.id, reader.nonce), reader.sig)) return []; }
    else { const id = this.ident(); const d = id.devices.get(reader.deviceId); if (!d || d.userId !== user || id.access(reader.deviceId) !== 'active' || !verify(d.signPub, H('challenge', this.id, reader.nonce), reader.sig)) return []; }
    return [...(this.s.manifests.get(user)?.values() ?? [])].filter((m) => 'rootPub' in reader ? m.recipients.includes('recovery:' + user) : m.recipients.includes(reader.deviceId));
  }

  /** chiamato dal client del proprietario dopo aver pubblicato una lista: chi è entrato esce dalla sala d'attesa */
  admitted(g: string) { const l = this.s.lists.get(g); if (l) { this.clearRequests(g, l.users); for (const u of l.users) this.s.waitingChains.delete(u); } }
  /** una sessione autenticata (challenge firmata) */
  session(deviceId: Hash, sign: (msg: string) => string): Session {
    const nonce = this.challenge();
    this.spend(nonce);
    const proof = { nonce, sig: sign(H('challenge', this.id, nonce)) };
    const relay = this;
    const s: Session = { deviceId, proof, ok: (g) => relay.sok(s, g), known: () => relay.sknown(s), any: () => relay.sany(s) };
    this.sessions.add(s);
    return s;
  }
}
export interface Session { deviceId: Hash; proof: { nonce: string; sig: string }; ok(groupId: string): boolean; any(): boolean; known(): boolean }
