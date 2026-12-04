// Le "regole d'oro": controlli fatti alla fine di ogni partita.
// Ognuno restituisce un elenco di violazioni (vuoto = tutto bene).
import { evalIdentity, evaluate, type GroupState } from '../core/evaluate.js';
import { eventIdOf, groupIdOf } from '../core/crypto.js';
import type { Ev, Hash } from '../core/types.js';
import { remedy, settle, type Story } from './story.js';
import { Replica } from './world.js';

function shuffled<T>(xs: T[], seed: number): T[] {
  const a = xs.slice();
  let x = seed | 1;
  for (let i = a.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    const j = x % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function zeroSum(st: GroupState): string[] {
  const out: string[] = [];
  for (const [cur, m] of Object.entries(st.balances)) {
    let sum = 0n;
    for (const v of Object.values(m)) sum += BigInt(v);
    if (sum !== 0n) out.push(`SALDI: la somma in ${cur} è ${sum}, non zero`);
  }
  return out;
}

/**
 * Controllo dei conti INDIPENDENTE dal valutatore: rifà i saldi partendo dagli eventi grezzi
 * (la versione corrente di ogni spesa e i pagamenti che contano) e li confronta, posto per posto
 * e valuta per valuta, con quelli calcolati. "La somma fa zero" non basta: +100/-100 e +200/-200
 * fanno zero entrambi.
 */
export function financeCheck(st: GroupState, evs: Iterable<Ev>): string[] {
  const out: string[] = [];
  const byId = new Map<Hash, Ev>();
  for (const e of evs) if (e.id === eventIdOf(e.h) && !byId.has(e.id)) byId.set(e.id, e); // solo copie con l'id giusto
  const userOfSigner = (e: Ev): string | undefined => {
    const sg = e.h.signer;
    if (sg?.kind === 'root') return sg.userId;
    const ad = sg?.kind === 'device' ? byId.get(sg.deviceId) : undefined;
    return ad && ad.h.family === 'identity' && ad.h.type === 'AddDevice' ? (ad.h.groupId ?? undefined) : undefined;
  };
  // chi occupava un posto lungo il registro efficace, dal punto (auth) di una registrazione in poi
  const pathFrom = (R: Ev) => { const i = st.path.indexOf(R.h.auth ?? ''); return st.path.slice(i < 0 ? 0 : i); };
  const holdersFrom = (R: Ev, m: string) => new Set(pathFrom(R).map((l) => st.holdersAt(l, [m])[0][1]).filter((u): u is string => !!u));
  /** persona di un capo: quella dell'impronta; se "nessuno" e `first`, il primo titolare dopo la registrazione */
  const personAt = (R: Ev, m: string, first: boolean): string | null | undefined => {
    const seen: unknown = R.h.payload?.seen;
    const x = Array.isArray(seen) ? (seen.find((y: any) => Array.isArray(y) && y[0] === m) as any) : undefined;
    if (!x) return undefined;
    if (x[1] !== null || !first) return x[1];
    for (const l of pathFrom(R).slice(1)) { const h = st.holdersAt(l, [m])[0][1]; if (h) return h; }
    return null;
  };
  /** un atto esercita un ruolo solo se è valido, non in sospeso e non ha avuto i motivi (b) o (c) (K3) */
  const withRole = (x: Ev) => { const v = st.events.get(x.id); return !!v && v.status === 'evaluated' && !!v.baseValid && !v.activeReasons?.length && !v.rawReasons?.some((r) => r === 'b' || r === 'c'); };
  const model = new Map<string, bigint>();
  const add = (cur: string, seat: string, d: bigint) => model.set(cur + '|' + seat, (model.get(cur + '|' + seat) ?? 0n) + d);
  for (const x of st.expenses) {
    if (x.current === null) continue;
    const ver = x.versions.find((y) => y.id === x.current);
    if (!ver || ver.excluded) { out.push('CONTI: la versione corrente di una spesa è una versione esclusa'); continue; }
    if (x.deleted) continue;
    const p = byId.get(x.current)!.h.payload;
    add(p.currency, p.payer, BigInt(p.total));
    for (const sh of p.shares) add(p.currency, sh.member, -BigInt(sh.amount));
  }
  const regView = new Map(st.registrations.map((r) => [r.id, r]));
  const seenReg = new Set<Hash>();
  for (const pay of st.payments) {
    for (const r of pay.registrations) { if (seenReg.has(r)) out.push('PAGAMENTI: registrazione in due pagamenti logici'); seenReg.add(r); }
    if (!pay.counts) continue;
    // conta una volta sola, con i dati di una registrazione valida e non annullata che gli appartiene
    const live = pay.registrations.filter((r) => { const rv = regView.get(r); return rv && !rv.excluded && !rv.voided; });
    if (!live.length) { out.push('PAGAMENTI: conta un pagamento senza nessuna registrazione valida'); continue; }
    const p = byId.get(live[0])!.h.payload;
    for (const r of live) { const q = byId.get(r)!.h.payload; if (q.from !== p.from || q.to !== p.to || q.amount !== p.amount || q.currency !== p.currency) out.push('PAGAMENTI: registrazioni diverse unite nello stesso pagamento'); }
    add(p.currency, p.from, BigInt(p.amount));
    add(p.currency, p.to, -BigInt(p.amount));
    // chi riceve ha detto di sì (§9.2), deciso dagli eventi grezzi e non da `confirmed` del valutatore (red team R-16,
    // review V7-12): una registrazione firmata da chi l'impronta indica su `to`, o una conferma firmata da lui;
    // oppure il posto `to` allora era vuoto (posto mai assegnato, o posto rimasto vuoto e poi riassegnato)
    const yes = pay.registrations.some((rid) => {
      const R = byId.get(rid);
      if (!R) return false;
      const to: string = R.h.payload.to;
      const holder = personAt(R, to, false);
      if (holder === undefined) return false;
      if (holder === null) {
        // posto mai assegnato (M3): conta da solo finché non arriva il primo titolare, o se la registrazione lo precede;
        // un posto rimasto vuoto dopo una rimozione invece aspetta la conferma (red team RTC-11, review P-06)
        const seat = st.seats.get(to);
        if (seat?.createdWithoutUser && (seat.firstAssign === null || st.past(seat.firstAssign).has(rid))) return true;
      } else if (userOfSigner(R) === holder) return true;
      const ok = holdersFrom(R, to);
      return [...byId.values()].some((c) => c.h.type === 'PaymentConfirmed' && c.h.refs?.[0] === rid && ok.has(userOfSigner(c) ?? '') && withRole(c));
    });
    if (!yes) out.push('PAGAMENTI: conta un pagamento che chi riceve non ha né registrato né confermato');
  }
  // ogni annullamento che ha effetto è firmato dalla persona giusta di uno dei due capi (§9.2): quella dell'impronta,
  // o il primo titolare dopo un posto vuoto, o chiunque se il posto non è mai stato assegnato (red team RTC-11)
  for (const rv of st.registrations) {
    if (!rv.voided) continue;
    const R = byId.get(rv.id);
    if (!R) continue;
    const ok = [...byId.values()].some((x) => x.h.type === 'PaymentVoided' && x.h.refs?.length === 1 && x.h.refs[0] === rv.id && withRole(x) && (['from', 'to'] as const).some((k) => {
      const m: string = R.h.payload[k];
      const seat = st.seats.get(m);
      if (seat?.createdWithoutUser && (seat.firstAssign === null || st.past(seat.firstAssign).has(x.id))) return true;
      const p = personAt(R, m, true);
      return !!p && p === userOfSigner(x);
    }));
    if (!ok) out.push('PAGAMENTI: una registrazione risulta annullata senza un annullamento della persona giusta');
  }
  const got = new Map<string, bigint>();
  for (const [cur, m] of Object.entries(st.balances)) for (const [seat, val] of Object.entries(m)) got.set(cur + '|' + seat, BigInt(val));
  for (const k of new Set([...model.keys(), ...got.keys()])) {
    const a = model.get(k) ?? 0n, b = got.get(k) ?? 0n;
    if (a !== b) out.push(`CONTI: il saldo ${k} è ${b}, ma rifacendo i conti da capo viene ${a}`);
    const seat = k.slice(k.indexOf('|') + 1);
    if (!st.seats.has(seat)) out.push(`CONTI: un saldo è intestato a un posto che non esiste (${seat})`);
  }
  return out;
}

/**
 * RimossiSenzaEffetto, con un controllo INDIPENDENTE dal valutatore: una spesa o un pagamento scritto da chi, nel
 * passato causale della voce, era già uscito (un proprio Leave firmato da membro) o era stato rimosso (una rimozione che
 * vale, rivolta a lui), senza essere stato riammesso dopo, non deve contare, a meno che qualcuno lo abbia confermato
 * con un Accept. Così un errore nella gestione delle uscite o delle rimozioni non si nasconde dietro i "motivi" che
 * il valutatore stesso assegna.
 */
export function membershipCheck(st: GroupState, evs: Ev[], g: string): string[] {
  const out: string[] = [];
  const byId = new Map<Hash, Ev>(evs.map((e) => [e.id, e]));
  const ident = evalIdentity(evs);
  const userOf = (e: Ev) => (e.h.signer.kind === 'root' ? e.h.signer.userId : ident.devices.get(e.h.signer.deviceId)?.userId);
  const group = evs.filter((e) => e.h.groupId === g || (e.h.family === 'registry' && e.h.type === 'CreateGroup'));
  const memberAt = new Map<Hash, boolean>();
  const wasMember = (L: Ev, u: string) => {
    if (!memberAt.has(L.id)) {
      // membro nel punto del registro a cui il Leave si aggancia (il suo auth), non in tutto ciò che dichiara di sapere (M2)
      const a = L.h.auth;
      const p = a ? new Set([...st.past(a), a]) : new Set<Hash>();
      const sub = evaluate(evs.filter((x) => x.h.family === 'identity' || p.has(x.id)), g);
      memberAt.set(L.id, sub.currentMembers.includes(u));
    }
    return memberAt.get(L.id)!;
  };
  // M2: il Leave del proprietario non vale; quello di un telefono bloccato vale solo se sta prima della frontiera (I7)
  const owner = (() => { const cg = evs.find((e) => e.h.family === 'registry' && e.h.type === 'CreateGroup' && !!userOf(e) && groupIdOf(userOf(e)!, e.id) === g); return cg ? userOf(cg) : undefined; })();
  const leaveCounts = (L: Ev) => {
    if (L.h.signer.kind !== 'device') return true;
    const dev = ident.devices.get(L.h.signer.deviceId);
    if (!dev || !dev.blocks.length) return true;
    return dev.blocks.every((b) => { const f = b.h.payload?.frontiers?.[g]; return typeof f === 'string' && (f === L.id || st.past(f).has(L.id)); });
  };
  const accepted = new Set<Hash>(group.filter((e) => e.h.type === 'Accept' && st.events.get(e.id)?.status === 'evaluated').flatMap((e) => e.h.refs));
  const readmits = group.filter((e) => (e.h.type === 'AddMember' || e.h.type === 'Rebind') && typeof e.h.payload?.userId === 'string' && st.events.get(e.id)?.registry === 'link' && st.events.get(e.id)?.effect);
  const counts = new Set<Hash>();
  for (const x of st.expenses) if (x.current && !x.deleted) counts.add(x.current);
  for (const p of st.payments) if (p.counts) for (const r of p.registrations) counts.add(r);
  for (const id of counts) {
    const e = byId.get(id);
    if (!e || accepted.has(id)) continue;
    const u = userOf(e);
    if (!u) continue;
    const past = st.past(id);
    const closers = group.filter((c) => past.has(c.id) && (
      (c.h.type === 'Leave' && userOf(c) === u && u !== owner && leaveCounts(c) && wasMember(c, u)) ||
      ((c.h.type === 'RemoveMember' || (c.h.type === 'Rebind' && c.h.payload?.userId !== u)) && c.h.payload?.expect === u && st.events.get(c.id)?.registry === 'link' && st.events.get(c.id)?.effect)));
    for (const c of closers) {
      const back = readmits.some((r) => r.h.payload.userId === u && past.has(r.id) && st.past(r.id).has(c.id));
      if (!back) { out.push(`RIMOSSI: una voce (${e.h.type}) di chi era ${c.h.type === 'Leave' ? 'uscito' : 'stato rimosso'} conta ancora`); break; }
    }
  }
  return out;
}

export function checkStory(s: Story, seed = 1): string[] {
  const v: string[] = [];
  const g = s.g;

  // 0. ogni telefono, con la sua vista parziale: i conti tornano e nessun evento è senza stato
  for (const d of s.devices) {
    const st = d.state(g);
    v.push(...[...zeroSum(st), ...financeCheck(st, d.store.values())].map((x) => `${d.name} (vista parziale): ${x}`));
    for (const e of d.store.values()) if (e.h.groupId === g && !st.events.has(e.id)) v.push(`NIENTE SPARISCE: ${d.name} ha perso traccia di ${e.h.type}`);
  }

  const all = settle(s);
  const evs = [...all.store.values()];
  const st = evaluate(evs, g);

  // 1. convergenza: stesso insieme, ordine diverso, stesso stato
  for (let i = 0; i < 2; i++) if (evaluate(shuffled(evs, seed + i), g).canonical() !== st.canonical()) v.push('CONVERGENZA: stesso insieme di eventi, stati diversi');
  v.push(...zeroSum(st));

  // 2. niente sparisce: ogni evento onesto è valutato (mai "in attesa" a rete calma) e ha uno stato
  for (const e of evs) {
    if (e.h.groupId !== g) continue;
    const view = st.events.get(e.id);
    if (!view) { v.push(`NIENTE SPARISCE: ${e.h.type} senza stato`); continue; }
    if (!s.thiefEvents.has(e.id) && view.status !== 'evaluated') {
      // un evento onesto può restare in attesa solo se cita (anche indirettamente) qualcosa che il ladro non ha mai pubblicato
      v.push(`NIENTE SPARISCE: evento onesto ${e.h.type} ${view.status} (${view.why})`);
    }
  }

  // 3. identità: i dispositivi validi sono esattamente quelli aggiunti con le 24 parole
  const ident = evalIdentity(evs);
  const real = new Set(s.devices.map((d) => d.deviceId));
  for (const id of ident.devices.keys()) if (!real.has(id)) v.push('IDENTITÀ: esiste un dispositivo non aggiunto con le 24 parole');
  if (ident.devices.size !== real.size) v.push('IDENTITÀ: manca un dispositivo vero');

  // 4. i conti, rifatti da capo con un calcolo indipendente, danno gli stessi saldi posto per posto
  v.push(...financeCheck(st, evs));
  v.push(...membershipCheck(st, evs, g));

  // 5. chi cita non paga: bloccare un telefono non del proprietario non cambia i motivi "di base"
  //    delle voci degli ALTRI utenti, né le fa sparire
  for (const d of s.devices) {
    if (d.user === s.owner) continue;
    const blk = d.user.block(d, {});
    s.w.identity.pop();
    const st2 = evaluate([...evs, blk], g);
    for (const [id, a] of st.events) {
      if (a.user === d.user.userId) continue;
      const b = st2.events.get(id)!;
      if (a.status !== b.status || a.baseValid !== b.baseValid || (a.rawReasons ?? []).join() !== (b.rawReasons ?? []).join() || a.registry !== b.registry)
        v.push(`CHI CITA NON PAGA: bloccare ${d.name} cambia lo stato di un evento di un altro utente`);
    }
  }

  // --- da qui: rimedio ideale. Ogni telefono rubato viene bloccato con la frontiera giusta.
  remedy(s, all);
  const evs2 = [...all.store.values()];
  const fin = evaluate(evs2, g);
  v.push(...zeroSum(fin), ...financeCheck(fin, evs2), ...membershipCheck(fin, evs2, g));
  // 10. a rete calma e dopo il rimedio nessuno è in pausa e nessuna lacuna ferma il proprietario (nelle partite
  //     nessuno firma tipi nuovi; red team RTC-11)
  if (fin.toUpdate.length) v.push(`PAUSA: dopo il rimedio il gruppo è ancora da aggiornare (${fin.toUpdate})`);
  if (fin.registryGaps.length || fin.registryGapAuthors.length) v.push(`LACUNE: dopo il rimedio restano lacune del registro (${fin.registryGaps}${fin.registryGapAuthors})`);

  // 6. il ladro è neutralizzato: nessuna sua voce successiva al furto produce effetti
  const byId = new Map<Hash, Ev>(evs2.map((e) => [e.id, e]));
  for (const id of s.thiefEvents) {
    const view = fin.events.get(id);
    if (!view || view.status !== 'evaluated') continue;
    const e = byId.get(id)!;
    if (e.h.family === 'registry' && (view.registry === 'link' || view.registry === 'null')) v.push(`LADRO: un suo ${e.h.type} conta ancora nel registro dopo il blocco`);
    if (e.h.family === 'members') {
      if (e.h.type === 'Leave') { if (view.leaveEffective) v.push('LADRO: un suo Leave è efficace dopo il blocco'); }
      else if (view.baseValid && !(view.activeReasons ?? []).includes('a')) v.push(`LADRO: un suo ${e.h.type} non è in sospeso dopo il blocco`);
    }
  }

  // 7. le decisioni oneste del proprietario restano: dopo il blocco, un anello onesto scritto
  //    conoscendo tutti gli altri anelli onesti (nessuna scrittura contemporanea) non è mai nullo
  const honestLinks = evs2.filter((e) => e.h.groupId === g && e.h.family === 'registry' && !s.thiefEvents.has(e.id) && fin.events.get(e.id)?.registry && fin.events.get(e.id)!.registry !== 'note' && fin.events.get(e.id)!.registry !== 'not-a-link');
  const comparable = (a: Ev, b: Ev) => fin.past(a.id).has(b.id) || fin.past(b.id).has(a.id);
  for (const l of honestLinks) {
    if (fin.events.get(l.id)!.registry !== 'null') continue;
    if (honestLinks.every((o) => o === l || comparable(l, o))) v.push(`DECISIONI: un ${l.h.type} onesto del proprietario è nullo ("da rifare") per colpa del ladro, anche dopo il blocco`);
  }

  // 9. chi è stato ammesso da una decisione che vale ancora non risulta mai "non membro":
  //    le voci oneste scritte tra il furto e il blocco non finiscono in sospeso per colpa del ladro
  for (const [id, grant] of s.grant) {
    const view = fin.events.get(id);
    const gv = fin.events.get(grant);
    if (view?.rawReasons?.includes('c') && gv?.registry === 'link' && gv.effect) v.push(`MEMBRI: una voce onesta (${byId.get(id)?.h.type}) risulta scritta da un non membro, ma la decisione che aveva ammesso il suo autore vale ancora`);
  }

  // 8. tutto è rilasciabile: con le conferme giuste nessuna voce onesta resta in sospeso
  const heal = new Replica();
  heal.add(...evs2);
  const ownerDev = s.owner.addDevice({ slot: 4, name: 'owner-heal' });
  heal.add(ownerDev.addDeviceEvent);
  ownerDev.add(...heal.store.values());
  for (let round = 0; round < 3; round++) {
    const cur = ownerDev.state(g);
    for (const view of cur.events.values()) {
      if (!view.activeReasons?.length || s.thiefEvents.has(view.id)) continue;
      const e = byId.get(view.id)!;
      const author = s.w.users.find((u) => u.userId === view.user)!;
      if (view.activeReasons.includes('a')) author.rootAccept(ownerDev, g, e.id);
      if ((view.activeReasons.includes('b') || view.activeReasons.includes('c')) && author !== s.owner) ownerDev.accept(g, e.id);
    }
  }
  const healed = ownerDev.state(g);
  for (const view of healed.events.values()) if (view.activeReasons?.length && !s.thiefEvents.has(view.id)) v.push(`RILASCIABILE: una voce onesta (${byId.get(view.id)?.h.type}) resta in sospeso [${view.activeReasons}] anche dopo tutte le conferme possibili`);
  v.push(...zeroSum(healed));
  s.w.identity.pop();

  return [...new Set(v)];
}
