// I9: il telefono che si spegne a metà di una firma, o a cui viene ripristinato un database vecchio.
// Due cose separate, come su un telefono vero:
//  - il DATABASE (eventi, outbox, elenco dei gruppi): si può ripristinare da un backup di sistema;
//  - il KEYSTORE (chiavi + un contatore per gruppo: l'ultimo numero firmato): non si esporta.
// Ogni firma fa tre passi in ordine: 1) database, 2) contatore, 3) pubblicazione.
import { eventIdOf } from '../core/crypto.js';
import type { Ev, Hash } from '../core/types.js';
import type { Phone } from './client.js';
import type { SignOpts } from './world.js';

export type Startup = 'pubblica' | 'completa il passo 2' | 'non firmare' | 'riprendi ingresso' | 'niente';
export type CrashPoint = 'tra 1 e 2' | 'tra 2 e 3';
export class Crash extends Error {}

export interface DbSnapshot { store: Map<Hash, Ev>; last: Map<string, Ev>; groups: Set<string>; closed: Set<Hash>; posted: Map<string, number>; pending: Map<string, { from: number; to: number }> }

export class SigningApp {
  /** keystore: sopravvive a un ripristino del database */
  counters = new Map<string, number>();
  /** parte del database: i gruppi che l'app conosce */
  groups = new Set<string>();
  /** esito del controllo all'avvio, per gruppo; si firma solo con 'pubblica' */
  status = new Map<string, Startup>();
  /** parte del database: l'ultima transazione di firma non ancora chiusa dal passo 2 (numeri da-a: più di uno se servono eventi Join, E6) */
  pending = new Map<string, { from: number; to: number }>();
  /** gruppi in cui, dopo l'avvio, manca ancora il confronto con il proprio ultimo riepilogo sul relay (seconda difesa) */
  toCompare = new Set<string>();
  constructor(readonly phone: Phone) {
    phone.gate = (g, make) => this.sign(g, make);
    // anche le firme chieste da funzioni di libreria (riporto, Join prima di una firma della radice) passano di qui (audit TEL-03)
    phone.d.gate = (g, make) => this.sign(g, make);
  }
  private get d() { return this.phone.d; }

  // ---- database
  snapshot(): DbSnapshot { return { store: new Map(this.d.store), last: new Map(this.d.last), groups: new Set(this.groups), closed: new Set(this.phone.closed), posted: new Map(this.phone.posted), pending: new Map(this.pending) }; }
  restore(s: DbSnapshot) {
    this.d.store = new Map(s.store); this.d.last = new Map(s.last); this.groups = new Set(s.groups);
    this.phone.closed = new Set(s.closed); this.phone.posted = new Map(s.posted); this.pending = new Map(s.pending);
    this.status.clear(); // dopo un ripristino l'app riparte
  }
  /** ultimo numero firmato da questo dispositivo che il database conosce: -1 = nessuno, undefined = gruppo assente */
  dbSeq(g: string): number | undefined {
    if (!this.groups.has(g)) return undefined;
    let max = -1;
    // contano solo gli eventi DAVVERO miei: identificativo giusto e firma della mia chiave. Un evento che si limita a dichiarare il mio nome non conta.
    for (const e of this.d.store.values()) if (e.h.groupId === g && e.h.signer.kind === 'device' && e.h.signer.deviceId === this.d.deviceId && e.id === eventIdOf(e.h) && this.d.signRaw(e.id) === e.sig) max = Math.max(max, e.h.seq ?? -1);
    return max;
  }

  /** Entrare in un gruppo (o crearlo): PRIMA il contatore a -1 nel keystore, POI il gruppo nel database. */
  enter(g: string, crashBeforeDb = false) {
    if (!this.counters.has(g)) this.counters.set(g, -1);
    if (crashBeforeDb) throw new Crash('spento dopo il keystore, prima del database');
    this.groups.add(g);
    this.status.set(g, 'pubblica');
  }

  /** La tabella di avvio di I9. */
  startup(g: string): Startup {
    const c = this.counters.get(g), db = this.dbSeq(g), tx = this.pending.get(g);
    let out: Startup;
    if (c === undefined) out = db === undefined ? 'niente' : 'non firmare'; // contatore mancante: sempre un'anomalia
    else if (db === undefined) out = c === -1 ? 'riprendi ingresso' : 'non firmare';
    else if (db === c) out = 'pubblica';
    // database avanti esattamente degli eventi dell'ultima transazione (di norma 1): spento tra il passo 1 e il 2
    else if (db > c && tx && tx.from === c + 1 && tx.to === db) out = 'completa il passo 2';
    else out = 'non firmare'; // database più indietro del contatore, o avanti senza una transazione che lo spieghi
    this.toCompare.add(g);
    if (out === 'completa il passo 2') { this.counters.set(g, db!); this.pending.delete(g); this.status.set(g, 'pubblica'); this.phone.push(g); return out; }
    if (out === 'riprendi ingresso') { this.groups.add(g); this.status.set(g, 'pubblica'); return out; }
    this.status.set(g, out);
    if (out === 'pubblica') { this.pending.delete(g); this.phone.push(g); }
    if (out === 'non firmare') { this.phone.noSign.add(g); this.phone.alerts.push('questo telefono non può più firmare in questo gruppo: riarruolalo con le 24 parole'); }
    return out;
  }
  /** spegnimento e riaccensione: l'app rifà il controllo per ogni gruppo che conosce il database o il keystore */
  restart(): Record<string, Startup> {
    this.status.clear();
    const out: Record<string, Startup> = {};
    for (const g of new Set([...this.groups, ...this.counters.keys()])) out[g] = this.startup(g);
    return out;
  }

  canSign(g: string) { return this.status.get(g) === 'pubblica' && !this.phone.noSign.has(g); }

  /** Una firma, nei tre passi. `make` usa il Device per creare l'evento (passo 1). */
  sign(g: string, make: (o?: SignOpts) => Ev, crash?: CrashPoint): Ev {
    // seconda difesa: prima della PRIMA firma dopo l'avvio, se un relay è raggiungibile, confronto il database con ciò che il relay ha di mio
    // il confronto conta come fatto solo se è avvenuto davvero: con l'accesso negato resta "da confrontare" (audit TEL-04)
    if (this.toCompare.has(g) && this.status.get(g) === 'pubblica' && this.phone.relaysOf(g).length) { if (this.phone.pull(g)) this.toCompare.delete(g); }
    if (!this.canSign(g)) throw new Error('questo telefono non firma in questo gruppo');
    // S8.5 ed E9: non firmo in un gruppo di cui non sono (ancora) membro, né con un aggiornamento in sospeso. Fa eccezione
    // il creatore prima del proprio primo AddMember (audit TEL-07)
    if (!this.phone.mayStartSigning(g)) throw new Error('questo telefono non firma in questo gruppo: non è membro o deve aggiornarsi');
    const before = this.d.last.get(g)?.h.seq ?? -1;
    const ev = this.d.insideGate(make); // 1) database: evento (ed eventuali Join) + outbox, una sola transazione
    const after = this.d.last.get(g)?.h.seq ?? -1;
    if (after > before) this.pending.set(g, { from: before + 1, to: after });
    if (crash === 'tra 1 e 2') throw new Crash(crash);
    if (after > before) this.counters.set(g, after); // 2) contatore
    this.pending.delete(g);
    if (crash === 'tra 2 e 3') throw new Crash(crash);
    this.phone.push(g); // 3) pubblicazione
    return ev;
  }

  /**
   * Due firme chieste nello stesso istante (due schermate, una notifica...).
   * Client onesto: un solo processo le mette in fila. Client guasto (`inFila = false`): partono
   * entrambe dallo stesso punto della catena, e nasce un fork.
   */
  signTogether(g: string, makes: ((o?: SignOpts) => Ev)[], inFila = true): Ev[] {
    if (inFila) return makes.map((m) => this.sign(g, m));
    const lastEv = this.d.last.get(g);
    const prev = lastEv ? lastEv.id : null, seq = lastEv ? lastEv.h.seq! + 1 : 0;
    const out = makes.map((m) => m({ prev, seq }));
    this.counters.set(g, seq);
    this.phone.push(g);
    return out;
  }
}
