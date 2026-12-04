// Storie piccole ESAUSTIVE (PROTOCOL.md §17): un gruppo minuscolo, un alfabeto di mosse piccolo, e TUTTE le storie
// fino a una lunghezza data. Le storie che portano allo stesso stato (stessi eventi in mano a ciascuno) si contano
// una volta sola: due consegne in ordine diverso, per esempio, finiscono nello stesso punto.
//
// Il gruppo (fisso, prima della storia):
//   - Anna, proprietaria: due telefoni (A1 principale, A2 principale), posto mA;
//   - Bruno: un telefono (B1), posto mB;
//   - Carla: un telefono (C1), non ancora nel gruppo (entra con una mossa) oppure già dentro (cfg.carlaDentro).
// La rete è un relay: ogni evento firmato finisce nel "deposito" (tranne quelli che il ladro nasconde); una mossa
// "consegna a X" dà a X tutto ciò che è nel deposito in quel momento. Chi agisce senza aver ricevuto le ultime novità
// scrive "in contemporanea": così le storie coprono tutti gli ordini di arrivo che il relay può produrre.
import { evaluate, type GroupState } from '../core/evaluate.js';
import { checkStory, financeCheck, zeroSum } from './invariants.js';
import { H } from '../core/hash.js';
import type { Ev, Hash } from '../core/types.js';
import type { Story } from './story.js';
import { Device, Replica, User, World } from './world.js';


export interface PiccoleConfig {
  /** Carla è già nel gruppo all'inizio (altrimenti l'ingresso è una mossa) */
  carlaDentro: boolean;
  /** il telefono che il ladro può rubare: B1 (un membro) oppure A2 (un telefono della proprietaria) */
  vittima: 'B1' | 'A2' | null;
  /** i telefoni che agiscono onestamente (di norma A1, B1, C1: A2 serve come telefono da rubare) */
  attori?: string[];
  /** i tipi di mossa ammessi (un "tema"): meno tipi, storie più lunghe nello stesso tempo */
  tipi?: Tipo[];
}

export type Mossa = string;

interface Stato {
  w: MondoPiccolo;
  g: string;
  anna: User; bruno: User; carla: User;
  devs: Record<string, Device>;
  deposito: Replica;
  rubato: { d: Device; frontier: Hash | null } | null;
  bloccato: boolean;
  thiefEvents: Set<Hash>;
  hidden: Ev[];
  grant: Map<Hash, Hash>;
  log: string[];
  /** gli eventi del gruppo prima della storia (CreateGroup, AddMember) */
  base: Set<Hash>;
}

function inizio(cfg: PiccoleConfig): Stato {
  const w = new MondoPiccolo();
  const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
  const A1 = anna.addDevice({ slot: 1, name: 'A1' }), A2 = anna.addDevice({ slot: 2, name: 'A2' });
  const B1 = bruno.addDevice({ slot: 1, name: 'B1' }), C1 = carla.addDevice({ slot: 1, name: 'C1' });
  const g = A1.createGroup('mA');
  A1.addMember(g, 'mB', bruno);
  if (cfg.carlaDentro) A1.addMember(g, 'mC', carla);
  w.syncAll();
  const deposito = new Replica();
  w.sync(A1, deposito);
  return { w, g, anna, bruno, carla, devs: { A1, A2, B1, C1 }, deposito, rubato: null, bloccato: false, thiefEvents: new Set(), hidden: [], grant: new Map(), log: [], base: new Set(A1.store.keys()) };
}

const NOMI = ['A1', 'A2', 'B1', 'C1'] as const;

/**
 * Numeri "a caso" (nonce) legati a chi firma, non all'ordine globale delle mosse: così due mosse indipendenti fatte
 * in ordine diverso producono gli stessi eventi, e le due storie si riconoscono come lo stesso stato.
 */
class MondoPiccolo extends World {
  tag = 'setup';
  private k = new Map<string, number>();
  override nonce(): string { const c = (this.k.get(this.tag) ?? 0) + 1; this.k.set(this.tag, c); return `${this.tag}:${c}`; }
}

/** può firmare onestamente: non rubato, non bloccato, membro attuale, nessun aggiornamento in sospeso */
function onesto(s: Stato, d: Device, st: GroupState): boolean {
  if (s.rubato?.d === d) return false;
  if ([...d.store.values()].some((e) => e.h.type === 'BlockDevice' && e.h.refs[0] === d.deviceId)) return false;
  return st.exists && !st.toUpdate.length && st.currentMembers.includes(d.user.userId);
}
const mioPosto = (d: Device, st: GroupState) => [...st.seats.values()].find((x) => x.holder === d.user.userId)?.memberId;
const registrazioniVerso = (d: Device, st: GroupState, posto: string) =>
  st.registrations.filter((r) => d.store.get(r.id)?.h.payload?.to === posto).map((r) => r.id).sort();

export type Tipo = 'spesa' | 'paga' | 'conferma' | 'annulla' | 'ammette' | 'rimuove' | 'esce' | 'sblocca' | 'furto' | 'ladro' | 'blocco' | 'imbroglio';
export const TUTTI_I_TIPI: Tipo[] = ['spesa', 'paga', 'conferma', 'annulla', 'ammette', 'rimuove', 'esce', 'sblocca', 'furto', 'ladro', 'blocco', 'imbroglio'];

/**
 * Le mosse possibili nello stato attuale, per gli attori indicati (nomi stabili, così una storia si legge e si
 * ripete). `ladro`: anche le mosse del ladro e quelle senza telefono (furto, blocco).
 */
export function mosse(s: Stato, cfg: PiccoleConfig, attori: string[], ladro: boolean): Mossa[] {
  const ok = new Set<Tipo>(cfg.tipi ?? TUTTI_I_TIPI);
  const out: Mossa[] = [];
  for (const n of attori) {
    const d = s.devs[n];
    if (s.rubato?.d === d) continue;
    const st = d.state(s.g);
    if (!onesto(s, d, st)) { if (ok.has('imbroglio') && d.user === s.bruno && st.exists && s.rubato?.d !== d) imbrogli(s, d, st, out, n); continue; }
    const mio = mioPosto(d, st)!;
    const altri = [...st.seats.values()].filter((x) => x.memberId !== mio && x.holder).map((x) => x.memberId).sort();
    if (ok.has('spesa')) out.push(`${n} spesa`);
    if (ok.has('paga')) for (const a of altri) out.push(`${n} paga ${a}`);
    if (registrazioniVerso(d, st, mio).length) { if (ok.has('conferma')) out.push(`${n} conferma`); if (ok.has('annulla')) out.push(`${n} annulla`); }
    if (d.user === s.anna) {
      if (!st.registryGaps.length) {
        const gapOnly = st.registryGapAuthors.length > 0;
        if (ok.has('ammette') && !gapOnly && ![...st.seats.values()].some((x) => x.holder === s.carla.userId)) out.push(`${n} ammette Carla`);
        if (ok.has('rimuove')) for (const x of [...st.seats.values()].filter((x) => x.memberId !== 'mA' && x.holder).sort((a, b) => (a.memberId < b.memberId ? -1 : 1)))
          if (!gapOnly || st.registryGapAuthors.includes(x.holder!)) out.push(`${n} rimuove ${x.memberId}`);
      }
    } else if (ok.has('esce')) out.push(`${n} esce`);
    if (ok.has('imbroglio') && d.user === s.bruno) imbrogli(s, d, st, out, n);
    if (ok.has('sblocca') && [...st.events.values()].some((v) => v.activeReasons?.length && !s.thiefEvents.has(v.id) && v.user !== d.user.userId)) out.push(`${n} conferma una voce in sospeso`);
  }
  if (!ladro) return out;
  if (cfg.vittima && !s.rubato && ok.has('furto')) out.push(`furto ${cfg.vittima}`);
  if (s.rubato && !s.bloccato) {
    const t = s.rubato.d, st = t.state(s.g);
    if (st.exists && ok.has('ladro')) {
      for (const nasc of [false, true]) {
        const h = nasc ? ' di nascosto' : '';
        out.push(`ladro spesa${h}`);
        out.push(`ladro paga${h}`);
        if (st.registrations.length) out.push(`ladro annulla${h}`);
        if (t.user === s.anna) out.push(`ladro rimuove mB${h}`);
      }
    }
    if (ok.has('blocco')) out.push('blocco con frontiera');
  }
  return out;
}

/**
 * Bruno, membro disonesto (con il proprio telefono, non rubato): conferma o annulla pagamenti che non lo riguardano,
 * conferma da sé un pagamento che ha fatto lui, e scrive spese anche quando non è più membro (rimosso o uscito).
 * Le sue voci non sono del ladro: le regole devono tenerle senza effetto da sole.
 */
function imbrogli(s: Stato, d: Device, st: GroupState, out: Mossa[], n: string) {
  const mio = mioPosto(d, st);
  const p = (id: Hash) => d.store.get(id)?.h.payload;
  if (st.registrations.some((r) => p(r.id)?.to !== mio && p(r.id)?.from !== mio)) { out.push(`${n} imbroglia conferma`); out.push(`${n} imbroglia annulla`); }
  if (mio && st.registrations.some((r) => p(r.id)?.from === mio)) out.push(`${n} imbroglia autoconferma`);
  if (!mio || !st.currentMembers.includes(d.user.userId)) out.push(`${n} imbroglia spesa`);
}

function pubblica(s: Stato, e: Ev | undefined) { if (e) s.deposito.add(e); }

export function applica(s: Stato, m: Mossa) {
  s.log.push(m);
  const [chi, cosa, arg] = m.split(' ');
  s.w.tag = chi === 'ladro' || chi === 'blocco' || chi === 'furto' ? 'ladro' : chi;
  const g = s.g;
  if (chi === 'consegna') { s.w.sync(s.deposito, s.devs[cosa]); return; }
  if (chi === 'furto') { const d = s.devs[cosa]; s.rubato = { d, frontier: d.last.get(g)?.id ?? null }; return; }
  if (chi === 'blocco') {
    const r = s.rubato!;
    const on = r.d.user.devices.find((x) => x !== r.d);
    const b = r.d.user.block(r.d, r.frontier ? { [g]: r.frontier } : {}, on);
    pubblica(s, b);
    s.bloccato = true;
    return;
  }
  if (chi === 'ladro') {
    const t = s.rubato!.d, st = t.state(g);
    const nasc = m.endsWith('di nascosto');
    const o = { detached: nasc };
    const seats = [...st.seats.keys()].sort();
    const mio = mioPosto(t, st) ?? seats[0];
    const vittima = seats.find((x) => x !== mio)!;
    let e: Ev | undefined;
    if (cosa === 'spesa') e = t.expense(g, mio, 9000, { [vittima]: 9000 }, 'EUR', o);
    else if (cosa === 'paga') e = t.pay(g, vittima, mio, 7000, 'EUR', o);
    else if (cosa === 'annulla') e = t.void(g, st.registrations.map((r) => r.id).sort()[0], o);
    else if (cosa === 'rimuove') e = t.removeMember(g, arg, o);
    if (e) { s.thiefEvents.add(e.id); if (nasc) s.hidden.push(e); else pubblica(s, e); }
    return;
  }
  const d = s.devs[chi], st = d.state(g);
  if (cosa === 'imbroglia') {
    const mio = mioPosto(d, st);
    const regs = st.registrations.map((r) => ({ id: r.id, p: d.store.get(r.id)!.h.payload })).sort((a, b) => (a.id < b.id ? -1 : 1));
    let e: Ev | undefined;
    if (arg === 'conferma') e = d.confirm(g, regs.find((r) => r.p.to !== mio && r.p.from !== mio)!.id);
    else if (arg === 'annulla') e = d.void(g, regs.find((r) => r.p.to !== mio && r.p.from !== mio)!.id);
    else if (arg === 'autoconferma') e = d.confirm(g, regs.find((r) => r.p.from === mio)!.id);
    else if (arg === 'spesa') { const seats = [...st.seats.keys()].sort(); const io = mio ?? 'mB'; e = d.expense(g, io, 600, { [seats.find((x) => x !== io)!]: 600 }); }
    pubblica(s, e);
    return;
  }
  const mio = mioPosto(d, st)!;
  const before = d.last.get(g);
  const iv = st.intervals.find((x) => x.user === d.user.userId && x.end === null);
  let e: Ev | undefined;
  if (cosa === 'spesa') {
    const seats = [...st.seats.values()].filter((x) => x.holder).map((x) => x.memberId).sort();
    const quote: Record<string, number> = {}; seats.forEach((x) => (quote[x] = 300 / seats.length));
    e = d.expense(g, mio, 300, quote);
  } else if (cosa === 'paga') e = d.pay(g, mio, arg, 100);
  else if (cosa === 'conferma' && arg === 'una') {
    const q = [...st.events.values()].filter((v) => v.activeReasons?.length && !s.thiefEvents.has(v.id) && v.user !== d.user.userId).map((v) => v.id).sort()[0];
    e = d.accept(g, q);
  } else if (cosa === 'conferma') e = d.confirm(g, registrazioniVerso(d, st, mio).at(-1)!);
  else if (cosa === 'annulla') e = d.void(g, registrazioniVerso(d, st, mio).at(-1)!);
  else if (cosa === 'ammette') e = d.addMember(g, 'mC', s.carla);
  else if (cosa === 'rimuove') e = d.removeMember(g, arg);
  else if (cosa === 'esce') e = d.leave(g);
  pubblica(s, e);
  const after = d.last.get(g);
  if (after && after !== before && after.h.family === 'members' && iv) s.grant.set(after.id, st.path[iv.start]);
}

/** ripete una storia da capo (tutto è deterministico: stessi passi, stessi eventi) */
export function gioca(storia: Mossa[], cfg: PiccoleConfig): Stato {
  const s = inizio(cfg);
  for (const m of storia) applica(s, m);
  return s;
}

/** impronta dello stato: chi ha cosa, cosa c'è nel deposito, furto e blocco */
export function impronta(s: Stato): string {
  const ids = (r: Replica) => [...r.store.keys()].sort().join(',');
  return H('impronta', ...NOMI.map((n) => ids(s.devs[n])), ids(s.deposito), s.hidden.map((e) => e.id).sort().join(','), s.rubato?.d.name ?? '-', String(s.bloccato)); // corta: sul PC gli stati sono centinaia di migliaia
}

/** lo stato visto come una partita, per riusare tutte le regole d'oro di invariants.ts */
export function comeStoria(s: Stato): Story {
  const stolen = new Map<Device, { frontier: Hash | null; blockedWithFrontier: boolean }>();
  if (s.rubato) stolen.set(s.rubato.d, { frontier: s.rubato.frontier, blockedWithFrontier: s.bloccato });
  return { w: s.w, g: s.g, owner: s.anna, devices: Object.values(s.devs), stolen, thiefEvents: s.thiefEvents, hidden: s.hidden, grant: s.grant, log: s.log };
}

/**
 * Visita tutte le storie fino a `eventi` mosse, una volta per stato. Ogni mossa di un attore si fa in due modi:
 * con ciò che l'attore sa già (scrive "in contemporanea") oppure dopo aver ricevuto dal relay tutto il deposito.
 * Le consegne che non precedono una mossa non cambiano ciò che viene scritto: quelle viste parziali si provano dopo,
 * su tutti i sottoinsiemi degli eventi (vedi controllaPiccola). Restituisce una storia per stato raggiunto.
 */
export async function tutteLeStorie(cfg: PiccoleConfig, eventi: number, limite = Infinity): Promise<Mossa[][]> {
  const attori = cfg.attori ?? ['A1', 'B1', 'C1'];
  const visti = new Set<string>([impronta(gioca([], cfg))]);
  let livello: Mossa[][] = [[]];
  const out: Mossa[][] = [[]];
  for (let i = 0; i < eventi && out.length < limite; i++) {
    const nuovo: Mossa[][] = [];
    let k = 0;
    for (const storia of livello) {
      if (++k % 100 === 0) await new Promise((r) => setImmediate(r)); // le corse lunghe non devono bloccare il test runner
      const s = gioca(storia, cfg);
      const figli: Mossa[][] = mosse(s, cfg, attori, true).map((m) => [m]);
      for (const n of [...attori, ...(cfg.vittima && s.rubato && !s.bloccato ? [cfg.vittima] : [])]) {
        if (![...s.deposito.store.keys()].some((id) => !s.devs[n].store.has(id))) continue;
        const c = `consegna ${n}`;
        const s2 = gioca([...storia, c], cfg);
        const ms = n === s.rubato?.d.name ? mosse(s2, cfg, [], true).filter((m) => m.startsWith('ladro')) : mosse(s2, cfg, [n], false);
        for (const m of ms) figli.push([c, m]);
      }
      for (const f of figli) {
        const t = gioca([...storia, ...f], cfg);
        const k = impronta(t);
        if (visti.has(k)) continue;
        visti.add(k);
        nuovo.push([...storia, ...f]);
      }
    }
    out.push(...nuovo);
    livello = nuovo;
  }
  return out;
}

/**
 * Tutti i controlli su uno stato. Le proprietà hanno gli stessi nomi del modello TLA+ in formal/:
 *  - Convergenza: stesso insieme di eventi, in qualunque ordine, stesso stato (checkStory 1);
 *  - ContiAZero: saldi a somma zero E uguali, posto per posto, a un calcolo indipendente (checkStory 0 e 4, e ogni vista parziale qui sotto);
 *  - RimossiSenzaEffetto / BloccatiSenzaEffetto: le voci di chi non era più membro, o scritte dal ladro dopo il furto,
 *    non spostano soldi (il calcolo indipendente controlla il ruolo di chi scrive; checkStory 6 e 9);
 *  - RimozioneSemprePossibile: a rete calma, dopo il blocco del ladro, la proprietaria rimuove chiunque (qui sotto);
 *  - NessunBloccoPermanente: niente "in attesa" a rete calma, niente pause né lacune dopo il rimedio, ogni voce onesta
 *    si può rilasciare con le conferme giuste (checkStory 2, 8 e 10).
 * In più, TUTTI GLI ORDINI DI ARRIVO: ogni sottoinsieme degli eventi della storia (che è ciò che un telefono può avere
 * in mano a un certo punto, se il relay consegna in un ordine qualsiasi) dà conti a zero, giusti, e nessun evento sparisce.
 */
export function controllaPiccola(s: Stato): string[] {
  const v: string[] = [];
  const g = s.g;
  // viste parziali: tutti i sottoinsiemi degli eventi scritti nella storia (compresi blocco e voci nascoste)
  const tutti = new Map<Hash, Ev>();
  for (const d of Object.values(s.devs)) for (const e of d.store.values()) tutti.set(e.id, e);
  for (const e of [...s.deposito.store.values(), ...s.hidden, ...s.w.identity]) tutti.set(e.id, e);
  const fissi = [...tutti.values()].filter((e) => s.base.has(e.id) || (e.h.family === 'identity' && e.h.type === 'AddDevice'));
  const storia = [...tutti.values()].filter((e) => !fissi.includes(e)).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (storia.length > 12) throw new Error('troppi eventi per provare tutti i sottoinsiemi');
  for (let mask = 0; mask < 1 << storia.length; mask++) {
    const evs = [...fissi, ...storia.filter((_, i) => mask & (1 << i))];
    const st = evaluate(evs, g);
    const w = [...zeroSum(st), ...financeCheck(st, evs)];
    for (const e of evs) if (e.h.groupId === g && !st.events.has(e.id)) w.push(`NIENTE SPARISCE: ${e.h.type} senza stato`);
    v.push(...w.map((x) => `vista parziale ${mask}: ${x}`));
  }
  // tutte le regole d'oro delle partite (convergenza, conti, ladro neutralizzato, rilasciabile, niente pause né lacune)
  v.push(...checkStory(comeStoria(s)));
  // rimozione sempre possibile, a rete calma e dopo il blocco del ladro con la frontiera giusta
  const all = [...tutti.values()];
  if (s.rubato && !s.bloccato) { all.push(s.rubato.d.user.block(s.rubato.d, s.rubato.frontier ? { [g]: s.rubato.frontier } : {})); s.w.identity.pop(); }
  const nuovo = s.anna.addDevice({ slot: 4, name: 'A-prova' });
  s.w.identity.pop();
  nuovo.add(...all);
  const st0 = nuovo.state(g);
  for (const seat of [...st0.seats.values()].filter((x) => x.holder && x.holder !== s.anna.userId)) {
    const prova = new Replica(); prova.add(...nuovo.store.values());
    const rm = nuovo.removeMember(g, seat.memberId, { detached: true }); // firmata e non salvata: ogni posto si prova da solo
    prova.add(rm);
    const st = prova.state(g);
    const view = st.events.get(rm.id);
    if (view?.registry !== 'link' || !view.effect || st.currentMembers.includes(seat.holder!)) v.push(`RIMOZIONE: la proprietaria non riesce a rimuovere ${seat.memberId} (${view?.registry}, ${view?.status} ${view?.why ?? ''})`);
  }
  return [...new Set(v)];
}
