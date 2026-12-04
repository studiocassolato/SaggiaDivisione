// Scenari di trasporto: chi può entrare sul relay. Identità (S0), lista d'accesso (S1), inviti e cambio relay (S8).
import { describe, expect, test } from 'vitest';
import { evalIdentity } from '../src/core/evaluate.js';
import { Phone } from '../src/sim/client.js';
import { DAY, listHash, type AccessList } from '../src/sim/relay.js';
import type { Device, User } from '../src/sim/world.js';
import { entra, giro, ownChain, rete } from './rete.js';

const sess = (t: ReturnType<typeof rete>, d: Device) => t.r1.session(d.deviceId, (m) => d.signRaw(m));
/** una lista scritta a mano, per fare ciò che un client onesto non farebbe */
function lista(t: ReturnType<typeof rete>, by: Device | User, o: Partial<AccessList>): AccessList {
  const cur = t.r1.list(t.g)!;
  const isDev = 'deviceId' in by;
  const l: AccessList = {
    groupId: t.g, relayId: 'relay-1', users: cur.users, counter: cur.counter + 1, prevHash: listHash(cur), fromLink: cur.fromLink,
    signer: isDev ? { kind: 'device', deviceId: by.deviceId } : { kind: 'root', userId: by.userId, rootPub: by.rootPub }, sig: '', ...o,
  };
  l.sig = isDev ? by.signRaw(listHash(l)) : by.rootSignRaw(listHash(l));
  return l;
}

describe('T12 ingresso con proprietario e invitato mai online insieme (S8)', () => {
  test('invito, richiesta, ammissione e storico avvengono in momenti diversi', () => {
    const t = rete({ soloAnna: true });
    const inv = t.pa1.invite(t.g); // lunedì: Anna manda l'invito e spegne il telefono
    t.net.clock.advance(DAY);
    expect(t.pb1.requestEntry(inv).ok).toBe(true); // martedì: Bruno si presenta
    expect(sess(t, t.b1).ok(t.g)).toBe(false); // in sala d'attesa non legge nulla
    t.net.clock.advance(DAY);
    const reqs = t.pa1.pendingRequests(t.g); // mercoledì: Anna vede la richiesta, con l'invito usato e il codice
    expect(reqs).toHaveLength(1);
    expect(reqs[0]).toMatchObject({ inviteId: inv.id, inviter: t.anna.userId, code: t.pb1.code });
    t.pa1.admit(t.g, reqs[0], 'mB');
    expect(t.pa1.pendingRequests(t.g)).toHaveLength(0);
    t.net.clock.advance(DAY);
    t.pb1.sync(t.g); // giovedì: Bruno entra, ma gli manca l'inizio della storia
    expect(t.pb1.canSign(t.g)).toBe(false);
    expect(t.pb1.historyStatus(t.g)).toBe('non verificabile, nessuna fonte'); // nessun riepilogo altrui è ancora leggibile da lui
    t.net.clock.advance(DAY); t.pa1.sync(t.g); // venerdì: Anna gliela mette in casella
    t.net.clock.advance(DAY); t.pb1.sync(t.g); // sabato
    expect(t.pb1.canSign(t.g)).toBe(true);
    expect(t.pb1.st(t.g).canonical()).toBe(t.pa1.st(t.g).canonical());
    expect(t.pb1.historyStatus(t.g)).toBe('allineato a una sola fonte'); // in due non si può fare di meglio
  });

  test('invito scaduto o con scadenza troppo lunga', () => {
    const t = rete({ soloAnna: true });
    const inv = t.pa1.invite(t.g);
    t.net.clock.advance(8 * DAY);
    expect(t.pb1.requestEntry(inv)).toMatchObject({ ok: false, why: 'invito scaduto' });
    expect(t.pb1.requestEntry(t.pa1.invite(t.g, 30))).toMatchObject({ ok: false, why: 'invito con scadenza troppo lunga' });
    // una richiesta scade insieme al suo invito
    const inv2 = t.pa1.invite(t.g, 2);
    expect(t.pb1.requestEntry(inv2).ok).toBe(true);
    t.net.clock.advance(3 * DAY);
    expect(t.pa1.pendingRequests(t.g)).toHaveLength(0);
    // chi non è mai entrato: la sua catena d'identità si toglie 30 giorni dopo la scadenza
    expect(t.r1.identityOf(t.bruno.userId).length).toBeGreaterThan(0);
    t.net.clock.advance(31 * DAY);
    t.pa1.pendingRequests(t.g);
    expect(t.r1.identityOf(t.bruno.userId)).toHaveLength(0);
  });

  test('sala d\'attesa piena: 5 richieste per invito, 10 per chi invita; un altro membro può ancora invitare', () => {
    const t = rete();
    const nuovo = (i: number) => { const u = t.w.user('ospite' + i); const d = u.addDevice(); ownChain(t.w, d); return new Phone(d, t.net); };
    const inv1 = t.pb1.invite(t.g), inv2 = t.pb1.invite(t.g), inv3 = t.pb1.invite(t.g);
    const esiti: string[] = [];
    for (let i = 0; i < 6; i++) esiti.push(nuovo(i).requestEntry(inv1).why ?? 'ok');
    expect(esiti).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'troppe richieste per questo invito']);
    for (let i = 6; i < 11; i++) expect(nuovo(i).requestEntry(inv2).ok).toBe(true);
    expect(nuovo(11).requestEntry(inv3)).toMatchObject({ ok: false, why: 'sala d\'attesa piena per chi ha invitato' });
    // Bruno ha riempito la SUA parte di sala, non quella degli altri
    const vero = nuovo(12);
    expect(vero.requestEntry(t.pc1.invite(t.g)).ok).toBe(true);
    expect(t.pa1.pendingRequests(t.g)).toHaveLength(11);
    // il proprietario rifiuta: la richiesta sparisce
    t.r1.rejectRequest(sess(t, t.a1), t.g, vero.user.userId);
    expect(t.pa1.pendingRequests(t.g)).toHaveLength(10);
    // un membro qualunque non può rifiutare
    t.r1.rejectRequest(sess(t, t.c1), t.g, t.pa1.pendingRequests(t.g)[0].userId);
    expect(t.pa1.pendingRequests(t.g)).toHaveLength(10);
  });

  test('invito firmato da chi non è membro: il relay non lo accetta', () => {
    const t = rete({ soloAnna: true });
    const inv = { ...t.pa1.invite(t.g), signer: t.b1.deviceId };
    expect(t.pc1.requestEntry(inv)).toMatchObject({ ok: false, why: 'invito non valido' });
    const suo = { ...t.pa1.invite(t.g), signer: t.b1.deviceId }; suo.sig = t.b1.signRaw('x');
    expect(t.pc1.requestEntry(suo).ok).toBe(false);
  });
});

describe('T30 molti eventi d\'identità: il primo blocco è sempre accettato (S0)', () => {
  test('limiti di frequenza sugli AddDevice e sui blocchi ripetuti, mai sul primo blocco', () => {
    const t = rete();
    const nuovi: Device[] = [];
    const esiti: boolean[] = [];
    for (let i = 0; i < 8; i++) { const d = t.anna.addDevice(); nuovi.push(d); esiti.push(t.r1.depositIdentity(d.addDeviceEvent).ok); }
    // Anna ne aveva già depositati 2 questo mese: ne passano altri 6, poi basta
    expect(esiti).toEqual([true, true, true, true, true, true, false, false]);
    // ogni telefono, anche il settimo che il relay non conosce, si può bloccare: il primo blocco passa sempre.
    // Per un telefono che il relay non conosce, il blocco arriva insieme al suo AddDevice (il relay non tiene blocchi "di nessuno")
    const ignoto = t.anna.block(nuovi[6]);
    expect(t.r1.depositIdentity(ignoto)).toMatchObject({ ok: false, why: 'blocco di un dispositivo sconosciuto' });
    for (const d of [t.a2, ...nuovi]) expect(t.r1.depositIdentity(d === nuovi[6] ? ignoto : t.anna.block(d), false, [d.addDeviceEvent]).ok, d.name).toBe(true);
    expect(t.r1.depositIdentity(nuovi[6].addDeviceEvent).ok).toBe(true); // ora è bloccato: il suo AddDevice è innocuo e passa
    // blocchi ulteriori dello stesso telefono (servono solo ad aggiungere frontiere): 4 in 30 giorni
    const extra = [0, 1, 2, 3, 4].map(() => t.r1.depositIdentity(t.anna.block(t.a2)).ok);
    expect(extra).toEqual([true, true, true, true, false]);
    // sono limiti del relay, non regole: un evento d'identità autentico arrivato per altra via vale comunque
    t.b1.add(nuovi[7].addDeviceEvent);
    expect(evalIdentity(t.b1.store.values()).devices.has(nuovi[7].deviceId)).toBe(true);
    // dopo 30 giorni si riparte
    t.net.clock.advance(31 * DAY);
    expect(t.r1.depositIdentity(nuovi[7].addDeviceEvent).ok).toBe(true);
    expect(t.r1.depositIdentity(t.anna.block(t.a2)).ok).toBe(true);
  });
  test('il relay accetta solo eventi che verificano sotto la radice di quell\'utente', () => {
    const t = rete();
    const ev = t.bruno.addDevice().addDeviceEvent;
    expect(t.r1.depositIdentity({ ...ev, h: { ...ev.h, groupId: t.anna.userId } }).ok).toBe(false);
    expect(t.r1.depositIdentity({ ...ev, sig: 'falsa' }).ok).toBe(false);
    const dario = t.w.user('dario');
    expect(t.r1.depositIdentity(dario.addDevice().addDeviceEvent)).toMatchObject({ ok: false, why: 'utente sconosciuto a questo relay' });
  });
});

describe('T62 liste d\'accesso che il relay rifiuta (S1)', () => {
  test('senza il proprietario, prima lista con contatore sbagliato, firmata da chi non può', () => {
    const t = rete();
    expect(t.r1.publishList(lista(t, t.a1, { users: [t.bruno.userId, t.carla.userId] }))).toMatchObject({ ok: false, why: 'lista senza il proprietario' });
    expect(t.r1.publishList(lista(t, t.anna, { users: [t.bruno.userId], counter: 99 }))).toMatchObject({ ok: false, why: 'lista senza il proprietario' });
    expect(t.r1.publishList(lista(t, t.b1, {})).ok).toBe(false); // Bruno non è il proprietario
    expect(t.r1.publishList(lista(t, t.bruno, { counter: 99 })).ok).toBe(false);
    expect(t.r1.publishList(lista(t, t.a1, { relayId: 'relay-2' }))).toMatchObject({ ok: false, why: 'lista firmata per un altro relay' });
    const semplice = t.anna.addDevice({ role: 'simple' });
    t.r1.depositIdentity(semplice.addDeviceEvent);
    expect(t.r1.publishList(lista(t, semplice, {})).ok).toBe(false); // solo un telefono "principale"
    // gruppo nuovo: la prima lista ha contatore 0, nessuna precedente, e la scheda deve corrispondere al gruppo
    const g2 = t.b1.createGroup('n1');
    const cg = [...t.b1.store.values()].find((e) => e.h.type === 'CreateGroup' && e.h.signer.kind === 'device' && e.h.signer.deviceId === t.b1.deviceId)!;
    const prima = (o: Partial<AccessList>) => {
      const l: AccessList = { groupId: g2, relayId: 'relay-1', users: [t.bruno.userId], counter: 0, prevHash: null, fromLink: cg.id, card: { creator: t.bruno.userId, createGroupId: cg.id }, signer: { kind: 'device', deviceId: t.b1.deviceId }, sig: '', ...o };
      l.sig = t.b1.signRaw(listHash(l));
      return t.r1.publishList(l);
    };
    expect(prima({ counter: 1 })).toMatchObject({ ok: false, why: 'la prima lista ha contatore 0 e nessuna precedente' });
    expect(prima({ card: undefined })).toMatchObject({ ok: false, why: 'manca la scheda del gruppo' });
    expect(prima({ card: { creator: t.anna.userId, createGroupId: cg.id } })).toMatchObject({ ok: false, why: 'la scheda non corrisponde al gruppo' });
    expect(prima({}).ok).toBe(true);
    expect(t.r1.card(g2)).toEqual({ creator: t.bruno.userId, createGroupId: cg.id });
  });
});

describe('T50 telefono principale rubato e lista d\'accesso (S1, F-08)', () => {
  test('non può saltare il contatore né riscrivere la storia delle liste; la radice sì', () => {
    const t = rete();
    const cur = t.r1.list(t.g)!;
    expect(t.r1.publishList(lista(t, t.a2, { counter: cur.counter + 1000 }))).toMatchObject({ ok: false, why: 'contatore o lista precedente non corrispondono' });
    expect(t.r1.publishList(lista(t, t.a2, { prevHash: 'inventato' })).ok).toBe(false);
    expect(t.r1.list(t.g)).toEqual(cur);
    // la radice salta in avanti; da lì un telefono prosegue solo citando quella lista
    expect(t.pa1.publishList(t.g, { root: t.anna, counter: cur.counter + 50 }).ok).toBe(true);
    expect(t.r1.publishList(lista(t, t.a1, { counter: cur.counter + 1, prevHash: listHash(cur) })).ok).toBe(false);
    expect(t.r1.publishList(lista(t, t.a1, {})).ok).toBe(true);
    expect(t.r1.list(t.g)!.counter).toBe(cur.counter + 51);
    // la radice non può tornare indietro
    expect(t.r1.publishList(lista(t, t.anna, { counter: 3 })).ok).toBe(false);
  });

  test('il ladro fa entrare un complice: dopo il blocco l\'app propone nello stesso gesto la lista senza di lui', () => {
    const t = rete();
    const ultimoBuono = t.a2.msg(t.g, 'ultimo messaggio vero da questo telefono');
    giro(t.all, t.g, 2);
    // furto: dal telefono a2 il ladro aggiunge Mallory e pubblica una lista formalmente perfetta
    const mallory = t.w.user('mallory'); const m1 = mallory.addDevice(); ownChain(t.w, m1);
    const pm = new Phone(m1, t.net); pm.hints.set(t.g, ['relay-1']);
    t.a2.add(m1.addDeviceEvent);
    t.a2.addMember(t.g, 'mX', mallory);
    expect(t.pa2.publishList(t.g).ok).toBe(true);
    t.pa2.push(t.g);
    giro([pm, t.pa2, pm], t.g, 1);
    expect(sess(t, m1).ok(t.g)).toBe(true); // il relay lo fa entrare: la lista è un permesso di trasporto
    // Anna blocca il telefono rubato, con la frontiera all'ultimo evento buono
    t.pa1.pull(t.g);
    t.anna.block(t.a2, { [t.g]: ultimoBuono.id }, t.a1);
    expect(t.a1.state(t.g).currentMembers).not.toContain(mallory.userId); // per il registro Mallory non è mai entrato
    // sincronizzando, l'app NON toglie nessuno da sola...
    t.pa1.sync(t.g);
    expect(t.r1.list(t.g)!.users).toContain(mallory.userId);
    expect(t.pa1.alerts).toContain('la lista corretta toglierebbe utenti: serve la conferma del proprietario');
    // ...ma mostra chi uscirebbe, e con la conferma lo fa
    expect(t.pa1.listDiff(t.g)).toEqual({ entering: [], leaving: [mallory.userId] });
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    expect(sess(t, m1).ok(t.g)).toBe(false);
    expect(sess(t, t.a2).ok(t.g)).toBe(false); // e il telefono rubato è fuori perché bloccato
    // il telefono rubato non può rimettere la sua lista
    expect(t.r1.publishList(lista(t, t.a2, { users: [...t.r1.list(t.g)!.users, mallory.userId] }))).toMatchObject({ ok: false, why: 'non firmata da un dispositivo principale valido del proprietario' });
    // anche prima della conferma, chi ha ricevuto il blocco non cifra più nulla per Mallory né per il telefono rubato
    giro([t.pb1], t.g, 1);
    expect(t.pb1.recipients(t.g)).not.toContain(m1.deviceId);
    expect(t.pb1.recipients(t.g)).not.toContain(t.a2.deviceId);
  });
});

describe('T32 lista d\'accesso riportata indietro dal relay, o ricavata da un ramo nullo (S1)', () => {
  test('relay tornato a prima dell\'ingresso di Carla: avviso, e il telefono del proprietario la rimette da solo', () => {
    const t = rete({ soloAnna: true });
    entra(t.g, t.pa1, t.pb1, 'mB', t.w);
    giro([t.pa1, t.pb1], t.g, 2);
    const vecchio = t.r1.snapshot();
    entra(t.g, t.pa1, t.pc1, 'mC', t.w);
    giro([t.pa1, t.pb1, t.pc1], t.g, 3);
    t.r1.rollback(vecchio);
    expect(sess(t, t.c1).ok(t.g)).toBe(false);
    giro([t.pb1, t.pc1], t.g, 1);
    expect(t.pb1.alerts).toContain('il relay relay-1 è tornato a una lista vecchia');
    expect(t.pc1.alerts.some((a) => a.startsWith('accesso negato da relay-1'))).toBe(true);
    expect(t.pb1.recipients(t.g)).toContain(t.c1.deviceId); // i wrap seguono il registro, non la lista
    t.net.clock.advance(DAY);
    t.pa1.sync(t.g); // aggiungere chi manca non richiede conferma
    expect(t.r1.list(t.g)!.users).toContain(t.carla.userId);
    const e = t.b1.msg(t.g, 'ci siamo di nuovo tutti');
    giro([t.pa1, t.pb1, t.pc1], t.g, 3);
    expect(t.c1.store.get(e.id)?.erasable).toBe('ci siamo di nuovo tutti');
    expect(t.pb1.resets).toBeGreaterThan(0); // il punto di lettura non corrispondeva più: riletto da zero
    expect(new Set([t.pa1, t.pb1, t.pc1].map((p) => p.st(t.g).canonical())).size).toBe(1);
  });

  test('relay tornato a quando Carla c\'era ancora: lei si ricollega ma non apre nulla; toglierla di nuovo richiede la conferma', () => {
    const t = rete();
    const vecchio = t.r1.snapshot();
    t.a1.removeMember(t.g, 'mC');
    expect(t.pa1.publishList(t.g).ok).toBe(false); // nemmeno il proprietario toglie qualcuno senza conferma...
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true); // ...qui la dà, sul telefono dove ha appena firmato la rimozione
    giro([t.pa1, t.pb1], t.g, 2);
    expect(sess(t, t.c1).ok(t.g)).toBe(false);
    t.r1.rollback(vecchio);
    expect(sess(t, t.c1).ok(t.g)).toBe(true);
    const e = t.b1.msg(t.g, 'solo per chi è rimasto');
    giro([t.pb1, t.pc1, t.pa1, t.pc1], t.g, 2);
    expect(t.pb1.recipients(t.g)).not.toContain(t.c1.deviceId);
    expect(t.c1.store.has(e.id)).toBe(false);
    expect(t.r1.mailboxSize(t.c1.deviceId)).toBe(0); // nessuno le manda lo storico: per il registro non è più membro
    expect(t.pb1.alerts).toContain('il relay relay-1 è tornato a una lista vecchia');
    expect(t.r1.list(t.g)!.users).toContain(t.carla.userId);
    expect(t.pa1.listDiff(t.g).leaving).toEqual([t.carla.userId]);
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    expect(sess(t, t.c1).ok(t.g)).toBe(false);
  });

  test('lista pubblicata da un ramo del registro poi risultato nullo: avviso a tutti, nessun wrap all\'intruso', () => {
    const t = rete();
    const dario = t.w.user('dario'), elena = t.w.user('elena');
    const d1 = dario.addDevice(), e1 = elena.addDevice();
    for (const d of [t.a1, t.a2]) d.add(d1.addDeviceEvent, e1.addDeviceEvent);
    // i due telefoni di Anna aggiungono una persona diversa nello stesso momento: il registro si biforca, un ramo perderà
    const x1 = t.a1.addMember(t.g, 'mD', dario), x2 = t.a2.addMember(t.g, 'mE', elena);
    t.pa1.push(t.g); t.pa2.push(t.g);
    giro(t.all, t.g, 2);
    const st = t.a1.state(t.g);
    expect(st.nullLinks.length).toBe(1);
    const nullo = st.nullLinks[0];
    const [perdente, intruso] = nullo === x1.id ? [t.a1, dario] : [t.a2, elena];
    expect([x1.id, x2.id]).toContain(nullo);
    expect(st.currentMembers).not.toContain(intruso.userId);
    // il telefono perdente aveva pubblicato la lista ricavata dal SUO ramo, prima di sapere dell'altro
    const cur = t.r1.list(t.g)!;
    expect(t.r1.publishList(lista(t, perdente, { users: [...new Set([...cur.users, intruso.userId])].sort(), fromLink: nullo })).ok).toBe(true);
    giro(t.all, t.g, 1);
    for (const p of [t.pb1, t.pc1]) {
      expect(p.alerts).toContain('la lista d\'accesso è ricavata da un ramo nullo o senza effetto del registro');
      expect(p.recipients(t.g)).not.toContain((intruso === dario ? d1 : e1).deviceId);
    }
    const owner = [t.pa1, t.pa2].find((p) => p.alerts.includes('la lista corretta toglierebbe utenti: serve la conferma del proprietario'))!;
    expect(owner).toBeDefined();
    expect(owner.listDiff(t.g).leaving).toEqual([intruso.userId]);
    expect(owner.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    expect(t.r1.list(t.g)!.users).not.toContain(intruso.userId);
  });
});

describe('T35 cambio di relay con un telefono che resta indietro (S7, S8)', () => {
  test('Carla non passa mai al relay nuovo; tolto il vecchio, ritrova il gruppo con un invito', () => {
    const t = rete();
    const r2 = t.net.addRelay('relay-2');
    const attivi = [t.pa1, t.pa2, t.pb1, t.pb2]; // Carla ha il telefono spento da prima del trasloco
    t.a1.setRelays(t.g, ['relay-1', 'relay-2']);
    expect(t.pa1.publishList(t.g).ok).toBe(true); // prima lista (con la scheda) anche sul relay nuovo
    expect(r2.card(t.g)).toEqual(t.r1.card(t.g));
    giro(attivi, t.g, 3);
    // aiuto alla decisione: chi ha un riepilogo valido sul vecchio ne ha uno anche sul nuovo?
    const stato = t.pa1.migration(t.g, 'relay-1', 'relay-2');
    expect(stato.filter((x) => !x.moved).map((x) => x.device)).toEqual([t.c1.deviceId]);
    expect(stato.filter((x) => x.moved)).toHaveLength(4);
    // passano 90 giorni: il riepilogo di Carla sul vecchio relay è scaduto, il criterio è soddisfatto
    for (let i = 0; i < 4; i++) { t.net.clock.advance(25 * DAY); giro(attivi, t.g, 1); }
    expect(t.pa1.migration(t.g, 'relay-1', 'relay-2').every((x) => x.moved)).toBe(true);
    t.anna.rootSign(t.a1, t.g, 'registry', 'SetRelays', { relays: ['relay-2'] }); // togliere un relay: solo con le 24 parole
    giro(attivi, t.g, 3);
    expect(t.pb1.st(t.g).relays).toEqual(['relay-2']);
    t.net.down.add('relay-1'); // il vecchio relay viene spento

    t.net.clock.advance(120 * DAY);
    giro(attivi, t.g, 1);
    t.pc1.sync(t.g); // Carla riaccende: conosce solo il relay vecchio
    expect(t.pc1.alerts.some((a) => a.includes('chiedi un nuovo invito a un membro'))).toBe(true);
    expect(t.pc1.st(t.g).relays).toEqual(['relay-1']);
    // un invito falso non la sposta
    expect(t.pc1.followInvite({ ...t.pb1.invite(t.g), signer: 'sconosciuto' })).toBe(false);
    // Bruno le manda un invito vero: lei lo usa solo per farsi trovare e ricevere, e convalida tutto col suo registro
    expect(t.pc1.followInvite(t.pb1.invite(t.g))).toBe(true);
    giro([t.pc1, t.pb1, t.pc1], t.g, 2);
    expect(t.pc1.st(t.g).relays).toEqual(['relay-2']); // ora il relay lo dice il SUO registro, non l'invito
    expect(t.pc1.st(t.g).canonical()).toBe(t.pb1.st(t.g).canonical());
    const e = t.c1.msg(t.g, 'rieccomi');
    giro([t.pc1, t.pb1], t.g, 2);
    expect(t.b1.store.get(e.id)?.erasable).toBe('rieccomi');
  });
});

describe('T91 avviso di rimozione: chi viene tolto riceve un\'ultima busta (S1, S7)', () => {
  test('Carla viene rimossa mentre ha il telefono spento: al rientro il relay non la fa entrare, ma in casella trova il perché', () => {
    const t = rete();
    const ultima = t.b1.msg(t.g, 'scritto mentre Carla era ancora nel gruppo e offline');
    giro([t.pa1, t.pb1, t.pa1], t.g, 2);
    t.a1.removeMember(t.g, 'mC');
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    const dopo = t.b1.msg(t.g, 'scritto dopo la rimozione');
    giro([t.pa1, t.pb1], t.g, 2);
    t.net.clock.advance(30 * DAY);
    t.pc1.sync(t.g);
    expect(sess(t, t.c1).ok(t.g)).toBe(false);
    const st = t.pc1.st(t.g);
    expect(st.currentMembers).not.toContain(t.carla.userId); // il suo registro ora dice che è uscita
    expect(t.pc1.groupKind(t.g)).toBe('gruppo passato');
    expect(t.pc1.alerts).toContain('sei stato rimosso da questo gruppo: resta consultabile, ma non ricevi più nulla');
    expect(t.pc1.canSign(t.g)).toBe(false);
    expect(st.knownGaps).toEqual([]);
    expect([...st.events.values()].filter((v) => v.status === 'pending')).toEqual([]);
    expect(t.c1.store.get(ultima.id)?.erasable).toBe('scritto mentre Carla era ancora nel gruppo e offline'); // ciò che serviva a capire la rimozione
    expect(t.c1.store.has(dopo.id)).toBe(false); // nulla di ciò che è stato scritto dopo
  });

  test('all\'intruso fatto entrare da un ladro non si manda nessun avviso: per il registro non è mai stato membro', () => {
    const t = rete();
    const ultimoBuono = t.a2.msg(t.g, 'ultimo vero');
    giro(t.all, t.g, 2);
    const mallory = t.w.user('mallory'); const m1 = mallory.addDevice(); ownChain(t.w, m1);
    t.a2.add(m1.addDeviceEvent);
    t.a2.addMember(t.g, 'mX', mallory);
    t.pa2.publishList(t.g); t.pa2.push(t.g);
    t.pa1.sync(t.g);
    // il relay e il telefono di Anna conoscono il telefono dell'intruso: se un avviso partisse, arriverebbe
    for (const e of t.w.identity) if (e.h.groupId === mallory.userId) { t.a1.add(e); expect(t.r1.depositIdentity(e).ok).toBe(true); }
    expect(sess(t, m1).ok(t.g)).toBe(true);
    t.anna.block(t.a2, { [t.g]: ultimoBuono.id }, t.a1);
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    expect(sess(t, m1).ok(t.g)).toBe(false);
    expect(t.r1.mailboxSize(m1.deviceId)).toBe(0);
  });
});
