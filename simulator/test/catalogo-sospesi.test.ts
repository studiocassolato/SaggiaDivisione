// Catalogo §17.1: quarantena ("in sospeso"), rilasci, tipi sconosciuti.
import { describe, expect, test } from 'vitest';
import { KNOWN_MEMBER_TYPES } from '../src/core/evaluate.js';
import { bal, suspended, trio, view } from './helpers.js';

describe('blocchi e conferme', () => {
  test('PoC 8: blocco con le 24 parole, voci fuori frontiera in sospeso, rilascio con Accept', () => {
    const { w, g, bruno, b1, b2, c1 } = trio();
    const good = b2.expense(g, 'mB', 300, { mA: 100, mB: 100, mC: 100 });
    w.syncAll();
    const stolen = b2.expense(g, 'mB', 9000, { mA: 9000 });
    w.syncAll();
    bruno.block(b2, { [g]: good.id }, b1);
    w.syncAll();
    expect(suspended(c1, g, good.id)).toBe('');
    expect(suspended(c1, g, stolen.id)).toBe('a');
    expect(bal(c1, g)).toEqual({ mA: '-100', mB: '200', mC: '-100' });
    b1.accept(g, stolen.id);
    w.syncAll();
    expect(suspended(c1, g, stolen.id)).toBe('');
  });
  test('T18 chi cita non paga: evento altrui che cita in deps una voce poi bloccata', () => {
    const { w, g, bruno, b1, b2, c1 } = trio();
    const x = b2.msg(g, 'dal telefono poi rubato');
    w.syncAll();
    const e = c1.expense(g, 'mC', 300, { mA: 150, mB: 150 });
    expect(e.h.deps).toContain(x.id);
    bruno.block(b2, {}, b1);
    w.syncAll();
    expect(suspended(c1, g, x.id)).toBe('a');
    expect(view(c1, g, e.id).status).toBe('evaluated');
    expect(suspended(c1, g, e.id)).toBe('');
    expect(bal(b1, g).mC).toBe('300');
  });
  test('T19 Accept di un evento fuori frontiera: rilascia solo il motivo (a)', () => {
    const { w, g, bruno, a1, b1, b2, c1 } = trio();
    const x = b2.expense(g, 'mB', 100, { mA: 100 });
    w.syncAll();
    bruno.block(b2, {}, b1);
    c1.accept(g, x.id); // un altro utente non può togliere (a)
    w.syncAll();
    expect(suspended(a1, g, x.id)).toBe('a');
    b1.accept(g, x.id);
    w.syncAll();
    expect(suspended(a1, g, x.id)).toBe('');
  });
  test('T11 due motivi: un solo Accept non basta', () => {
    const { w, g, bruno, a1, b1, b2, c1 } = trio();
    a1.removeMember(g, 'mB'); // b2 non lo sa ancora
    const x = b2.expense(g, 'mB', 100, { mA: 100 });
    w.syncAll();
    bruno.block(b2, {}, b1);
    w.syncAll();
    expect(suspended(c1, g, x.id)).toBe('ab');
    c1.accept(g, x.id);
    w.syncAll();
    expect(suspended(a1, g, x.id)).toBe('a');
    expect(bal(a1, g)).toEqual({});
    bruno.rootAccept(b1, g, x.id);
    w.syncAll();
    expect(suspended(a1, g, x.id)).toBe('');
    expect(bal(a1, g)).toEqual({ mA: '-100', mB: '100' });
  });
  test('T42 Accept (a) firmato da un telefono poi bloccato con frontiera successiva: resta valido', () => {
    const { w, g, bruno, a1, b1, b2 } = trio();
    const b3 = bruno.addDevice({ slot: 3 });
    w.syncAll();
    const x = b2.msg(g, 'x'); w.syncAll();
    bruno.block(b2, {}, b1); w.syncAll();
    const acc = b1.accept(g, x.id); w.syncAll();
    bruno.block(b1, { [g]: acc.id }, b3); w.syncAll();
    expect(suspended(a1, g, x.id)).toBe('');
    // con frontiera PRECEDENTE all'Accept la conferma cade
    const y = b2.msg(g, 'y', { deps: [] }); a1.add(y);
    expect(suspended(a1, g, y.id)).toBe('a');
  });
  test('PoC 9 / T58 rimozione: le voci già viste da altri restano, le altre in sospeso', () => {
    const { w, g, a1, b1, c1 } = trio();
    const seen = b1.expense(g, 'mB', 300, { mA: 150, mC: 150 });
    w.sync(b1, c1);
    c1.msg(g, 'visto'); // testimone
    const unseen = b1.expense(g, 'mB', 800, { mA: 800 });
    a1.removeMember(g, 'mB'); // a1 non ha visto né seen né unseen
    w.syncAll();
    expect(suspended(a1, g, seen.id)).toBe('');
    expect(view(a1, g, seen.id).rawReasons).toEqual(['b']);
    expect(suspended(a1, g, unseen.id)).toBe('b');
    expect(bal(a1, g)).toEqual({ mA: '-150', mB: '300', mC: '-150' });
    c1.accept(g, unseen.id);
    w.syncAll();
    expect(suspended(a1, g, unseen.id)).toBe('');
  });
  test('T58 due Leave concorrenti; Leave e RemoveMember concorrenti; Leave con auth vecchio', () => {
    const { w, g, a1, b1, b2, c1, bruno } = trio();
    const e1 = b1.msg(g, 'prima');
    w.syncAll();
    c1.msg(g, 'testimone'); w.syncAll();
    const l1 = b1.leave(g), l2 = b2.leave(g);
    const rm = a1.removeMember(g, 'mB');
    w.syncAll();
    const st = c1.state(g);
    const iv = st.intervals.find((i) => i.user === bruno.userId)!;
    // Leave contemporanei alla rimozione: chiudono anche loro (non conoscono la rimozione). Pesano solo sulle voci
    // che li conoscono (K2b), quindi non ritirano nulla di già fatto (red team RTC-04, storie piccole P-01)
    expect(iv.closures.sort()).toEqual([rm.id, l1.id, l2.id].sort());
    expect(iv.end).toBe(3); // l'intervallo lo chiude solo il registro
    expect(suspended(c1, g, e1.id)).toBe(''); // già vista: rilasciata dal testimone
  });
  test('T57 Accept di un messaggio innocuo non sblocca a catena la spesa che citava', () => {
    const { w, g, a1, b1, b2, c1 } = trio();
    a1.removeMember(g, 'mB'); // Bruno non lo sa
    const spesa = b1.expense(g, 'mB', 5000, { mA: 5000 });
    w.sync(b1, b2);
    const saluto = b2.msg(g, 'ciao a tutti'); // cita la spesa in deps
    w.syncAll();
    expect(suspended(c1, g, saluto.id)).toBe('b');
    c1.accept(g, saluto.id);
    w.syncAll();
    expect(suspended(a1, g, saluto.id)).toBe('');
    expect(suspended(a1, g, spesa.id)).toBe('b');
  });
});

describe('tipi e versioni sconosciuti (E9)', () => {
  const old = { knownMemberTypes: KNOWN_MEMBER_TYPES.map((t) => t + '@1') };
  test('T23/T36 tipo di dominio sconosciuto: pausa solo se il proprietario lo ha ammesso', () => {
    const { w, g, a1, b1, c1 } = trio();
    const poll = b1.sign(g, 'members', 'Poll', { q: '?' }, [], { domain: 'chat' });
    const after = b1.msg(g, 'dopo');
    w.syncAll();
    expect(c1.state(g, old).toUpdate).toEqual([]);
    expect(view(c1, g, poll.id).baseValid).toBe(false); // non ammesso: nessuna conseguenza
    expect(suspended(c1, g, after.id)).toBe('');
    a1.setAllowed(g, ['Poll@1']); w.syncAll();
    const poll2 = b1.sign(g, 'members', 'Poll', { q: '??' }, [], { domain: 'chat' });
    const after2 = b1.msg(g, 'dopo ancora');
    w.syncAll();
    expect(c1.state(g, old).toUpdate).toEqual(['chat']);
    expect(view(c1, g, poll2.id).opaque).toBe(true);
    expect(c1.state(g, old).messages.find((m) => m.id === after2.id)!.text).toBe('dopo ancora');
  });
  test('T36 schemaVersion inesistente da un telefono bloccato: nessuna pausa', () => {
    const { w, g, bruno, a1, b1, b2, c1 } = trio();
    a1.setAllowed(g, ['MessageCreated@2']); w.syncAll();
    bruno.block(b2, {}, b1); w.syncAll();
    b2.msg(g, 'v2', { schemaVersion: 2 });
    w.syncAll();
    expect(c1.state(g, old).toUpdate).toEqual([]);
    b1.msg(g, 'v2 buono', { schemaVersion: 2 }); w.syncAll();
    expect(c1.state(g, old).toUpdate).toEqual(['chat']);
  });
  test('T23 tipo di registro sconosciuto firmato dal proprietario: gruppo da aggiornare', () => {
    const { w, g, a1, b1, c1 } = trio();
    const fakeByMember = b1.sign(g, 'registry', 'NewThing', {});
    w.syncAll();
    expect(c1.state(g).toUpdate).toEqual([]);
    expect(view(c1, g, fakeByMember.id).registry).toBe('not-a-link');
    const nt = a1.sign(g, 'registry', 'NewThing', {});
    const m = a1.msg(g, 'dopo la novità');
    w.syncAll();
    expect(c1.state(g).toUpdate).toEqual(['group']);
    expect(view(c1, g, nt.id).status).toBe('pending');
    expect(view(c1, g, m.id).status).toBe('pending');
  });
  test('T52 versione di intestazione non ammessa: scartata; ammessa ma sconosciuta: da aggiornare', () => {
    const { w, g, a1, b1, c1 } = trio();
    const e = b1.msg(g, 'v2', { v: 2 });
    w.syncAll();
    expect(view(c1, g, e.id).status).toBe('discarded');
    a1.setAllowed(g, ['v:2']); w.syncAll();
    expect(view(c1, g, e.id).status).toBe('pending');
    expect(c1.state(g).toUpdate).toEqual(['group']);
  });
});

describe('eventi e struttura', () => {
  test('T03/PoC 16 fork di dispositivo: entrambi i rami conservati, dispositivo segnalato', () => {
    const { w, g, b1, c1 } = trio();
    const base = b1.msg(g, 'base');
    const x = b1.msg(g, 'ramo 1');
    const y = b1.msg(g, 'ramo 2', { prev: base.id });
    w.syncAll();
    const st = c1.state(g);
    expect(st.forkedDevices).toEqual([b1.deviceId]);
    expect(st.messages.filter((m) => [x.id, y.id].includes(m.id)).length).toBe(2);
  });
  test('T09 più di 16 teste create apposta: il client onesto le copre con eventi Join', () => {
    const { w, g, b1, c1 } = trio();
    const base = b1.msg(g, 'base');
    for (let i = 0; i < 40; i++) b1.msg(g, 'testa ' + i, { prev: base.id, deps: [] });
    w.syncAll();
    expect(c1.state(g).heads.length).toBeGreaterThan(16);
    const m = c1.msg(g, 'io copro tutto');
    expect(m.h.deps.length).toBeLessThanOrEqual(16);
    const st = c1.state(g);
    expect(st.heads).toEqual([m.id]);
    expect(view(c1, g, m.id).status).toBe('evaluated');
  });
  test('T05 parte cancellabile assente: valido, "contenuto mancante"', () => {
    const { w, g, a1, b1, c1 } = trio();
    const m = b1.msg(g, 'testo');
    const { erasable, ...noText } = m;
    c1.add(noText);
    let mv = c1.state(g).messages.find((x) => x.id === m.id)!;
    expect(mv.contentMissing).toBe(true);
    const ed = b1.editMsg(g, [m.id], 'testo nuovo');
    c1.add(ed);
    mv = c1.state(g).messages.find((x) => x.id === m.id)!;
    expect(mv.text).toBe('testo nuovo');
    w.syncAll(); void a1; void erasable;
  });
  test('E7 arrivo in disordine: in attesa finché manca il passato, poi stesso stato di tutti', () => {
    const { w, g, a1, b1, c1 } = trio();
    const e1 = b1.expense(g, 'mB', 300, { mA: 300 });
    const e2 = b1.editExpense(g, [e1.id], 'mB', 600, { mA: 600 });
    c1.add(e2);
    expect(view(c1, g, e2.id).status).toBe('pending');
    expect(bal(c1, g)).toEqual({});
    c1.add(e1); a1.add(e1, e2);
    expect(bal(c1, g)).toEqual({ mA: '-600', mB: '600' });
    expect(c1.state(g).canonical()).toBe(a1.state(g).canonical());
    void w;
  });
  test('T15/T34 backup vecchio importato: niente torna in vigore, nessun blocco sparisce', () => {
    const { w, g, bruno, a1, b1, b2 } = trio();
    const e1 = b1.expense(g, 'mB', 300, { mA: 300 });
    w.syncAll();
    const backup = [...b1.store.values()];
    b1.editExpense(g, [e1.id], 'mB', 100, { mA: 100 });
    bruno.block(b2, {}, b1);
    w.syncAll();
    const before = a1.state(g).canonical();
    const fresh = bruno.addDevice({ slot: 3 });
    fresh.add(...backup);
    expect(bal(fresh, g)).toEqual({ mA: '-300', mB: '300' }); // storico vecchio
    w.syncAll();
    expect(bal(fresh, g)).toEqual({ mA: '-100', mB: '100' });
    a1.add(...backup);
    expect(a1.state(g).canonical()).toBe(fresh.state(g).canonical());
    void before;
  });
});
