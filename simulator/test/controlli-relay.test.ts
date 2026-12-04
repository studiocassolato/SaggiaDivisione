// Review interna, terzo giro (4 dicembre 2026): controlli che esistevano nel codice ma che nessun test metteva alla prova.
// Il revisore ha tolto i controlli uno alla volta e ha guardato se qualche test se ne accorgeva: questi sono quelli per cui
// non se ne accorgeva nessuno. Ogni test qui sotto fallisce se il controllo corrispondente viene tolto.
import { describe, expect, test } from 'vitest';
import { eventIdOf } from '../src/core/crypto.js';
import { H } from '../src/core/hash.js';
import { Phone } from '../src/sim/client.js';
import { DAY, HOUR, LIMITS, MIN, SEC, listHash, type AccessList, type Checkpoint, type Envelope, type Manifest, type VirtualRelay } from '../src/sim/relay.js';
import type { Device, User } from '../src/sim/world.js';
import { giro, ownChain, rete } from './rete.js';

type T = ReturnType<typeof rete>;
const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));
let n = 0;
const busta = (t: T, d: Device, o: Partial<Envelope> = {}): Envelope => ({ groupId: t.g, sender: d.deviceId, expiresAt: t.net.clock.now + 30 * DAY, wraps: [t.b1.deviceId], event: d.addDeviceEvent, nonce: 'n' + ++n, ...o });
const prova = (r: VirtualRelay, firma: (m: string) => string) => { const nonce = r.challenge(); return { nonce, sig: firma(H('challenge', r.id, nonce)) }; };
/** Dario: membro di un ALTRO gruppo sullo stesso relay. Il relay lo conosce, ma nel gruppo di Anna non c'entra. */
function conDario(t: T) {
  const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
  const pd = new Phone(d1, t.net);
  const g2 = d1.createGroup('x1');
  expect(pd.publishList(g2).ok).toBe(true);
  expect(sess(d1, t.r1).ok(g2)).toBe(true);
  return { dario, d1, pd, g2 };
}

describe('relay: solo chi è nella lista di QUEL gruppo legge e scrive (S1, S2, S5, S7, S8)', () => {
  test('membro di un altro gruppo, telefono bloccato, sconosciuto: rifiutati a ogni sportello', () => {
    const t = rete();
    const { d1 } = conDario(t);
    const zed = t.w.user('zed'); const z1 = zed.addDevice(); ownChain(t.w, z1);
    expect(new Phone(z1, t.net).requestEntry(t.pa1.invite(t.g)).ok).toBe(true); // una richiesta in sala d'attesa, per avere qualcosa da (non) leggere
    t.r1.depositIdentity(t.anna.block(t.a2, {}));
    const cp = (d: Device): Checkpoint => ({ ...t.r1.checkpoints(sess(t.c1, t.r1), t.g)[0], device: d.deviceId, counter: 9999, at: t.net.clock.now, expiresAt: t.net.clock.now + 30 * DAY });
    // chi è dentro, per confronto
    const ok = sess(t.c1, t.r1);
    expect(t.r1.read(ok, t.g).ok).toBe(true);
    expect(t.r1.checkpoints(ok, t.g).length).toBeGreaterThan(0);
    expect(t.r1.requests(ok, t.g)).toHaveLength(1);
    for (const d of [d1, t.a2, z1]) {
      const s = sess(d, t.r1);
      expect(t.r1.post(s, busta(t, d)), d.name).toMatchObject({ ok: false, why: 'accesso negato' });
      expect(t.r1.read(s, t.g).ok, d.name).toBe(false);
      expect(t.r1.putCheckpoint(s, cp(d)).ok, d.name).toBe(false);
      expect(t.r1.checkpoints(s, t.g), d.name).toEqual([]);
      expect(t.r1.requests(s, t.g), d.name).toEqual([]);
      expect(t.r1.reserve(s, t.b2.deviceId, 1).ok, d.name).toBe(false);
      expect(t.r1.postMailbox(s, t.b2.deviceId, busta(t, d)).ok, d.name).toBe(false);
    }
    expect(t.r1.mailboxSize(t.b2.deviceId)).toBe(0);
  });

  test('non si scrive a nome di un altro: né una busta né un riepilogo', () => {
    const t = rete();
    const s = sess(t.c1, t.r1);
    expect(t.r1.post(s, busta(t, t.a1))).toMatchObject({ ok: false, why: 'il mittente dichiarato non è il dispositivo autenticato' });
    const suo = t.r1.checkpoints(s, t.g).find((c) => c.device === t.b1.deviceId)!;
    expect(t.r1.putCheckpoint(s, { ...suo, counter: suo.counter + 1, at: t.net.clock.now }).ok).toBe(false);
    expect(t.r1.checkpoints(s, t.g).find((c) => c.device === t.b1.deviceId)).toEqual(suo);
  });

  test('un telefono bloccato non svuota più nemmeno la propria casella', () => {
    const t = rete();
    expect(t.r1.postMailbox(sess(t.c1, t.r1), t.a2.deviceId, busta(t, t.c1, { wraps: [t.a2.deviceId] })).ok).toBe(true);
    t.r1.depositIdentity(t.anna.block(t.a2, {}));
    expect(t.r1.takeMailbox(sess(t.a2, t.r1))).toEqual([]);
    expect(t.r1.mailboxSize(t.a2.deviceId)).toBe(1);
  });
});

describe('relay: limiti sulle buste e sui riepiloghi (S2, S3, S5)', () => {
  test('scadenza tra 7 e 90 giorni, al massimo 64 destinatari, buste identiche una volta sola', () => {
    const t = rete();
    const s = sess(t.c1, t.r1);
    const now = t.net.clock.now;
    expect(t.r1.post(s, busta(t, t.c1, { expiresAt: now + 7 * DAY - 1 }))).toMatchObject({ ok: false, why: 'scadenza fuori dai limiti' });
    expect(t.r1.post(s, busta(t, t.c1, { expiresAt: now + 90 * DAY + 1 }))).toMatchObject({ ok: false, why: 'scadenza fuori dai limiti' });
    expect(t.r1.post(s, busta(t, t.c1, { expiresAt: now + 7 * DAY })).ok).toBe(true);
    expect(t.r1.post(s, busta(t, t.c1, { expiresAt: now + 90 * DAY })).ok).toBe(true);
    expect(t.r1.post(s, busta(t, t.c1, { wraps: Array(65).fill(t.b1.deviceId) }))).toMatchObject({ ok: false, why: 'troppi wrap' });
    expect(t.r1.post(s, busta(t, t.c1, { wraps: Array(64).fill(t.b1.deviceId) })).ok).toBe(true);
    const conta = () => { const r = t.r1.read(s, t.g); return r.ok ? r.items.length : -1; };
    const prima = conta();
    const doppia = busta(t, t.c1);
    expect(t.r1.post(s, doppia).ok).toBe(true);
    expect(t.r1.post(s, { ...doppia }).ok).toBe(true);
    expect(conta()).toBe(prima + 1);
  });

  test('600 buste l\'ora per telefono, 5000 al giorno per persona', () => {
    const t = rete();
    t.net.clock.advance(2 * DAY); // da qui in poi nessuna busta precedente conta
    let inviate = 0;
    const manda = (d: Device) => { const r = t.r1.post(sess(d, t.r1), busta(t, d)); if (r.ok) inviate++; return r; };
    for (let i = 0; i < 600; i++) expect(manda(t.c1).ok).toBe(true);
    expect(manda(t.c1)).toMatchObject({ ok: false, why: 'quota oraria del dispositivo' });
    expect(manda(t.b1).ok).toBe(true); // il limite è per telefono: Bruno non c'entra
    inviate--;
    for (let ora = 1; ora <= 7; ora++) { t.net.clock.advance(HOUR + SEC); for (let i = 0; i < 600; i++) expect(manda(t.c1).ok).toBe(true); }
    t.net.clock.advance(HOUR + SEC);
    for (let i = 0; i < 200; i++) expect(manda(t.c1).ok).toBe(true);
    expect(inviate).toBe(5000);
    expect(manda(t.c1)).toMatchObject({ ok: false, why: 'quota giornaliera dell\'utente' });
    t.net.clock.advance(DAY);
    expect(manda(t.c1).ok).toBe(true);
  });

  test('riepilogo: non oltre 64 KB, e il numero deve crescere', () => {
    const t = rete();
    const s = sess(t.c1, t.r1);
    const mio = t.r1.checkpoints(s, t.g).find((c) => c.device === t.c1.deviceId)!;
    const nuovo = { ...mio, at: t.net.clock.now, expiresAt: t.net.clock.now + 30 * DAY };
    expect(t.r1.putCheckpoint(s, { ...nuovo, counter: mio.counter })).toMatchObject({ ok: false, why: 'contatore non crescente' });
    const enorme = { ...mio.body, heads: { ...mio.body.heads, x: Array(2000).fill('h'.repeat(32)) } };
    expect(t.r1.putCheckpoint(s, { ...nuovo, counter: mio.counter + 1, body: enorme })).toMatchObject({ ok: false, why: 'checkpoint troppo grande' });
    expect(t.r1.putCheckpoint(s, { ...nuovo, counter: mio.counter + 1 }).ok).toBe(true);
  });

  test('il segnalibro di lettura vale solo per la stessa "edizione" del registro; una nuova edizione butta le buste scadute', () => {
    const t = rete();
    const s = sess(t.c1, t.r1);
    const r = t.r1.read(s, t.g);
    if (!r.ok) throw new Error('lettura rifiutata');
    const ultima = r.items.at(-1)!;
    expect(t.r1.read(s, t.g, { epoch: r.epoch, offset: ultima.offset, hash: ultima.hash })).toMatchObject({ reset: false, items: [] });
    expect(t.r1.read(s, t.g, { epoch: 'un-altra', offset: ultima.offset, hash: ultima.hash })).toMatchObject({ reset: true });
    t.net.clock.advance(100 * DAY); // tutto scaduto
    t.r1.newEpoch(t.g);
    expect(t.r1.post(s, busta(t, t.c1)).ok).toBe(true);
    const dopo = t.r1.read(s, t.g);
    expect(dopo.ok && dopo.items.map((x) => x.offset)).toEqual([0]); // la nuova edizione riparte da zero: le scadute non occupano più posto
  });
});

describe('relay: caselle (S7)', () => {
  test('chi risponde davvero tiene il turno, ma non oltre 10 minuti', () => {
    const t = rete();
    const carla = sess(t.c1, t.r1), anna = sess(t.a1, t.r1);
    expect(t.r1.reserve(carla, t.b2.deviceId, 7).ok).toBe(true);
    for (let i = 0; i < 19; i++) { // Carla manda una busta ogni 30 secondi: il turno resta suo
      t.net.clock.advance(30 * SEC);
      expect(t.r1.postMailbox(carla, t.b2.deviceId, busta(t, t.c1, { wraps: [t.b2.deviceId] })).ok).toBe(true);
      expect(t.r1.reserve(anna, t.b2.deviceId, 7).ok, `dopo ${(i + 1) * 30} secondi`).toBe(false);
    }
    t.net.clock.advance(30 * SEC); // dieci minuti dalla prenotazione
    expect(t.r1.postMailbox(carla, t.b2.deviceId, busta(t, t.c1, { wraps: [t.b2.deviceId] })).ok).toBe(true);
    expect(t.r1.reserve(anna, t.b2.deviceId, 7).ok).toBe(true);
  });

  test('spazio in casella: ogni mittente ha la sua quota verso ogni telefono, e si libera quando il destinatario ritira', () => {
    const t = rete();
    const vera = LIMITS.mailboxBytes;
    try {
      const s = sess(t.c1, t.r1);
      const una = busta(t, t.c1, { wraps: [t.b2.deviceId] });
      LIMITS.mailboxBytes = Math.floor(JSON.stringify(una.event).length * 2.5); // quota finta: ci stanno due buste, non tre
      expect(t.r1.postMailbox(s, t.b2.deviceId, una).ok).toBe(true);
      expect(t.r1.postMailbox(s, t.b2.deviceId, busta(t, t.c1, { wraps: [t.b2.deviceId] })).ok).toBe(true);
      expect(t.r1.postMailbox(s, t.b2.deviceId, busta(t, t.c1, { wraps: [t.b2.deviceId] }))).toMatchObject({ ok: false, why: 'quota della casella esaurita' });
      expect(t.r1.postMailbox(sess(t.a1, t.r1), t.b2.deviceId, busta(t, t.a1, { wraps: [t.b2.deviceId] })).ok).toBe(true); // la quota è per mittente
      expect(t.r1.postMailbox(s, t.b1.deviceId, busta(t, t.c1)).ok).toBe(true); // ...e per destinatario
      expect(t.r1.takeMailbox(sess(t.b2, t.r1))).toHaveLength(3);
      expect(t.r1.postMailbox(s, t.b2.deviceId, busta(t, t.c1, { wraps: [t.b2.deviceId] })).ok).toBe(true);
    } finally { LIMITS.mailboxBytes = vera; }
  });
});

describe('relay: inviti e sala d\'attesa (S8)', () => {
  test('invito ritoccato, di un ex membro, di un telefono bloccato; telefono che non è di chi si presenta', () => {
    const t = rete();
    const zed = t.w.user('zed'); const z1 = zed.addDevice(); ownChain(t.w, z1);
    const pz = new Phone(z1, t.net);
    const catena = t.w.identity.filter((e) => e.h.groupId === zed.userId);
    const chiedi = (inv: Parameters<VirtualRelay['requestEntry']>[0], dev = z1.deviceId) => t.r1.requestEntry(inv, dev, catena, prova(t.r1, (m) => z1.signRaw(m)));
    const buono = t.pb1.invite(t.g, 3);
    expect(chiedi({ ...buono, expiresAt: buono.expiresAt + DAY })).toMatchObject({ ok: false, why: 'invito non valido' }); // firma vera, contenuto ritoccato
    expect(chiedi({ ...buono, groupId: conDario(t).g2 }).ok).toBe(false); // invito girato su un altro gruppo
    expect(chiedi(buono, t.c1.deviceId)).toMatchObject({ ok: false, why: 'il dispositivo non appartiene a quella identità' });
    expect(t.r1.identityOf(zed.userId)).toEqual([]);
    const diCarla = t.pc1.invite(t.g), diA2 = t.pa2.invite(t.g);
    t.a1.removeMember(t.g, 'mC');
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    expect(pz.requestEntry(diCarla)).toMatchObject({ ok: false, why: 'invito non valido' }); // Carla non è più nel gruppo
    t.r1.depositIdentity(t.anna.block(t.a2, {}));
    expect(pz.requestEntry(diA2)).toMatchObject({ ok: false, why: 'invito non valido' }); // firmato da un telefono poi bloccato
    expect(t.pa1.pendingRequests(t.g)).toEqual([]);
    expect(pz.requestEntry(buono).ok).toBe(true);
    expect(t.pa1.pendingRequests(t.g)).toHaveLength(1);
  });

  test('chi ha già il gruppo segue un invito solo se è firmato davvero da un membro attuale con un telefono attivo, e non è scaduto', () => {
    const t = rete();
    const diBruno = t.pb1.invite(t.g), diB2 = t.pb2.invite(t.g), diAnna = t.pa2.invite(t.g);
    expect(t.pc1.followInvite({ ...diBruno, relays: ['relay-del-truffatore'] })).toBe(false); // ritoccato
    expect(t.pc1.followInvite(diB2)).toBe(true);
    t.c1.add(t.bruno.block(t.b2, {}));
    expect(t.pc1.followInvite(diB2)).toBe(false); // telefono bloccato
    t.a1.removeMember(t.g, 'mB');
    t.pa1.publishList(t.g, { confirmRemovals: true });
    giro([t.pa1, t.pc1], t.g, 2);
    expect(t.pc1.followInvite(diBruno)).toBe(false); // ex membro
    expect(t.pc1.followInvite(diAnna)).toBe(true);
    t.net.clock.advance(8 * DAY);
    expect(t.pc1.followInvite(diAnna)).toBe(false); // scaduto
    expect(t.pc1.hints.get(t.g)).not.toContain('relay-del-truffatore');
  });
});

describe('relay: elenco dei gruppi (S9)', () => {
  test('lo scrive solo un telefono valido del titolare, con numero crescente e misura limitata', () => {
    const t = rete();
    const m = (o: Partial<Manifest> = {}): Manifest => ({ user: t.carla.userId, device: t.c1.deviceId, counter: 10, groups: [{ groupId: t.g, relays: ['relay-1'] }], recipients: [t.c1.deviceId, 'recovery:' + t.carla.userId], writtenAt: 0, ...o });
    const carla = (m: string) => t.c1.signRaw(m), bruno = (m: string) => t.b1.signRaw(m);
    expect(t.boot.putManifest(m(), prova(t.boot, bruno))).toMatchObject({ ok: false, why: 'dispositivo non valido' }); // firma di un altro
    expect(t.boot.putManifest(m({ user: t.bruno.userId }), prova(t.boot, carla)).ok).toBe(false); // a nome di un altro
    expect(t.boot.putManifest(m({ device: t.b1.deviceId }), prova(t.boot, carla)).ok).toBe(false);
    expect(t.boot.putManifest(m({ counter: 1 }), prova(t.boot, carla))).toMatchObject({ ok: false, why: 'contatore non crescente' });
    expect(t.boot.putManifest(m({ groups: Array(500).fill({ groupId: t.g, relays: ['relay-1'] }) }), prova(t.boot, carla))).toMatchObject({ ok: false, why: 'manifest troppo grande' });
    expect(t.boot.putManifest(m(), prova(t.boot, carla)).ok).toBe(true);
    const p = prova(t.boot, carla);
    expect(t.boot.putManifest(m({ counter: 11 }), p).ok).toBe(true);
    expect(t.boot.putManifest(m({ counter: 12 }), p).ok).toBe(false); // la stessa risposta alla challenge non vale due volte
  });

  test('lo legge un telefono solo se è del titolare, firma la challenge ed è tra i destinatari', () => {
    const t = rete();
    const leggi = (d: Device, firma: Device = d) => t.boot.manifests(t.carla.userId, { deviceId: d.deviceId, ...prova(t.boot, (m) => firma.signRaw(m)) });
    expect(leggi(t.c1)).toHaveLength(1);
    expect(leggi(t.c1, t.b1)).toEqual([]); // firma di un altro
    expect(leggi(t.b1)).toEqual([]); // telefono di un'altra persona
    // un secondo telefono di Carla aggiunto dopo: non è tra i destinatari dell'elenco scritto prima
    const c2 = t.carla.addDevice();
    t.boot.depositIdentity(c2.addDeviceEvent);
    expect(leggi(c2)).toEqual([]);
  });
});

describe('relay: identità e liste (S0, S1)', () => {
  test('un evento firmato con una radice che non è quella dell\'utente dichiarato', () => {
    const t = rete();
    const vero = t.b2.addDeviceEvent;
    const h = { ...vero.h, groupId: t.anna.userId, signer: { ...vero.h.signer, userId: t.anna.userId } }; // "telefono di Anna", ma con la chiave pubblica di Bruno
    const id = eventIdOf(h);
    const falso = { ...vero, h, id, sig: t.bruno.rootSignRaw(id) };
    const prima = t.r1.identityOf(t.anna.userId).length;
    expect(t.r1.depositIdentity(falso)).toMatchObject({ ok: false, why: 'non verifica sotto la radice di quell\'utente' });
    expect(t.r1.identityOf(t.anna.userId)).toHaveLength(prima);
  });

  test('lista firmata "dalla radice": firma falsa, numero riusato; prima lista che cita una precedente; gruppo rifiutato che non lascia tracce', () => {
    const t = rete();
    const cur = t.r1.list(t.g)!;
    const lista = (by: User, firma: User, o: Partial<AccessList>) => {
      const l: AccessList = { groupId: t.g, relayId: 'relay-1', users: [t.anna.userId], counter: cur.counter + 5, prevHash: null, fromLink: cur.fromLink, signer: { kind: 'root', userId: by.userId, rootPub: by.rootPub }, sig: '', ...o };
      l.sig = firma.rootSignRaw(listHash(l));
      return t.r1.publishList(l);
    };
    expect(lista(t.anna, t.bruno, {})).toMatchObject({ ok: false, why: 'firma della radice non valida' });
    expect(lista(t.anna, t.anna, { counter: cur.counter })).toMatchObject({ ok: false, why: 'la radice deve usare un contatore più alto' });
    expect(t.r1.list(t.g)).toEqual(cur);
    // un gruppo nuovo di uno sconosciuto, con la prima lista sbagliata: rifiutata, e la sua identità non resta sul relay
    const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
    const g2 = d1.createGroup('x1');
    const cg = [...d1.store.values()].find((e) => e.h.type === 'CreateGroup' && e.h.signer.kind === 'device' && e.h.signer.deviceId === d1.deviceId)!;
    const catena = t.w.identity.filter((e) => e.h.groupId === dario.userId);
    const prima = (o: Partial<AccessList>) => {
      const l: AccessList = { groupId: g2, relayId: 'relay-1', users: [dario.userId], counter: 0, prevHash: null, fromLink: cg.id, card: { creator: dario.userId, createGroupId: cg.id }, signer: { kind: 'device', deviceId: d1.deviceId }, sig: '', ...o };
      l.sig = d1.signRaw(listHash(l));
      return t.r1.publishList(l, catena);
    };
    expect(prima({ prevHash: 'una-lista-che-non-esiste' })).toMatchObject({ ok: false, why: 'la prima lista ha contatore 0 e nessuna precedente' });
    expect(t.r1.identityOf(dario.userId)).toEqual([]);
    expect(prima({}).ok).toBe(true);
    expect(t.r1.identityOf(dario.userId)).toHaveLength(catena.length);
  });
});
