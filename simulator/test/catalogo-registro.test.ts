// Catalogo §17.1: identità, registro di controllo, membership.
import { describe, expect, test } from 'vitest';
import { evalIdentity } from '../src/core/evaluate.js';
import { makeEvent } from '../src/core/crypto.js';
import { bal, suspended, trio, view } from './helpers.js';
import { World } from '../src/sim/world.js';

describe('identità', () => {
  test('T08 due dispositivi nello stesso slot: in eccesso, ma le loro firme valgono', () => {
    const { w, g, anna, a1, c1 } = trio();
    const a3 = anna.addDevice({ slot: 1 });
    w.syncAll();
    const id = evalIdentity(c1.store.values());
    expect(id.access(a1.deviceId)).toBe('excess');
    expect(id.access(a3.deviceId)).toBe('excess');
    const e = a3.expense(g, 'mA', 300, { mA: 100, mB: 100, mC: 100 });
    w.syncAll();
    expect(suspended(c1, g, e.id)).toBe('');
    anna.block(a3, {}, a1);
    w.syncAll();
    expect(evalIdentity(c1.store.values()).access(a1.deviceId)).toBe('active');
  });
  test('T08 quinto dispositivo: slot fuori da 1..4 non è un dispositivo', () => {
    const w = new World();
    const u = w.user('u');
    const d = u.addDevice({ slot: 5 });
    expect(evalIdentity(d.store.values()).devices.size).toBe(0);
  });
  test('T20 collisione di slot sul dispositivo creatore: il registro non cambia', () => {
    const { w, g, anna, c1 } = trio();
    const before = c1.state(g).path.slice();
    anna.addDevice({ slot: 1 });
    w.syncAll();
    expect(c1.state(g).path).toEqual(before);
    expect(c1.state(g).seats.get('mC')!.holder).toBeTruthy();
  });
  test('T55 un evento di identità di tipo sconosciuto non ritarda un blocco', () => {
    const { w, g, bruno, b1, b2, c1 } = trio();
    const e = b2.msg(g, 'ciao');
    w.syncAll();
    bruno.block(b2, {}, c1); // c1 riceve SOLO il blocco, nient'altro dell'identità nuova
    expect(suspended(c1, g, e.id)).toBe('a');
    expect(suspended(b1, g, e.id)).toBe(''); // b1 non ha ancora il blocco
  });
  test('un ladro senza le 24 parole non aggiunge dispositivi', () => {
    const { w, g, bruno, b1, c1 } = trio();
    // il ladro copia un AddDevice e lo rifirma con la chiave del telefono rubato
    const fake = makeEvent({ ...b1.addDeviceEvent.h, payload: { ...b1.addDeviceEvent.h.payload, slot: 3 } }, 'dev/segreto-del-ladro');
    c1.add(fake);
    expect(evalIdentity(c1.store.values()).devices.has(fake.id)).toBe(false);
    expect([...evalIdentity(c1.store.values()).devices.values()].filter((d) => d.userId === bruno.userId).length).toBe(2);
    void w; void g;
  });
});

describe('registro di controllo', () => {
  test('T13 due dispositivi del proprietario, uno dopo l\'altro: nessun fork', () => {
    const { w, g, a1, a2, c1 } = trio();
    a1.msg(g, 'uno'); a1.addMember(g, 'mD'); w.syncAll();
    a2.msg(g, 'due'); a2.addMember(g, 'mE'); w.syncAll();
    a1.msg(g, 'tre'); a1.removeMember(g, 'mB'); w.syncAll();
    const st = c1.state(g);
    expect(st.nullLinks).toEqual([]);
    expect(st.path.length).toBe(6);
    expect(st.seats.get('mB')!.holder).toBeNull();
  });
  test('T13/T39 due dispositivi del proprietario insieme: un ramo è nullo e segnalato', () => {
    const { w, g, a1, a2, c1, b1 } = trio();
    const x = a1.addMember(g, 'mD');
    const y = a2.removeMember(g, 'mB');
    w.syncAll();
    const st = c1.state(g);
    expect(st.nullLinks.length).toBe(1);
    expect(st.registryForks.length).toBe(1);
    const loser = st.nullLinks[0];
    expect([x.id, y.id]).toContain(loser);
    if (loser === y.id) expect(st.seats.get('mB')!.holder).toBeTruthy(); // la rimozione persa non vale
    expect(b1.state(g).canonical()).toBe(st.canonical());
    // il proprietario la rifà
    const again = loser === y.id ? a1.removeMember(g, 'mB') : a1.addMember(g, 'mD');
    w.syncAll();
    expect(view(c1, g, again.id).registry).toBe('link');
    expect(c1.state(g).seats.get('mB')!.holder).toBeNull();
    expect(c1.state(g).seats.has('mD')).toBe(true);
  });
  test('T39 fork creato da un telefono rubato, poi bloccato con frontiera: vince il ramo onesto', () => {
    const { w, g, anna, a1, a2, c1 } = trio();
    const frontier = a2.msg(g, 'ultimo messaggio vero');
    w.syncAll();
    const honest = a1.removeMember(g, 'mB');
    const thief = a2.addMember(g, 'mX', undefined, { auth: honest.h.auth! }); // a2 rubato
    w.syncAll();
    anna.block(a2, { [g]: frontier.id }, a1);
    w.syncAll();
    const st = c1.state(g);
    expect(view(c1, g, thief.id).registry).toBe('transparent');
    expect(view(c1, g, honest.id).registry).toBe('link');
    expect(st.seats.has('mX')).toBe(false);
    expect(st.nullLinks).toEqual([]);
  });
  test('T40 anelli onesti sopra un anello del ladro con fratello nascosto: restano; AcceptControl', () => {
    const { w, g, anna, a1, a2, c1 } = trio();
    const frontier = a2.msg(g, 'ok');
    w.syncAll();
    const head = a1.state(g).path.at(-1)!;
    const t1 = a2.addMember(g, 'mX');
    w.syncAll();
    const h1 = a1.addMember(g, 'mD'); // onesto, sopra l'anello del ladro
    const h2 = a1.addMember(g, 'mE');
    // fratello nascosto con eventId più basso di t1
    let hidden;
    for (let i = 0; ; i++) { hidden = a2.addMember(g, 'mY' + i, undefined, { auth: head, prev: frontier.id, detached: true }); if (hidden.id < t1.id) break; }
    c1.add(hidden); w.syncAll();
    expect(view(c1, g, h1.id).registry).toBe('null'); // prima del blocco il ladro vince
    anna.block(a2, { [g]: frontier.id }, a1);
    w.syncAll();
    expect(view(c1, g, t1.id).registry).toBe('transparent');
    expect(view(c1, g, hidden.id).registry).toBe('transparent');
    expect(view(c1, g, h1.id).registry).toBe('link');
    expect(view(c1, g, h2.id).registry).toBe('link');
    anna.acceptControl(a1, g, t1.id);
    w.syncAll();
    expect(view(c1, g, t1.id).registry).toBe('link');
    expect(c1.state(g).seats.has('mX')).toBe(true);
    expect(view(c1, g, h2.id).registry).toBe('link');
    anna.annul(a1, g, t1.id);
    w.syncAll();
    expect(c1.state(g).seats.has('mX')).toBe(false); // Annul prevale
  });
  test('T53 blocco senza frontiera del telefono che ha creato il gruppo; secondo blocco con frontiera', () => {
    const { w, g, anna, a1, a2, b1, c1 } = trio();
    const e = b1.expense(g, 'mB', 200, { mB: 100, mC: 100 });
    w.syncAll();
    const last = a1.last.get(g)!;
    anna.block(a1, {}, a2);
    w.syncAll();
    let st = c1.state(g);
    expect(st.exists).toBe(true); // il CreateGroup resta
    expect(st.path.length).toBe(1);
    expect(suspended(c1, g, e.id)).toBe('c'); // membri in sospeso, non persi
    expect(bal(c1, g)).toEqual({});
    anna.block(a1, { [g]: last.id }, a2);
    w.syncAll();
    st = c1.state(g);
    expect(st.path.length).toBe(3);
    expect(bal(c1, g)).toEqual({ mB: '100', mC: '-100' });
  });
  test('T54 secondo CreateGroup con gli stessi dati: è un altro gruppo', () => {
    const { w, g, a2, c1 } = trio();
    const g2 = a2.createGroup('mA');
    w.syncAll();
    expect(g2).not.toBe(g);
    expect(c1.state(g).path.length).toBe(3);
    expect(c1.state(g2).seats.size).toBe(1);
  });
  test('T64 forme non ammesse: scartate', () => {
    const { w, g, a1, b1, c1 } = trio();
    const g2 = a1.createGroup('mA2');
    const other = a1.addMember(g2, 'mZ');
    w.syncAll();
    const cross = b1.msg(g, 'x', { deps: [other.id] });
    const noAuth = b1.sign(g, 'members', 'MessageCreated', {}, [], { domain: 'chat', auth: null as any, detached: true });
    c1.add(cross, noAuth);
    w.syncAll();
    expect(view(c1, g, cross.id).status).toBe('discarded');
  });
  test('T10 Rebind: concorrenti, verso utente già presente, posto senza utente, riammissione', () => {
    const { w, g, a1, a2, bruno, carla, c1 } = trio();
    const dario = w.user('dario'); const d1 = dario.addDevice();
    const elena = w.user('elena'); elena.addDevice();
    a1.addMember(g, 'mD'); // posto senza utente
    w.syncAll();
    const noop = a1.rebind(g, 'mD', carla); // Carla ha già un posto
    w.syncAll();
    expect(view(c1, g, noop.id).effect).toBe(false);
    const r1 = a1.rebind(g, 'mD', dario);
    const r2 = a2.rebind(g, 'mD', elena);
    w.syncAll();
    const st = c1.state(g);
    expect(st.nullLinks.length).toBe(1);
    expect([dario.userId, elena.userId]).toContain(st.seats.get('mD')!.holder);
    // riammissione nello stesso posto
    a1.removeMember(g, 'mB'); a1.addMember(g, 'mB', bruno);
    w.syncAll();
    expect(c1.state(g).seats.get('mB')!.holder).toBe(bruno.userId);
    expect(c1.state(g).intervals.filter((i) => i.user === bruno.userId).length).toBe(2);
    void r1; void r2; void d1;
  });
  test('T21 lo stesso utente proposto per due posti: mai due posti', () => {
    const { w, g, a1, a2, c1 } = trio();
    const dario = w.user('dario'); dario.addDevice();
    a1.addMember(g, 'mD'); a1.addMember(g, 'mE');
    w.syncAll();
    a1.rebind(g, 'mD', dario); a1.rebind(g, 'mE', dario); // successivi
    w.syncAll();
    const held = () => [...c1.state(g).seats.values()].filter((s) => s.holder === dario.userId).length;
    expect(held()).toBe(1);
    a1.removeMember(g, 'mD'); w.syncAll();
    a1.rebind(g, 'mD', dario); a2.rebind(g, 'mE', dario); // concorrenti
    w.syncAll();
    expect(held()).toBe(1);
  });
  test('T38 Leave poi AddMember di un altro sullo stesso posto, con e senza RemoveMember', () => {
    const { w, g, a1, b1, c1, bruno } = trio();
    const dario = w.user('dario'); dario.addDevice();
    b1.leave(g);
    w.syncAll();
    expect(c1.state(g).currentMembers).not.toContain(bruno.userId);
    const direct = a1.addMember(g, 'mB', dario);
    w.syncAll();
    expect(view(c1, g, direct.id).effect).toBe(false); // il Leave non libera il posto
    a1.removeMember(g, 'mB');
    const after = a1.addMember(g, 'mB', dario);
    w.syncAll();
    expect(view(c1, g, after.id).effect).toBe(true);
    expect(c1.state(g).seats.get('mB')!.holder).toBe(dario.userId);
  });
  test('T59 SetAllowedTypes: l\'elenco è l\'unione di quelli con azione', () => {
    const { w, g, anna, a1, a2, c1 } = trio();
    const f = a2.msg(g, 'f'); w.syncAll();
    a1.setAllowed(g, ['Poll@1']); w.syncAll();
    const s2 = a2.setAllowed(g, ['Photo@1']); w.syncAll();
    expect(c1.state(g).allowed).toContain('Photo@1');
    anna.block(a2, { [g]: f.id }, a1); w.syncAll();
    expect(c1.state(g).allowed).not.toContain('Photo@1');
    expect(c1.state(g).allowed).toContain('Poll@1');
    anna.acceptControl(a1, g, s2.id); w.syncAll();
    expect(c1.state(g).allowed).toEqual(expect.arrayContaining(['Photo@1', 'Poll@1']));
  });
  test('T60 anello firmato dalla radice da un telefono rimasto indietro: non vince per diritto', () => {
    const { w, g, anna, a1, a2, c1 } = trio();
    const h = a1.addMember(g, 'mD'); // a2 non lo sa
    const r = anna.rootSign(a2, g, 'registry', 'AddMember', { memberId: 'mE' });
    w.syncAll();
    const st = c1.state(g);
    expect(st.nullLinks.length).toBe(1);
    expect(st.nullLinks[0]).toBe(h.id < r.id ? r.id : h.id);
  });
  test('C8 togliere un relay richiede la radice', () => {
    const { w, g, anna, a1, c1 } = trio();
    a1.setRelays(g, ['relay-1', 'relay-2']); w.syncAll();
    const bad = a1.setRelays(g, ['relay-2']); w.syncAll();
    expect(view(c1, g, bad.id).effect).toBe(false);
    anna.rootSign(a1, g, 'registry', 'SetRelays', { relays: ['relay-2'] }); w.syncAll();
    expect(c1.state(g).relays).toEqual(['relay-2']);
  });
  test('un membro qualunque non scrive il registro', () => {
    const { w, g, b1, c1 } = trio();
    const fake = b1.removeMember(g, 'mC');
    w.syncAll();
    expect(view(c1, g, fake.id).registry).toBe('not-a-link');
    expect(c1.state(g).seats.get('mC')!.holder).toBeTruthy();
  });
});
