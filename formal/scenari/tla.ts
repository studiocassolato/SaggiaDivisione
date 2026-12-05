// Ponte tra il modello TLA+ e il simulatore di riferimento.
// - parseTla: legge i valori che TLC stampa (sequenze, insiemi, record, testi, numeri);
// - leggiCampioni: estrae da un file di uscita di TLC gli stati stampati da "Esporta";
// - riesegui: ricostruisce nel "mondo finto" del simulatore gli eventi di uno stato del modello,
//   forzando prev, auth e deps come li ha dichiarati chi firmava (onesto o avversario);
// - confronta: valuta gli eventi con evaluate.ts e li confronta con lo stato calcolato dal modello.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { World, type Device, type User } from '../../simulator/src/sim/world.js';
import { evaluate, type GroupState } from '../../simulator/src/core/evaluate.js';
import type { Ev } from '../../simulator/src/core/types.js';

export const NOHASH = 'f'.repeat(32);

/** Un evento del modello (stessi campi di SaggiaDivisione.tla). */
export interface MEv {
  t: string; by: string; prev: number; auth: number; past: number[]; ph: boolean; ref: number;
  s1: string; s2: string; u: string; x1: string; x2: string; th: string; late: boolean; kb: number[]; pc: number[];
}
export interface MBlk { dev: string; fr: number; hon: boolean }
export interface MDigest {
  path: number[]; holders: Record<string, string>; cur: string[]; pend: number[]; rgaps: boolean; gauth: string[];
  leff: number[]; inQ: number[]; applied: number[]; counted: number[]; voided: number[]; bal: Record<string, number>;
}
/** lo: l'ordine degli hash scelto dal modello, come coppie [a, b] = "l'hash di a è più basso di quello di b". */
export interface Campione { ev: MEv[]; blk: MBlk[]; lo: [number, number][]; digest: MDigest }

export function parseTla(s: string, start = 0): [any, number] {
  let i = start;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const val = (): any => {
    ws();
    if (s.startsWith('<<', i)) {
      i += 2; const out: any[] = [];
      for (;;) { ws(); if (s.startsWith('>>', i)) { i += 2; return out; } out.push(val()); ws(); if (s[i] === ',') i++; }
    }
    if (s[i] === '{') {
      i++; const out: any[] = [];
      for (;;) { ws(); if (s[i] === '}') { i++; return out; } out.push(val()); ws(); if (s[i] === ',') i++; }
    }
    if (s[i] === '[') {
      i++; const out: Record<string, any> = {};
      for (;;) {
        ws(); if (s[i] === ']') { i++; return out; }
        const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i, i + 64));
        if (!m) throw new Error('record: nome di campo atteso alla posizione ' + i);
        i += m[0].length; ws();
        if (!s.startsWith('|->', i)) throw new Error('record: |-> atteso alla posizione ' + i);
        i += 3; out[m[0]] = val(); ws(); if (s[i] === ',') i++;
      }
    }
    if (s[i] === '"') { const j = s.indexOf('"', i + 1); const out = s.slice(i + 1, j); i = j + 1; return out; }
    if (s.startsWith('TRUE', i)) { i += 4; return true; }
    if (s.startsWith('FALSE', i)) { i += 5; return false; }
    const m = /^-?[0-9]+/.exec(s.slice(i, i + 24));
    if (!m) throw new Error('valore TLA+ non riconosciuto alla posizione ' + i + ': ' + s.slice(i, i + 30));
    i += m[0].length;
    // TLC stampa un intervallo di interi come "a..b"
    if (s.startsWith('..', i)) {
      const m2 = /^-?[0-9]+/.exec(s.slice(i + 2, i + 26))!;
      i += 2 + m2[0].length;
      const out: number[] = [];
      for (let k = Number(m[0]); k <= Number(m2[0]); k++) out.push(k);
      return out;
    }
    return Number(m[0]);
  };
  const v = val();
  return [v, i];
}

/** Tutti gli stati stampati da TLC con PrintT(<<"CONF", ev, blk, lo, Digest>>). Il file può essere compresso (.gz). */
export function leggiCampioni(file: string): Campione[] {
  const txt = file.endsWith('.gz') ? gunzipSync(readFileSync(file)).toString('utf8') : readFileSync(file, 'utf8');
  const out: Campione[] = [];
  const re = /<<\s*"CONF"/g;
  for (let m = re.exec(txt); m; m = re.exec(txt)) {
    const [v] = parseTla(txt, m.index);
    out.push({ ev: v[1], blk: v[2], lo: v[3], digest: v[4] });
  }
  return out;
}

const NOMI: Record<string, string> = { A: 'anna', B: 'bruno', C: 'carla' };

export interface Rieseguito {
  w: World; g: string; users: Record<string, User>; devs: Record<string, Device>;
  ids: string[]; // ids[i-1] = identificativo vero dell'evento i del modello
  all: Ev[]; // tutti gli eventi (identità, CreateGroup, eventi di gruppo, blocchi)
}

/** Ricostruisce gli eventi del modello nel simulatore, senza passare da nessuna replica.
 *  `lo` è l'ordine degli hash che il modello ha scelto per gli anelli: lo spareggio di C3 guarda gli hash veri,
 *  quindi a ogni anello si aggiunge un campo `nonce` (ignorato dalle regole) e lo si cambia finché gli hash veri
 *  degli anelli stanno tra loro nello stesso ordine che nel modello. */
export function riesegui(ev: MEv[], blk: MBlk[], lo: [number, number][] = []): Rieseguito {
  const w = new World();
  const users: Record<string, User> = {};
  const devs: Record<string, Device> = {};
  for (const u of ['A', 'B', 'C']) {
    users[u] = w.user(NOMI[u]);
    for (const n of [1, 2]) devs[u.toLowerCase() + n] = users[u].addDevice({ slot: n, name: u.toLowerCase() + n });
  }
  const g = devs.a1.createGroup(ev[0].s1);
  const cg = [...devs.a1.store.values()].find((e) => e.h.type === 'CreateGroup')!;
  const ids: string[] = [cg.id];
  const made: Ev[] = [];
  // un ordine totale compatibile con le coppie del modello: chi ha meno anelli sotto di sé viene prima
  // (lo è un ordine parziale chiuso per transitività, quindi questo conteggio lo rispetta sempre)
  const sotto = (x: number) => lo.filter(([, b]) => b === x).length;
  const ordine = [...new Set(lo.flat())].sort((x, y) => sotto(x) - sotto(y) || x - y);
  const hid = (k: number) => (k === -1 ? NOHASH : ids[k - 1]);
  const uid = (u: string) => (u === '-' ? null : users[u].userId);
  for (let i = 2; i <= ev.length; i++) {
    const e = ev[i - 1];
    const deps = e.past.filter((k) => k !== e.prev).map(hid);
    if (e.ph) deps.push(NOHASH);
    const seen = [...new Set([e.s1, e.s2])].sort().map((m) => [m, uid(m === e.s1 ? e.x1 : e.x2)]) as [string, string | null][];
    let family: 'registry' | 'members', type: string, payload: any, refs: string[] = [], domain: any;
    switch (e.t) {
      case 'Add': family = 'registry'; type = 'AddMember'; payload = e.u === '-' ? { memberId: e.s1 } : { memberId: e.s1, userId: uid(e.u) }; break;
      case 'Rem': family = 'registry'; type = 'RemoveMember'; payload = { memberId: e.s1, expect: uid(e.u) }; break;
      case 'Ann': family = 'registry'; type = 'Annul'; payload = {}; refs = [hid(e.ref)]; break;
      case 'AcC': family = 'registry'; type = 'AcceptControl'; payload = {}; refs = [hid(e.ref)]; break;
      case 'Leave': family = 'members'; type = 'Leave'; payload = {}; domain = 'service'; break;
      case 'Acc': family = 'members'; type = 'Accept'; payload = {}; refs = [hid(e.ref)]; domain = 'service'; break;
      case 'Exp': family = 'members'; type = 'ExpenseCreated'; domain = 'expenses';
        payload = { payer: e.s1, total: '1', currency: 'EUR', shares: [{ member: e.s2, amount: '1' }], seen }; break;
      case 'Pay': family = 'members'; type = 'PaymentRecorded'; domain = 'expenses';
        payload = { from: e.s1, to: e.s2, amount: '1', currency: 'EUR', nonce: w.nonce(), seen }; break;
      case 'Conf': family = 'members'; type = 'PaymentConfirmed'; payload = {}; refs = [hid(e.ref)]; domain = 'expenses'; break;
      case 'Void': family = 'members'; type = 'PaymentVoided'; payload = {}; refs = [hid(e.ref)]; domain = 'expenses'; break;
      default: throw new Error('tipo sconosciuto: ' + e.t);
    }
    const firma = (pl: any): Ev => {
      if (e.by.startsWith('r')) {
        const u = e.by[1];
        return users[u].rootSign(devs[u.toLowerCase() + '1'], g, family, type, pl, refs, { deps, auth: hid(e.auth), detached: true, domain });
      }
      return devs[e.by].sign(g, family, type, pl, refs, {
        prev: e.prev === 0 ? null : hid(e.prev), seq: e.pc.length - 1, deps, auth: hid(e.auth), detached: true, domain,
      });
    };
    let x = firma(payload);
    const anello = (e.t === 'Add' || e.t === 'Rem') && ['a1', 'a2', 'rA'].includes(e.by);
    if (anello && ordine.includes(i)) {
      // lo spazio degli hash è diviso in tante fasce quanti sono gli anelli; ogni anello deve cadere nella fascia
      // della sua posizione nell'ordine scelto dal modello: così gli hash veri stanno tra loro in quell'ordine
      const fascia = (h: string) => Math.floor((parseInt(h.slice(0, 8), 16) / 0x100000000) * ordine.length);
      for (let n = 1; fascia(x.id) !== ordine.indexOf(i); n++) {
        if (n > 100_000) throw new Error('non trovo un hash nell\'ordine voluto per l\'evento ' + i);
        x = firma({ ...payload, nonce: n });
      }
    }
    ids.push(x.id);
    made.push(x);
  }
  for (const b of blk) users[DEV_USER(b.dev)].block(devs[b.dev], b.fr === 0 ? {} : { [g]: hid(b.fr) });
  return { w, g, users, devs, ids, all: [...w.identity, cg, ...made] };
}
const DEV_USER = (d: string) => d[0].toUpperCase();

/** Rimescola con un generatore deterministico (così un errore si può ripetere). */
export function rimescola<T>(a: T[], seed: number): T[] {
  const out = a.slice();
  let x = seed >>> 0 || 1;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 0x100000000; };
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Lo stato del simulatore, tradotto nei termini del modello. */
export function statoComeModello(r: Rieseguito, st: GroupState): MDigest & { scartati: number[] } {
  const idx = new Map(r.ids.map((h, i) => [h, i + 1]));
  const name = new Map(Object.entries(r.users).map(([k, u]) => [u.userId, k]));
  const n = (h: string) => idx.get(h) ?? 0;
  const sorted = (a: number[]) => a.slice().sort((x, y) => x - y);
  const holders: Record<string, string> = {};
  for (const m of ['mA', 'mB', 'mC', 'mD', 'mZ']) {
    const s = st.seats.get(m);
    holders[m] = !s ? '?' : s.holder === null ? '-' : name.get(s.holder)!;
  }
  const evs = [...st.events.values()];
  const bal: Record<string, number> = {};
  for (const m of ['mA', 'mB', 'mC', 'mD', 'mZ']) bal[m] = Number(st.balances.EUR?.[m] ?? '0');
  return {
    path: st.path.map(n),
    holders,
    cur: st.currentMembers.map((u) => name.get(u)!).sort(),
    pend: sorted(evs.filter((v) => v.status === 'pending').map((v) => n(v.id))),
    scartati: sorted(evs.filter((v) => v.status === 'discarded').map((v) => n(v.id))),
    rgaps: st.registryGaps.length > 0,
    gauth: st.registryGapAuthors.map((u) => name.get(u)!).sort(),
    leff: sorted(evs.filter((v) => v.leaveEffective).map((v) => n(v.id))),
    inQ: sorted(evs.filter((v) => (v.activeReasons ?? []).length > 0).map((v) => n(v.id))),
    applied: sorted(st.expenses.filter((x) => x.current !== null && !x.deleted).map((x) => n(x.id))),
    counted: sorted(st.payments.filter((p) => p.counts).map((p) => n(p.id))),
    voided: sorted(st.registrations.filter((x) => x.voided).map((x) => n(x.id))),
    bal,
  };
}

/** Confronta modello e simulatore su uno stato; restituisce l'elenco delle differenze (vuoto = uguali). */
export function confronta(c: Campione, ordini = 3): string[] {
  const r = riesegui(c.ev, c.blk, c.lo);
  const diffs: string[] = [];
  let canon: string | null = null;
  for (let k = 0; k < ordini; k++) {
    const st = evaluate(k === 0 ? r.all : rimescola(r.all, 7919 * k + c.ev.length), r.g);
    const cn = st.canonical();
    if (canon === null) canon = cn; else if (cn !== canon) diffs.push(`ordine di arrivo ${k}: stato diverso dal primo (convergenza)`);
    if (k > 0) continue;
    const got = statoComeModello(r, st);
    const d = c.digest;
    const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const s = (a: (number | string)[]) => a.slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    const chk = (nome: string, mod: unknown, sim: unknown) => { if (!eq(mod, sim)) diffs.push(`${nome}: modello ${JSON.stringify(mod)}, simulatore ${JSON.stringify(sim)}`); };
    chk('scartati', [], got.scartati);
    chk('registro', d.path, got.path);
    chk('titolari', d.holders, got.holders);
    chk('membri attuali', s(d.cur), got.cur);
    chk('in attesa', s(d.pend), got.pend);
    chk('lacuna del registro', d.rgaps, got.rgaps);
    chk('autori di lacune', s(d.gauth), got.gauth);
    chk('uscite efficaci', s(d.leff), got.leff);
    chk('in sospeso', s(d.inQ), got.inQ);
    chk('spese valide', s(d.applied), got.applied);
    chk('pagamenti contati', s(d.counted), got.counted);
    chk('annullati', s(d.voided), got.voided);
    chk('saldi', d.bal, got.bal);
  }
  return diffs;
}
