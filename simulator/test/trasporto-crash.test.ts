// Scenari sul telefono che firma: spegnimenti a metà, database ripristinato, firme contemporanee (I9).
import { describe, expect, test } from 'vitest';
import { checkpointBody } from '../src/sim/client.js';
import { Crash, SigningApp } from '../src/sim/keystore.js';
import { DAY } from '../src/sim/relay.js';
import { Phone } from '../src/sim/client.js';
import { giro, ownChain, rete } from './rete.js';

function conApp() {
  const t = rete();
  const app = new SigningApp(t.pb1);
  app.enter(t.g);
  const firma = (testo: string, crash?: Parameters<SigningApp['sign']>[2]) => app.sign(t.g, () => t.b1.msg(t.g, testo), crash);
  const mieiNumeri = () => [...t.a1.store.values()].filter((e) => e.h.groupId === t.g && e.h.signer.kind === 'device' && e.h.signer.deviceId === t.b1.deviceId).map((e) => e.h.seq).sort((a, b) => a! - b!);
  return { ...t, app, firma, mieiNumeri };
}

describe('T14 spegnimento in ognuno dei punti tra i tre passi della firma (I9)', () => {
  test('tra il passo 1 (database) e il 2 (contatore): all\'avvio completa il passo 2 e pubblica', () => {
    const t = conApp();
    t.firma('zero');
    expect(() => t.firma('uno', 'tra 1 e 2')).toThrow(Crash);
    expect(t.app.counters.get(t.g)).toBe(0);
    expect(t.app.dbSeq(t.g)).toBe(1);
    expect(t.app.restart()[t.g]).toBe('completa il passo 2');
    expect(t.app.counters.get(t.g)).toBe(1);
    t.firma('due');
    giro(t.all, t.g, 2);
    expect(t.mieiNumeri()).toEqual([0, 1, 2]);
    expect(t.a1.state(t.g).forkedDevices).toEqual([]);
  });

  test('tra il passo 2 (contatore) e il 3 (pubblicazione): all\'avvio ripubblica; i doppioni non fanno danni', () => {
    const t = conApp();
    expect(() => t.firma('uno', 'tra 2 e 3')).toThrow(Crash);
    giro(t.all, t.g, 1);
    expect(t.mieiNumeri()).toEqual([]); // non era partito
    expect(t.app.restart()[t.g]).toBe('pubblica');
    t.app.restart(); t.pb1.posted.clear(); t.app.restart(); // riavvii ripetuti: la stessa busta parte più volte
    giro(t.all, t.g, 2);
    expect(t.mieiNumeri()).toEqual([0]);
    expect(new Set(t.all.map((p) => p.st(t.g).canonical())).size).toBe(1);
  });

  test('database vecchio ripristinato: non firma nulla; se ne esce solo come telefono NUOVO', () => {
    const t = conApp();
    t.firma('zero');
    const backup = t.app.snapshot();
    const ultimo = (t.firma('uno'), t.firma('due'));
    giro(t.all, t.g, 2);
    t.app.restore(backup); // il sistema ripristina un database di ieri; il contatore nel keystore resta a 2
    expect(t.app.restart()[t.g]).toBe('non firmare');
    expect(t.app.canSign(t.g)).toBe(false);
    expect(() => t.firma('tre')).toThrow('questo telefono non firma in questo gruppo');
    expect(t.pb1.alerts.some((a) => a.includes('riarruolalo con le 24 parole'))).toBe(true);
    // uscita: Bruno digita le 24 parole, il telefono diventa un dispositivo nuovo e il vecchio viene bloccato nella stessa sessione
    const nuovo = t.bruno.addDevice(); ownChain(t.w, nuovo);
    nuovo.add(...t.b1.store.values()); // gli eventi del database si riusano, validati di nuovo
    const pn = new Phone(nuovo, t.net);
    giro([pn, t.pa1, pn], t.g, 2);
    t.bruno.block(t.b1, { [t.g]: ultimo.id }, nuovo);
    nuovo.msg(t.g, 'dal telefono riarruolato');
    giro([pn, ...t.all.filter((p) => p !== t.pb1)], t.g, 3);
    const st = t.a1.state(t.g);
    expect(st.forkedDevices).toEqual([]);
    expect(t.pa1.recipients(t.g)).not.toContain(t.b1.deviceId);
    expect(st.messages.filter((m) => m.text !== null).map((m) => m.text).sort()).toEqual(['dal telefono riarruolato', 'due', 'uno', 'zero']);
    expect(st.knownGaps).toEqual([]);
  });

  test('contatore mancante, o database avanti di più di 1: anomalia, non firma', () => {
    const t = conApp();
    t.firma('zero');
    t.app.counters.delete(t.g);
    expect(t.app.restart()[t.g]).toBe('non firmare');
    const u = conApp();
    u.firma('zero');
    u.b1.msg(u.g, 'fuori procedura 1'); u.b1.msg(u.g, 'fuori procedura 2');
    expect(u.app.restart()[u.g]).toBe('non firmare');
  });

  test('ingresso interrotto: contatore a -1 senza gruppo nel database è normale, e si riprende', () => {
    const t = rete();
    const app = new SigningApp(t.pc1);
    expect(() => app.enter(t.g, true)).toThrow(Crash);
    expect(app.counters.get(t.g)).toBe(-1);
    expect(app.dbSeq(t.g)).toBeUndefined();
    expect(app.restart()[t.g]).toBe('riprendi ingresso');
    expect(app.canSign(t.g)).toBe(true);
    app.sign(t.g, () => t.c1.msg(t.g, 'prima firma'));
    expect(app.counters.get(t.g)).toBe(0);
  });

  test('seconda difesa: database E contatore tornati indietro insieme; il telefono se ne accorge appena si collega', () => {
    const t = conApp();
    t.firma('zero');
    const backup = t.app.snapshot(), contatori = new Map(t.app.counters);
    t.firma('uno'); t.firma('due');
    giro(t.all, t.g, 2);
    t.app.restore(backup); t.app.counters = new Map(contatori); // piattaforma che ripristina anche il keystore
    t.pb1.posted.clear();
    expect(t.app.restart()[t.g]).toBe('pubblica'); // la tabella da sola non può accorgersene
    // prima della prima firma l'app confronta da sé il database con il proprio ultimo riepilogo sul relay
    expect(() => t.firma('tre')).toThrow('questo telefono non firma in questo gruppo');
    expect(t.app.canSign(t.g)).toBe(false);
    giro(t.all.filter((p) => p !== t.pb1), t.g, 2);
    expect(t.a1.state(t.g).forkedDevices).toEqual([]); // nessun fork è uscito
    expect(t.pb1.alerts).toContain('database più vecchio delle mie firme: non firmo più finché non mi riarruoli con le 24 parole');
  });

  test('cosa NON si promette: se firma offline prima di potersi confrontare, nasce un fork; ma tutti lo vedono', () => {
    const t = conApp();
    t.firma('zero');
    const backup = t.app.snapshot(), contatori = new Map(t.app.counters);
    t.firma('uno');
    giro(t.all, t.g, 2);
    t.app.restore(backup); t.app.counters = new Map(contatori);
    t.pb1.posted.clear();
    t.app.status.set(t.g, 'pubblica'); // senza rete: nessun confronto possibile
    const doppio = t.b1.msg(t.g, 'uno bis'); // stesso numero 1, contenuto diverso
    expect(doppio.h.seq).toBe(1);
    giro(t.all, t.g, 3);
    for (const p of [t.pa1, t.pc1]) expect(p.st(t.g).forkedDevices).toEqual([t.b1.deviceId]);
    expect(checkpointBody(t.c1.store, t.g, t.c1.state(t.g)).heads[t.b1.deviceId]).toHaveLength(2); // due teste: fork dichiarato nei riepiloghi
    expect(t.pb1.noSign.has(t.g)).toBe(true); // e il telefono stesso, appena si collega, si ferma
  });
});

describe('T33 due firme chieste nello stesso istante sullo stesso telefono (I9)', () => {
  test('client onesto: un solo processo le mette in fila', () => {
    const t = conApp();
    const [x, y] = t.app.signTogether(t.g, [(o) => t.b1.msg(t.g, 'dalla chat', o), (o) => t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 }, 'EUR', o)]);
    expect([x.h.seq, y.h.seq]).toEqual([0, 1]);
    expect(y.h.prev).toBe(x.id);
    giro(t.all, t.g, 2);
    expect(t.a1.state(t.g).forkedDevices).toEqual([]);
    expect(t.app.counters.get(t.g)).toBe(1);
  });
  test('client guasto: partono dallo stesso punto, nasce un fork, e tutti lo rilevano', () => {
    const t = conApp();
    t.firma('zero');
    const [x, y] = t.app.signTogether(t.g, [(o) => t.b1.msg(t.g, 'dalla chat', o), (o) => t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 }, 'EUR', o)], false);
    expect(x.h.seq).toBe(y.h.seq);
    expect(x.h.prev).toBe(y.h.prev);
    giro(t.all, t.g, 3);
    for (const p of t.all) expect(p.st(t.g).forkedDevices, p.d.name).toEqual([t.b1.deviceId]);
    expect(new Set(t.all.map((p) => p.st(t.g).canonical())).size).toBe(1); // anche col fork, tutti vedono la stessa cosa
  });
});

describe('T63 riepilogo che attribuisce a un altro telefono una testa inventata (I9)', () => {
  test('un hash inventato da un altro non ferma il telefono; un evento autentico con la sua firma sì', () => {
    const t = conApp();
    t.firma('zero');
    giro(t.all, t.g, 2);
    // Carla pubblica un riepilogo in cui "il telefono di Bruno" avrebbe una testa che Bruno non conosce
    const s = t.r1.session(t.c1.deviceId, (m) => t.c1.signRaw(m));
    const body = checkpointBody(t.c1.store, t.g, t.c1.state(t.g));
    body.heads[t.b1.deviceId] = ['testa-inventata'];
    expect(t.r1.putCheckpoint(s, { groupId: t.g, device: t.c1.deviceId, counter: 999, at: t.net.clock.now, expiresAt: t.net.clock.now + 90 * DAY, wraps: t.pc1.recipients(t.g), body }).ok).toBe(true);
    // e mette in casella un "evento di Bruno" con una firma che non è la sua
    const falso = { ...t.b1.msg(t.g, 'x', { detached: true }), sig: 'firma-falsa' };
    t.r1.postMailbox(s, t.b1.deviceId, { groupId: t.g, sender: t.c1.deviceId, expiresAt: t.net.clock.now + 30 * DAY, wraps: [t.b1.deviceId], event: falso, nonce: 'z' });
    t.pb1.sync(t.g);
    expect(t.app.canSign(t.g)).toBe(true);
    expect(t.pb1.noSign.size).toBe(0);
    t.firma('continuo a firmare');
    expect(t.pb1.historyStatus(t.g)).toBe('con lacune note'); // l'unico effetto: Bruno vede "forse mi manca qualcosa"
    // un evento DAVVERO firmato dalla chiave di Bruno che il suo database non ha: qui sì che si ferma
    const vero = t.b1.msg(t.g, 'firmato altrove', { detached: true });
    t.r1.postMailbox(s, t.b1.deviceId, { groupId: t.g, sender: t.c1.deviceId, expiresAt: t.net.clock.now + 30 * DAY, wraps: [t.b1.deviceId], event: vero, nonce: 'z2' });
    t.pb1.sync(t.g);
    expect(t.app.canSign(t.g)).toBe(false);
  });
});
