// Scenari di recupero: 24 parole, manifest (S9), storico per un telefono nuovo (S7), proprietario perso (§13.2),
// e cosa succede quando MANCANO informazioni (frontiera sconosciuta, relay che trattiene, dati persi da tutti).
import { describe, expect, test } from 'vitest';
import { H } from '../src/core/hash.js';
import { Phone, checkpointBody, readManifestsWithWords, recoverWithWords } from '../src/sim/client.js';
import { DAY, MIN } from '../src/sim/relay.js';
import { carryOver, checkCarry, debtsOf, matchSeats } from '../src/sim/riporto.js';
import { entra, giro, ownChain, rete } from './rete.js';

describe('T01 installazione vuota, sole 24 parole, gruppo su un relay fuori dall\'elenco iniziale (S9)', () => {
  test('identità dalle parole, gruppi dal manifest, contenuti dagli altri', () => {
    const t = rete();
    const spesa = t.c1.expense(t.g, 'mC', 90, { mA: 30, mB: 30, mC: 30 });
    giro(t.all, t.g, 2);
    // Carla perde il telefono. Installa l'app su uno nuovo e digita le 24 parole.
    const { phone: c2, groups } = recoverWithWords(t.carla, t.net);
    expect(c2.user.userId).toBe(t.carla.userId); // 1) identità: la stessa
    expect(groups).toEqual([t.g]); // 2) gruppi: trovati sul relay dell'elenco iniziale...
    expect(c2.hints.get(t.g)).toEqual(['relay-1']); // ...che dice dove sta il gruppo (un relay che l'app non conosceva)
    expect(c2.groupKind(t.g)).toBe('indizio scaduto'); // per ora è solo un indizio: non ha ancora validato nulla
    giro([c2, t.pa1, c2, t.pb1, c2], t.g, 2); // 3) contenuti: dagli altri membri
    expect(c2.groupKind(t.g)).toBe('gruppo attuale');
    expect(c2.st(t.g).canonical()).toBe(t.pa1.st(t.g).canonical());
    expect(c2.d.store.has(spesa.id)).toBe(true);
    expect(c2.historyStatus(t.g)).toBe('allineato a 2 fonti');
  });

  test('nessun relay dell\'elenco iniziale ha una copia: l\'identità si recupera, i gruppi no; con l\'indirizzo annotato sì', () => {
    const t = rete();
    t.net.down.add('boot');
    const r = recoverWithWords(t.carla, t.net);
    expect(r.phone.user.userId).toBe(t.carla.userId);
    expect(r.groups).toEqual([]);
    // Carla aveva annotato l'indirizzo del relay insieme alle 24 parole
    expect(recoverWithWords(t.carla, t.net, ['relay-1']).groups).toEqual([t.g]);
    // oppure si fa mandare un invito da un membro
    const c3 = recoverWithWords(t.carla, t.net).phone;
    ownChain(t.w, c3.d);
    expect(c3.requestEntry(t.pb1.invite(t.g)).ok).toBe(true); // il relay dell'invito accetta la sua catena d'identità
    giro([c3, t.pb1, c3], t.g, 2);
    expect(c3.groupKind(t.g)).toBe('gruppo attuale');
  });

  test('le voci del manifest sono solo indizi: una voce falsa o vecchia non fa danni', () => {
    const t = rete();
    t.pc1.hints.set('gruppo-fantasma', ['relay-che-non-esiste']);
    t.pc1.writeManifest([t.g, 'gruppo-fantasma']);
    const rimozione = t.a1.removeMember(t.g, 'mC'); // nel frattempo Carla viene tolta dal gruppo vero
    t.pa1.publishList(t.g, { confirmRemovals: true });
    giro(t.all, t.g, 2);
    const { phone: c2, groups } = recoverWithWords(t.carla, t.net);
    expect(groups.sort()).toEqual([t.g, 'gruppo-fantasma'].sort());
    c2.d.add(...t.c1.store.values()); // ha anche un backup dei vecchi dati
    giro([c2], t.g, 1); giro([c2], 'gruppo-fantasma', 1);
    expect(c2.groupKind('gruppo-fantasma')).toBe('indizio scaduto');
    // il vecchio telefono aveva ricevuto l'avviso di rimozione in casella, e il backup lo contiene
    expect(t.c1.store.has(rimozione.id)).toBe(true);
    expect(c2.alerts).toContain('sei stato rimosso da questo gruppo: resta consultabile, ma non ricevi più nulla');
    expect(c2.groupKind(t.g)).toBe('gruppo passato'); // ne è uscita: resta consultabile
    c2.writeManifest(groups.filter((g) => c2.groupKind(g) === 'gruppo attuale')); // riscrive il manifest con i soli gruppi attuali
    const nn = t.boot.challenge();
    const dopo = t.boot.manifests(t.carla.userId, { deviceId: c2.me, nonce: nn, sig: c2.d.signRaw(H('challenge', 'boot', nn)) }).find((m) => m.device === c2.me)!;
    expect(dopo.groups).toEqual([]);
  });
});

describe('T44 blocco dell\'unico telefono e poi recupero: il manifest c\'è ancora (S9)', () => {
  test('il manifest di un telefono bloccato resta leggibile con le 24 parole, e il ladro non può riscriverlo', () => {
    const t = rete();
    // Carla blocca l'unico telefono che aveva (rubato), usando le 24 parole dal computer di un amico
    const blocco = t.carla.block(t.c1, {});
    expect(t.boot.depositIdentity(blocco).ok).toBe(true);
    expect(t.r1.depositIdentity(blocco).ok).toBe(true);
    // il ladro prova a svuotare l'elenco dei gruppi dal telefono rubato
    t.pc1.hints.set(t.g, []);
    const esito = t.pc1.writeManifest([t.g]);
    expect(esito).toEqual({ boot: false, 'relay-1': false });
    // giorni dopo Carla ha un telefono nuovo
    t.net.clock.advance(20 * DAY);
    expect(readManifestsWithWords(t.carla, t.net).get(t.g)).toEqual(['relay-1']);
    const { phone: c2, groups } = recoverWithWords(t.carla, t.net);
    expect(groups).toEqual([t.g]);
    giro([c2, t.pa1, c2], t.g, 2);
    expect(c2.groupKind(t.g)).toBe('gruppo attuale');
  });
  test('un manifest non rinnovato scade dopo 36 mesi, non prima', () => {
    const t = rete();
    t.net.clock.advance(35 * 30 * DAY);
    expect(readManifestsWithWords(t.carla, t.net).size).toBe(1); // gruppo delle vacanze fermo da quasi tre anni: c'è ancora
    t.net.clock.advance(2 * 30 * DAY);
    expect(readManifestsWithWords(t.carla, t.net).size).toBe(0);
  });
  test('solo la radice giusta legge il manifest, e ogni challenge vale una volta sola', () => {
    const t = rete();
    const leggi = (rootPub: string, firma: (m: string) => string, nonce = t.boot.challenge()) => t.boot.manifests(t.carla.userId, { rootPub, nonce, sig: firma(H('challenge', 'boot', nonce)) });
    expect(leggi(t.bruno.rootPub, (m) => t.bruno.rootSignRaw(m))).toEqual([]);
    expect(leggi(t.carla.rootPub, (m) => t.bruno.rootSignRaw(m))).toEqual([]);
    const n = t.boot.challenge();
    expect(leggi(t.carla.rootPub, (m) => t.carla.rootSignRaw(m), n)).toHaveLength(1);
    expect(leggi(t.carla.rootPub, (m) => t.carla.rootSignRaw(m), n)).toEqual([]); // la stessa risposta riusata non vale
    expect(leggi(t.carla.rootPub, (m) => t.carla.rootSignRaw(m), 'inventata-dal-client')).toEqual([]);
    // un telefono bloccato non legge più l'elenco dei gruppi
    t.boot.depositIdentity(t.carla.block(t.c1, {}));
    const n2 = t.boot.challenge();
    expect(t.boot.manifests(t.carla.userId, { deviceId: t.c1.deviceId, nonce: n2, sig: t.c1.signRaw(H('challenge', 'boot', n2)) })).toEqual([]);
  });
});

describe('T46 telefono recuperato senza registro: riepilogo vuoto cifrato per la lista (S1, S7)', () => {
  test('pubblica la richiesta senza aver validato nulla; riceve per primi atto di nascita e registro', () => {
    const t = rete();
    const { phone: c2 } = recoverWithWords(t.carla, t.net);
    c2.sync(t.g);
    const sa = t.r1.session(t.a1.deviceId, (m) => t.a1.signRaw(m));
    const cp = t.r1.checkpoints(sa, t.g).find((c) => c.device === c2.me)!;
    expect(cp.body).toMatchObject({ hasCreateGroup: false, heads: {}, identity: {} });
    // non avendo un registro, lo cifra per i telefoni attivi degli utenti della lista d'accesso
    expect(cp.wraps).toEqual([...t.all.map((p) => p.me), c2.me].sort());
    expect(c2.canSign(t.g)).toBe(false);
    t.net.clock.advance(MIN);
    t.pb1.sync(t.g);
    const sc = t.r1.session(c2.me, (m) => c2.d.signRaw(m));
    const casella = t.r1.takeMailbox(sc).filter((e) => e.event.h.family !== 'identity');
    expect(casella[0].event.h.type).toBe('CreateGroup');
    expect(casella.slice(1, 3).every((e) => e.event.h.family === 'registry')).toBe(true);
  });
  test('chi è nella lista del relay ma non nel registro non riceve nulla', () => {
    const t = rete();
    // un relay in malafede aggiunge... non può: la lista è firmata. Ma può tornare a una lista vecchia in cui Carla c'era.
    const vecchio = t.r1.snapshot();
    t.a1.removeMember(t.g, 'mC');
    t.pa1.publishList(t.g, { confirmRemovals: true });
    giro([t.pa1, t.pa2, t.pb1, t.pb2], t.g, 2);
    t.r1.rollback(vecchio);
    const { phone: c2 } = recoverWithWords(t.carla, t.net);
    for (let i = 0; i < 3; i++) { t.net.clock.advance(DAY); giro([c2, t.pb1, t.pa2, c2], t.g, 1); }
    expect(t.r1.mailboxSize(c2.me)).toBe(0);
    expect(c2.st(t.g).exists).toBe(false);
    expect(c2.groupKind(t.g)).toBe('indizio scaduto');
  });
});

describe('T31 recupero quando niente è cifrato per il telefono nuovo: lo storico arriva giorni dopo (S7)', () => {
  test('la richiesta resta sul relay; chi risponde si collega dopo, senza mai incontrare chi chiede', () => {
    const t = rete();
    t.b1.expense(t.g, 'mB', 60, { mA: 20, mB: 20, mC: 20 });
    giro(t.all, t.g, 2);
    const { phone: c2 } = recoverWithWords(t.carla, t.net);
    c2.sync(t.g); // lunedì
    expect(c2.d.store.size).toBeLessThan(t.c1.store.size); // le buste sul relay non hanno un wrap per lui
    expect(c2.historyStatus(t.g)).toBe('non verificabile, nessuna fonte'); // e nemmeno i riepiloghi degli altri
    t.net.clock.advance(8 * DAY);
    c2.sync(t.g); // dopo una settimana ancora nessuno
    expect(c2.alerts).toContain('nessun altro dispositivo si è ancora collegato');
    t.net.clock.advance(DAY);
    t.pa1.sync(t.g); // Anna si collega il nono giorno: vede la richiesta e risponde nella casella
    t.net.clock.advance(2 * DAY);
    c2.sync(t.g);
    expect(c2.st(t.g).canonical()).toBe(t.pa1.st(t.g).canonical());
    expect(c2.historyStatus(t.g)).toBe('allineato a una sola fonte'); // Anna ha ricifrato il suo riepilogo anche per il telefono nuovo
    expect(c2.canSign(t.g)).toBe(true);
  });
});

describe('T04 la completezza non si può dimostrare (S7)', () => {
  test('due fonti concordi ma con la stessa lacuna; l\'evento che mancava a tutti si aggiunge quando arriva', () => {
    const t = rete();
    // una spesa che esiste solo sul secondo telefono di Anna, spento e mai sincronizzato
    const nascosta = t.a2.expense(t.g, 'mA', 300, { mA: 100, mB: 100, mC: 100 });
    giro([t.pa1, t.pb1, t.pb2], t.g, 2);
    const { phone: c2 } = recoverWithWords(t.carla, t.net);
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro([c2, t.pa1, t.pb1, c2], t.g, 1); }
    expect(c2.historyStatus(t.g)).toBe('allineato a 2 fonti'); // nessuna lacuna NOTA: non vuol dire "completo"
    expect(c2.d.store.has(nascosta.id)).toBe(false);
    const prima = c2.st(t.g).balances.EUR;
    t.net.clock.advance(DAY);
    giro([t.pa2, c2, t.pa1], t.g, 2); // il telefono spento si riaccende
    expect(c2.d.store.has(nascosta.id)).toBe(true); // l'evento valido arrivato dopo si aggiunge normalmente
    expect(c2.st(t.g).balances.EUR).not.toEqual(prima);
    expect(c2.st(t.g).canonical()).toBe(t.pa1.st(t.g).canonical());
  });
  test('fonte unica: lo stato lo dice', () => {
    const t = rete();
    const { phone: c2 } = recoverWithWords(t.carla, t.net);
    t.net.clock.advance(91 * DAY); // i riepiloghi di tutti sono scaduti; si ricollega solo Bruno
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro([c2, t.pb1, c2], t.g, 1); }
    expect(c2.st(t.g).exists).toBe(true);
    expect(c2.historyStatus(t.g)).toBe('allineato a una sola fonte');
  });
});

describe('T87 relay perso: i telefoni ripubblicano dallo storico locale (§13)', () => {
  test('il relay perde tutto; il proprietario rimette scheda e lista, gli altri identità e riepiloghi, e un telefono nuovo riceve tutta la storia', () => {
    const t = rete();
    const vecchia = t.b1.expense(t.g, 'mB', 60, { mA: 20, mB: 20, mC: 20 });
    giro(t.all, t.g, 2);
    t.r1.wipe();
    giro(t.all, t.g, 2);
    expect(t.r1.list(t.g)!.users.sort()).toEqual([t.anna.userId, t.bruno.userId, t.carla.userId].sort());
    expect(t.pa1.alerts).toContain('il relay relay-1 non ha più la lista d\'accesso: ripubblicata');
    const nuova = t.c1.msg(t.g, 'tutto a posto?');
    giro(t.all, t.g, 2);
    expect(t.pc1.delivery(t.g, nuova.id).deliveredToAll).toBe(true);
    const { phone: c2 } = recoverWithWords(t.carla, t.net);
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro([c2, t.pb1, c2], t.g, 1); }
    expect(c2.d.store.has(vecchia.id)).toBe(true); // sul relay non c'era più: arriva dallo storico di Bruno
  });
});

describe('T89, T90 (V6-15) recupero quando mancano informazioni', () => {
  test('blocco senza frontiera (non si sa qual era l\'ultimo evento buono): tutto ciò che veniva da quel telefono va in sospeso, uguale per tutti; un secondo blocco con la frontiera lo sblocca', () => {
    const t = rete();
    const spesa = t.c1.expense(t.g, 'mC', 90, { mA: 30, mB: 30, mC: 30 });
    giro(t.all, t.g, 2);
    const { phone: c2 } = recoverWithWords(t.carla, t.net);
    t.carla.block(t.c1, {}, c2.d); // il telefono nuovo non ha ancora la storia: non può indicare una frontiera
    const vivi = [c2, t.pa1, t.pa2, t.pb1, t.pb2];
    for (let i = 0; i < 3; i++) { t.net.clock.advance(MIN); giro(vivi, t.g, 1); }
    expect(new Set(vivi.map((p) => p.st(t.g).canonical())).size).toBe(1);
    const sospesa = (c2.st(t.g).events.get(spesa.id)!.activeReasons ?? []).length > 0;
    expect(sospesa).toBe(true); // la spesa vera di Carla è in sospeso: non si sa se l'ha scritta lei o il ladro
    // ora che ha la storia, Carla riconosce l'ultimo evento suo e aggiunge la frontiera con un secondo blocco
    t.carla.block(t.c1, { [t.g]: spesa.id }, c2.d);
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro(vivi, t.g, 1); }
    for (const p of vivi) {
      expect(p.st(t.g).knownGaps, p.d.name).toEqual([]);
      expect(p.st(t.g).events.get(spesa.id)!.activeReasons ?? []).toEqual([]);
    }
    expect(new Set(vivi.map((p) => p.st(t.g).canonical())).size).toBe(1);
  });

  test('frontiera che indica un evento che a un telefono non è arrivato: quel telefono lo dichiara come lacuna', () => {
    const t = rete();
    const ultima = t.a2.msg(t.g, 'ultimo messaggio prima del furto');
    t.r1.withhold = (env, reader) => reader === t.b1.deviceId && env.event.id === ultima.id;
    t.r1.dropMailbox = (env, target) => target === t.b1.deviceId && env.event.id === ultima.id;
    giro(t.all, t.g, 2);
    t.anna.block(t.a2, { [t.g]: ultima.id }, t.a1);
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro(t.all, t.g, 1); }
    expect(t.pb1.st(t.g).knownGaps).toContain('frontiera di blocco mancante');
    expect(t.pb1.historyStatus(t.g)).toBe('con lacune note');
    expect(t.pc1.st(t.g).knownGaps).toEqual([]);
    t.r1.withhold = null; t.r1.dropMailbox = null;
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro(t.all, t.g, 1); }
    expect(t.pb1.st(t.g).knownGaps).toEqual([]);
    expect(t.pb1.st(t.g).canonical()).toBe(t.pc1.st(t.g).canonical());
  });

  test('relay che trattiene tutto a un solo telefono: stati diversi, ma chi è indietro lo sa e nessuno dichiara una consegna falsa', () => {
    const t = rete();
    const e = t.b1.expense(t.g, 'mB', 60, { mA: 20, mB: 20, mC: 20 });
    t.r1.withhold = (env, reader) => reader === t.c1.deviceId && env.event.id === e.id;
    t.r1.dropMailbox = (env, target) => target === t.c1.deviceId && env.event.id === e.id;
    for (let i = 0; i < 3; i++) { t.net.clock.advance(MIN); giro(t.all, t.g, 1); }
    expect(t.c1.store.has(e.id)).toBe(false);
    expect(t.pc1.st(t.g).canonical()).not.toBe(t.pa1.st(t.g).canonical()); // telefoni con dati diversi vedono cose diverse
    expect(t.pc1.historyStatus(t.g)).toBe('con lacune note'); // ma Carla lo sa: i riepiloghi altrui mostrano una testa che non ha
    expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ reached: 3, waiting: 1, deliveredToAll: false });
    // il relay smette (o Carla riceve l'evento per un'altra via): si riallineano
    t.r1.withhold = null; t.r1.dropMailbox = null;
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro(t.all, t.g, 1); }
    expect(t.pc1.st(t.g).canonical()).toBe(t.pa1.st(t.g).canonical());
    expect(t.pb1.delivery(t.g, e.id).deliveredToAll).toBe(true);
  });

  test('relay che trattiene solo le buste del registro: la casella ripara da sola', () => {
    const t = rete();
    const e = t.b1.msg(t.g, 'passa lo stesso');
    t.r1.withhold = (env, reader) => reader === t.c1.deviceId && env.event.id === e.id;
    for (let i = 0; i < 2; i++) { t.net.clock.advance(MIN); giro(t.all, t.g, 1); }
    expect(t.c1.store.get(e.id)?.erasable).toBe('passa lo stesso');
  });

  test('ciò che tutti hanno perso non torna: nessuno stato dice "completo"', () => {
    const t = rete();
    const persa = t.b1.expense(t.g, 'mB', 60, { mA: 20, mB: 20, mC: 20 });
    giro([t.pb1, t.pa1, t.pb1], t.g, 1); // ce l'hanno solo il telefono di Bruno e quello di Anna: "replicato"
    expect(t.pb1.delivery(t.g, persa.id).replicated).toBe(true);
    // i due telefoni vanno distrutti lo stesso giorno, e le buste sul relay scadono prima che qualcun altro si colleghi
    t.net.clock.advance(100 * DAY);
    const vivi = [t.pa2, t.pb2, t.pc1];
    for (let i = 0; i < 3; i++) { t.net.clock.advance(MIN); giro(vivi, t.g, 1); }
    for (const p of vivi) {
      expect(p.d.store.has(persa.id)).toBe(false);
      expect(p.historyStatus(t.g)).toBe('allineato a 2 fonti'); // nessuna lacuna NOTA: per questo non si scrive mai "completo"
    }
    expect(new Set(vivi.map((p) => p.st(t.g).canonical())).size).toBe(1); // tra loro concordano, sulla storia senza quella spesa
  });
});

describe('T17 proprietario perso: gruppo nuovo con riporto dei saldi e controllo incrociato (§13.2)', () => {
  function vecchioENuovo() {
    const t = rete();
    t.a1.expense(t.g, 'mA', 90, { mA: 30, mB: 30, mC: 30 });
    t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 });
    t.c1.expense(t.g, 'mC', 500, { mA: 500 }, 'JPY');
    giro(t.all, t.g, 2);
    // Anna (proprietaria) perde telefoni e 24 parole. Bruno apre un gruppo nuovo e invita Carla e la "nuova Anna".
    const anna2 = t.w.user('anna-nuova'); const n1 = anna2.addDevice(); ownChain(t.w, n1);
    const pn = new Phone(n1, t.net);
    const g2 = t.b1.createGroup('n1');
    expect(t.pb1.publishList(g2).ok).toBe(true);
    t.pb1.sync(g2);
    entra(g2, t.pb1, t.pc1, 'n2', t.w);
    entra(g2, t.pb1, pn, 'n3', t.w);
    const nuovi = [t.pb1, t.pc1, pn];
    giro(nuovi, g2, 3);
    return { ...t, anna2, pn, g2, nuovi };
  }

  // l'abbinamento che Carla calcola DA SÉ: per persona, più quello a mano (Anna ha un'identità nuova) che lei stessa conferma
  const mappa = (t: ReturnType<typeof vecchioENuovo>) => matchSeats(t.c1.state(t.g), t.c1.state(t.g2), { mA: 'n3' }).map;

  test('i posti si abbinano per persona; quello di chi ha cambiato identità si abbina a mano; i saldi tornano al centesimo', () => {
    const t = vecchioENuovo();
    const oldSt = t.b1.state(t.g);
    const auto = matchSeats(oldSt, t.b1.state(t.g2));
    expect(auto.map).toEqual({ mB: 'n1', mC: 'n2' });
    expect(auto.unmatched).toEqual(['mA']); // Anna ha un'identità nuova: l'abbinamento lo fa a mano chi crea il gruppo
    const { map } = matchSeats(oldSt, t.b1.state(t.g2), { mA: 'n3' });
    const riporti = carryOver(t.b1, t.g2, t.g, oldSt, map);
    expect(riporti.length).toBe(debtsOf(oldSt.balances).length);
    // ogni riporto cita nella parte fissa il vecchio gruppo e i due vecchi posti
    for (const r of riporti) expect(r.h.payload.carry).toMatchObject({ groupId: t.g });
    expect(riporti.every((r) => r.erasable === undefined)).toBe(true);
    giro(t.nuovi, t.g2, 3);
    // i saldi del gruppo nuovo sono quelli del vecchio, posto per posto
    const nuovo = t.c1.state(t.g2).balances;
    for (const cur of Object.keys(oldSt.balances)) for (const [m, v] of Object.entries(oldSt.balances[cur])) expect(nuovo[cur]?.[map[m]] ?? '0', `${cur} ${m}`).toBe(v);
    // controllo incrociato: Carla, che ha il gruppo vecchio, rifà i conti da sé
    expect(checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), mappa(t))).toEqual([]);
    expect(t.c1.state(t.g).exists).toBe(true); // il vecchio gruppo resta consultabile
  });

  test('chi riporta un saldo sbagliato viene scoperto da chiunque abbia il gruppo vecchio', () => {
    const t = vecchioENuovo();
    const oldSt = t.b1.state(t.g);
    const { map } = matchSeats(oldSt, t.b1.state(t.g2), { mA: 'n3' });
    const riporti = carryOver(t.b1, t.g2, t.g, oldSt, map);
    // Bruno "aggiusta" un riporto che lo riguarda
    const suo = riporti.find((r) => r.h.payload.carry.debtor === 'mB' || r.h.payload.carry.creditor === 'mB')!;
    const p = suo.h.payload;
    t.b1.sign(t.g2, 'members', 'ExpenseEdited', { ...p, total: '1', shares: [{ member: p.shares[0].member, amount: '1' }] }, [suo.id], { domain: 'expenses' });
    giro(t.nuovi, t.g2, 3);
    const diff = checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), mappa(t));
    expect(diff.length).toBeGreaterThan(0);
    expect(diff.some((d) => d.startsWith('mB '))).toBe(true);
  });

  test('una voce arrivata nel gruppo vecchio dopo il riporto: il confronto si ripete e segnala la differenza', () => {
    const t = vecchioENuovo();
    const { map } = matchSeats(t.b1.state(t.g), t.b1.state(t.g2), { mA: 'n3' });
    carryOver(t.b1, t.g2, t.g, t.b1.state(t.g), map);
    giro(t.nuovi, t.g2, 3);
    expect(checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), mappa(t))).toEqual([]);
    t.b2.expense(t.g, 'mB', 12, { mB: 6, mC: 6 }); // l'altro telefono di Bruno era rimasto indietro
    giro([t.pb2, t.pc1, t.pb2], t.g, 2);
    expect(checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), mappa(t)).sort()).toEqual(['mB EUR: nel gruppo vecchio ' + t.c1.state(t.g).balances.EUR.mB + ', riportato ' + (BigInt(t.c1.state(t.g).balances.EUR.mB) - 6n), 'mC EUR: nel gruppo vecchio ' + t.c1.state(t.g).balances.EUR.mC + ', riportato ' + (BigInt(t.c1.state(t.g).balances.EUR.mC) + 6n)].sort());
  });

  test('debito più grande del limite di una singola spesa: più riporti, stesso totale', () => {
    const t = vecchioENuovo();
    const oldSt = t.b1.state(t.g);
    const { map } = matchSeats(oldSt, t.b1.state(t.g2), { mA: 'n3' });
    const riporti = carryOver(t.b1, t.g2, t.g, oldSt, map, 7n); // limite finto di 7 centesimi per spesa
    expect(riporti.length).toBeGreaterThan(debtsOf(oldSt.balances).length);
    expect(riporti.every((r) => BigInt(r.h.payload.total) <= 7n)).toBe(true);
    giro(t.nuovi, t.g2, 3);
    expect(checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), mappa(t))).toEqual([]);
  });

  test('posto senza abbinamento: il riporto si ferma e lo dice', () => {
    const t = vecchioENuovo();
    const oldSt = t.b1.state(t.g);
    expect(() => carryOver(t.b1, t.g2, t.g, oldSt, matchSeats(oldSt, t.b1.state(t.g2)).map)).toThrow('posto senza abbinamento: mA');
  });
});
