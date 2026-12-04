// Partite a caso SULLA RETE: telefoni che scrivono e si collegano in ordine sparso, giorni che passano,
// un relay che trattiene, torna indietro o perde tutto, a volte un secondo relay che si spegne e si riaccende.
// Durante la partita il gruppo cambia: Carla può essere rimossa, Dario può entrare con un invito, Bruno può bloccare il suo secondo telefono.
// Durante e alla fine si controlla che:
//  - nessuno dichiari "consegnato a tutti", "replicato" o chiuda l'outbox senza che fosse vero (e "replicato" vuol dire: lo ha un'ALTRA persona);
//  - nessuna busta sia cifrata per chi non doveva: per Carla dopo la sua rimozione, per il telefono bloccato da chi sapeva del blocco;
//  - a rete calma tutti i telefoni attivi dei membri attuali abbiano gli stessi eventi e lo stesso stato, senza falsi allarmi;
//    "con lacune note" è ammesso solo se qualcosa è rimasto esclusivamente sui telefoni di chi è uscito o è stato bloccato;
//  - a rete calma nessuno rispedisca più nulla (niente invii all'infinito).
// TRASPORTO_RUNS=5000 per insistere di più.
import fc from 'fast-check';
import { expect, test } from 'vitest';
import type { Ev, Hash } from '../src/core/types.js';
import { Phone } from '../src/sim/client.js';
import { evaluate } from '../src/core/evaluate.js';
import { DAY, MIN, SEC, type Envelope, type Session, type VirtualRelay } from '../src/sim/relay.js';
import { giro, ownChain, rete } from './rete.js';

const runs = Number(process.env.TRASPORTO_RUNS ?? 40);
const seed = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : 20261204;
const op = fc.record({ k: fc.nat(99), a: fc.nat(40), b: fc.nat(40) });

async function play(dueRelay: boolean, ops: { k: number; a: number; b: number }[]) {
  await new Promise((r) => setImmediate(r));
  const t = rete();
  const log: string[] = [];
  const snaps: unknown[] = [];
  const hide = new Set<string>(); // telefoni a cui il relay trattiene le buste nuove
  let dropBoxes = false;
  t.r1.withhold = (_env, reader) => hide.has(reader);
  t.r1.dropMailbox = () => dropBoxes;
  const phones: Phone[] = [...t.all];
  const relays: VirtualRelay[] = [t.r1];
  if (dueRelay) {
    relays.push(t.net.addRelay('relay-2'));
    t.a1.setRelays(t.g, ['relay-1', 'relay-2']);
    t.pa1.publishList(t.g);
    giro(phones, t.g, 2);
    log.push('il gruppo usa due relay');
  }
  let removal: Hash | null = null; // l'anello con cui Carla è stata rimossa
  let block: Ev | null = null; // il blocco del secondo telefono di Bruno
  let dario: Phone | null = null;
  // il telefono di Dario esiste da prima (stessa persona, stesso telefono a ogni tentativo di ingresso)
  const darioPhone = (() => { const u = t.w.user('dario'); const d1 = u.addDevice(); ownChain(t.w, d1); return new Phone(d1, t.net); })();

  // ogni busta che parte, sul registro o in una casella, passa da qui: è il controllo "nessuna busta per chi non doveva"
  const leaks: string[] = [];
  let posts = 0;
  const watch = (env: Envelope, s: Session, where: string) => {
    posts++;
    const p = phones.find((x) => x.me === s.deviceId);
    if (!p || env.event.h.groupId !== t.g) return;
    if (removal && env.wraps.includes(t.c1.deviceId)) {
      const st = p.st(t.g);
      if (st.path.includes(removal) && st.past(env.event.id).has(removal)) leaks.push(`${p.d.name} cifra per Carla (${where}) un evento scritto dopo la sua rimozione`);
    }
    if (block && env.wraps.includes(t.b2.deviceId) && p.d.store.has(block.id)) leaks.push(`${p.d.name} cifra per il telefono bloccato (${where}) pur sapendo del blocco`);
  };
  for (const r of relays) {
    const post = r.post.bind(r), postMailbox = r.postMailbox.bind(r);
    r.post = (s, env) => { const res = post(s, env); if (res.ok) watch(env, s, 'registro'); return res; };
    r.postMailbox = (s, target, env) => { const res = postMailbox(s, target, env); if (res.ok) watch(env, s, 'casella'); return res; };
  }

  const check = () => {
    for (const p of phones) for (const e of p.d.store.values()) {
      if (e.h.groupId !== t.g || e.h.signer.kind !== 'device' || e.h.signer.deviceId !== p.me) continue;
      const d = p.delivery(t.g, e.id);
      const has = (q: Phone) => q !== p && !!q.d.store.get(e.id) && (e.h.erasableHash === undefined || q.d.store.get(e.id)!.erasable !== undefined);
      const targets = p.recipients(t.g).filter((x) => x !== p.me);
      const missing = targets.filter((x) => !phones.some((q) => q.me === x && has(q)));
      if (d.deliveredToAll && missing.length) throw new Error(`${p.d.name} dichiara "consegnato a tutti" ma mancano ${missing.length} telefoni`);
      const st = p.st(t.g);
      const others = st.exists ? st.currentMembers.filter((u) => u !== p.user.userId) : [];
      const truly = phones.some((q) => has(q) && (q.user !== p.user || others.length === 0));
      if (d.replicated && !truly) throw new Error(`${p.d.name} dichiara "replicato" ma nessun'altra persona lo ha`);
      if (p.closed.has(e.id) && !truly) throw new Error(`${p.d.name} ha chiuso l'outbox di un evento che nessun'altra persona ha`);
    }
    if (leaks.length) throw new Error(leaks[0]);
  };
  try {
    for (const o of ops) {
      const p = phones[o.a % phones.length];
      if (o.k < 37 && !p.canSign(t.g)) { log.push(`${p.d.name} non può ancora scrivere`); continue; } // come l'app vera: niente firme prima di avere il proprio ingresso
      if (o.k < 25) { p.d.msg(t.g, 'm' + o.b); log.push(`${p.d.name} scrive un messaggio`); }
      else if (o.k < 37) { const seat = ['mA', 'mB', 'mC'][o.b % 3]; p.d.expense(t.g, seat, 30 + o.b, { mA: 10, mB: 10, mC: 10 + o.b }); log.push(`${p.d.name} scrive una spesa`); }
      else if (o.k < 68) { t.net.clock.advance(SEC); p.sync(t.g); log.push(`${p.d.name} si collega`); }
      else if (o.k < 75) { const d = [0, 0, 1, 1, 3, 10, 40, 95][o.b % 8]; t.net.clock.advance(d * DAY + MIN); log.push(`passano ${d} giorni`); }
      else if (o.k < 78) { if (hide.has(p.me)) hide.delete(p.me); else hide.add(p.me); log.push(`relay-1 ${hide.has(p.me) ? 'trattiene le' : 'ridà le'} buste a ${p.d.name}`); }
      else if (o.k < 80) { dropBoxes = !dropBoxes; log.push(`relay-1 ${dropBoxes ? 'butta' : 'rispetta'} le caselle`); }
      else if (o.k < 82) { snaps.push(t.r1.snapshot()); log.push('relay-1 fa una copia di sé'); }
      else if (o.k < 84) { if (snaps.length) { t.r1.rollback(snaps[o.b % snaps.length]); log.push('relay-1 torna a una copia vecchia'); } }
      else if (o.k < 85) { t.r1.wipe(); log.push('relay-1 perde tutto'); }
      else if (o.k < 86) { t.r1.newEpoch(t.g); log.push('relay-1 apre una nuova epoch'); }
      else if (o.k < 89) {
        if (!dueRelay) continue;
        if (t.net.down.has('relay-2')) t.net.down.delete('relay-2'); else t.net.down.add('relay-2');
        log.push(`relay-2 ${t.net.down.has('relay-2') ? 'si spegne' : 'si riaccende'}`);
      } else if (o.k < 93) {
        if (removal || !t.a1.state(t.g).currentMembers.includes(t.carla.userId)) continue;
        removal = t.a1.removeMember(t.g, 'mC').id;
        const res = t.pa1.publishList(t.g, { confirmRemovals: true });
        log.push(`Anna rimuove Carla (nuova lista: ${res.ok ? 'pubblicata' : res.why})`);
      } else if (o.k < 96) {
        if (dario) continue;
        const pd = darioPhone;
        const u = pd.user;
        const res = pd.requestEntry(t.pa1.invite(t.g));
        const req = res.ok ? t.pa1.pendingRequests(t.g).find((r) => r.userId === u.userId) : undefined;
        if (!req) { log.push(`Dario chiede di entrare ma non ci riesce (${res.why ?? 'richiesta non trovata'})`); continue; }
        t.pa1.admit(t.g, req, 'mD');
        dario = pd; phones.push(pd);
        log.push('Dario entra con un invito');
      } else {
        if (block) continue;
        block = t.bruno.block(t.b2, { [t.g]: t.b1.state(t.g).path.at(-1)! }, t.b1);
        log.push('Bruno blocca il suo secondo telefono');
      }
      check();
    }
    // la rete si calma: i relay tornano onesti e accesi, tutti si collegano più volte.
    // Se un relay tornato indietro ha di nuovo una lista con qualcuno da togliere, l'app lo chiede ad Anna e lei conferma.
    hide.clear(); dropBoxes = false; t.net.down.clear();
    for (let i = 0; i < 8; i++) {
      t.net.clock.advance(MIN);
      giro(phones, t.g, 1);
      if (t.pa1.listDiff(t.g).leaving.length) { t.pa1.publishList(t.g, { confirmRemovals: true }); log.push('Anna conferma la lista corretta'); }
      check();
    }
    // chi conta alla fine: i telefoni attivi dei membri attuali, secondo Anna
    const sa = t.pa1.st(t.g);
    const id = [...t.a1.store.values()];
    const blocked = new Set(id.filter((e) => e.h.type === 'BlockDevice').map((e) => e.h.refs[0]));
    const live = phones.filter((p) => sa.currentMembers.includes(p.user.userId) && !blocked.has(p.me));
    const users = new Set(live.map((p) => p.user.userId));
    expect([...users].sort()).toEqual([...sa.currentMembers].sort());
    const all = new Set<string>();
    for (const p of live) for (const e of p.d.store.values()) if (e.h.groupId === t.g) all.add(e.id);
    // un evento che resta "mancano dati" su tutti i telefoni che lo hanno (gli manca un evento rimasto solo su un
    // telefono bloccato) non viaggia: nessuno lo inoltra, perché non si potrà mai valutare. Non conta tra quelli da avere.
    const stuck = new Set([...all].filter((id) => live.every((p) => !p.d.store.has(id) || p.st(t.g).events.get(id)?.status === 'pending')));
    for (const id of stuck) all.delete(id);
    // eventi rimasti SOLO sui telefoni di chi è uscito o è stato bloccato: non possono più tornare (il relay non li fa scrivere).
    // In quel caso l'unico stato onesto è "con lacune note", e deve dirlo ogni telefono.
    const out = phones.filter((p) => !live.includes(p));
    const lost = new Set<string>();
    for (const p of out) for (const e of p.d.store.values()) if (e.h.groupId === t.g && !all.has(e.id)) lost.add(e.id);
    for (const p of live) {
      const mine = [...p.d.store.values()].filter((e) => e.h.groupId === t.g && !stuck.has(e.id));
      if (mine.length !== all.size) throw new Error(`${p.d.name} ha ${mine.length} eventi su ${all.size}`);
      if (mine.some((e) => e.h.erasableHash !== undefined && e.erasable === undefined)) throw new Error(`${p.d.name} ha un testo mancante`);
      if (p.noSign.size) throw new Error(`${p.d.name} ha smesso di firmare per un falso allarme`);
      const n = users.size - 1;
      const allineato = n === 1 ? 'allineato a una sola fonte' : `allineato a ${n} fonti`;
      const atteso = (lost.size || stuck.size) && p.st(t.g).knownGaps.length ? 'con lacune note' : allineato;
      if (p.historyStatus(t.g) !== atteso) throw new Error(`${p.d.name}: stato "${p.historyStatus(t.g)}" invece di "${atteso}"`);
      for (const e of mine) if (e.h.signer.kind === 'device' && e.h.signer.deviceId === p.me && !p.delivery(t.g, e.id).deliveredToAll) throw new Error(`${p.d.name}: un suo evento non risulta consegnato a tutti`);
    }
    // stesso stato a parità di eventi valutabili (gli eventi bloccati per sempre restano solo su chi li aveva)
    const same = (p: Phone) => evaluate([...p.d.store.values()].filter((e) => e.h.groupId !== t.g || !stuck.has(e.id)), t.g).canonical();
    if (new Set(live.map(same)).size !== 1) throw new Error('stati diversi a rete calma');
    for (const r of relays) {
      expect(r.list(t.g)?.users.slice().sort(), `lista su ${r.id}`).toEqual([...users].sort());
      for (const p of phones) {
        const dentro = r.session(p.me, (m) => p.d.signRaw(m)).ok(t.g);
        if (dentro !== live.includes(p)) throw new Error(`${r.id}: ${p.d.name} ${dentro ? 'entra ma non dovrebbe' : 'non entra ma dovrebbe'}`);
      }
    }
    // rete calma e tutti allineati: altri due giri non devono far partire nessuna busta
    posts = 0;
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro(phones, t.g, 1); }
    if (posts) throw new Error(`a rete calma partono ancora ${posts} buste`);
  } catch (err) {
    throw new Error((err as Error).message + '\n--- partita ---\n' + log.join('\n'));
  }
}

test('rete a caso con membri che cambiano, due relay e un relay che trattiene, torna indietro e perde tutto: nessuna perdita, nessuna consegna dichiarata a vuoto, nessuna busta per chi non doveva', async () => {
  await fc.assert(fc.asyncProperty(fc.boolean(), fc.array(op, { minLength: 5, maxLength: 60, size: 'max' }), play), { numRuns: runs, seed, path: process.env.FUZZ_PATH, endOnFailure: !!process.env.NO_SHRINK });
}, Math.max(3_600_000, runs * 10_000)); // 2000 partite: circa un'ora nel cloud, quindi niente tetto fisso a un'ora

// Partita 149 della prova lunga di Nicola (2000 partite, 4 dicembre 2026): Bruno blocca il secondo telefono, che aveva
// un messaggio mai arrivato a nessuno; il messaggio dopo, che tutti gli altri hanno, resta "mancano dati" per sempre e
// nessuno lo inoltra a Dario, entrato più tardi. È giusto così: non si potrà mai valutare. Il controllo finale ora lo sa.
test('partita fissa: evento di un telefono bloccato che resta in attesa per sempre (seed 20261204, path 148)', async () => {
  await fc.assert(fc.asyncProperty(fc.boolean(), fc.array(op, { minLength: 5, maxLength: 60, size: 'max' }), play), { numRuns: 1, seed: 20261204, path: '148', endOnFailure: true });
}, 120_000);

// Partita 96 delle 2000 nel cloud (4 dicembre 2026): Anna aveva finito il suo turno di risposta nella casella di Bruno
// perché un altro lo aveva chiesto; quell'altro poi non aveva più nulla da mandare, ma la sua richiesta teneva ferma la
// casella per 10 minuti. Ora una richiesta conta solo se è recente (2 minuti).
test('partita fissa: turno della casella chiesto e poi lasciato (seed 20261204, path 95)', async () => {
  await fc.assert(fc.asyncProperty(fc.boolean(), fc.array(op, { minLength: 5, maxLength: 60, size: 'max' }), play), { numRuns: 1, seed: 20261204, path: '95', endOnFailure: true });
}, 120_000);
