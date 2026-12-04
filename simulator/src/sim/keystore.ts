// I9: il telefono che si spegne a metà di una firma, o a cui viene ripristinato un database vecchio.
// Due cose separate, come su un telefono vero:
//  - il DATABASE (eventi, outbox, elenco dei gruppi): si può ripristinare da un backup di sistema;
//  - il KEYSTORE (chiavi + un contatore per gruppo: l'ultimo numero firmato): non si esporta.
// Ogni firma fa tre passi in ordine: 1) database, 2) contatore, 3) pubblicazione.
import type { Ev, Hash } from '../core/types.js';
import type { Phone } from './client.js';
import type { SignOpts } from './world.js';

export type Startup = 'pubblica' | 'completa il passo 2' | 'non firmare' | 'riprendi ingresso' | 'niente';
export type CrashPoint = 'tra 1 e 2' | 'tra 2 e 3';
export class Crash extends Error {}

export interface DbSnapshot { store: Map<Hash, Ev>; last: Map<string, Ev>; groups: Set<string>; closed: Set<Hash>; posted: Map<string, number> }

export class SigningApp {
  /** keystore: sopravvive a un ripristino del database */
  counters = new Map<string, number>();
  /** parte del database: i gruppi che l'app conosce */
  groups = new Set<string>();
  /** esito del controllo all'avvio, per gruppo; si firma solo con 'pubblica' */
  status = new Map<string, Startup>();
  constructor(readonly phone: Phone) {}
  private get d() { return this.phone.d; }

  // ---- database
  snapshot(): DbSnapshot { return { store: new Map(this.d.store), last: new Map(this.d.last), groups: new Set(this.groups), closed: new Set(this.phone.closed), posted: new Map(this.phone.posted) }; }
  restore(s: DbSnapshot) {
    this.d.store = new Map(s.store); this.d.last = new Map(s.last); this.groups = new Set(s.groups);
    this.phone.closed = new Set(s.closed); this.phone.posted = new Map(s.posted);
    this.status.clear(); // dopo un ripristino l'app riparte
  }
  /** ultimo numero firmato da questo dispositivo che il database conosce: -1 = nessuno, undefined = gruppo assente */
  dbSeq(g: string): number | undefined {
    if (!this.groups.has(g)) return undefined;
    let max = -1;
    for (const e of this.d.store.values()) if (e.h.groupId === g && e.h.signer.kind === 'device' && e.h.signer.deviceId === this.d.deviceId) max = Math.max(max, e.h.seq ?? -1);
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
    const c = this.counters.get(g), db = this.dbSeq(g);
    let out: Startup;
    if (c === undefined) out = db === undefined ? 'niente' : 'non firmare'; // contatore mancante: sempre un'anomalia
    else if (db === undefined) out = c === -1 ? 'riprendi ingresso' : 'non firmare';
    else if (db === c) out = 'pubblica';
    else if (db === c + 1) out = 'completa il passo 2';
    else out = 'non firmare'; // database più indietro del contatore, o avanti di più di 1
    if (out === 'completa il passo 2') { this.counters.set(g, db!); out = 'pubblica'; this.status.set(g, out); this.phone.push(g); return 'completa il passo 2'; }
    if (out === 'riprendi ingresso') { this.groups.add(g); this.status.set(g, 'pubblica'); return out; }
    this.status.set(g, out);
    if (out === 'pubblica') this.phone.push(g);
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
    if (!this.canSign(g)) throw new Error('questo telefono non firma in questo gruppo');
    const ev = make(); // 1) database: evento + outbox, una sola transazione
    if (crash === 'tra 1 e 2') throw new Crash(crash);
    this.counters.set(g, this.d.last.get(g)!.h.seq!); // 2) contatore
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
