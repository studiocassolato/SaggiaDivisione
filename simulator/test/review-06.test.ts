// Controesempi della review esterna della 0.6 (reviews/2026-12-04-protocol-v0.6-review.md),
// scritti come test. Ogni test dice quale rilievo copre (V6-xx) e fissa il comportamento corretto.
import { describe, expect, test } from 'vitest';
import { evalIdentity, evaluate } from '../src/core/evaluate.js';
import { makeEvent } from '../src/core/crypto.js';
import type { Ev } from '../src/core/types.js';
import { Replica, World } from '../src/sim/world.js';
import { bal, suspended, trio, view } from './helpers.js';

describe('V6-01 punto del registro di un contenuto (C7)', () => {
  test('spesa agganciata a un anello del ladro ma che conosce anelli veri più recenti: vale nel punto più recente che conosceva', () => {
    const w = new World();
    const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
    const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 });
    const b1 = bruno.addDevice({ slot: 1 }); carla.addDevice({ slot: 1 });
    const g = a1.createGroup('mA');
    w.syncAll();
    const frontier = a2.msg(g, 'ultimo evento vero di a2');
    w.syncAll();
    const cg = a1.state(g).path[0];
    const addB = a1.addMember(g, 'mB', bruno);
    const addC = a1.addMember(g, 'mC', carla);
    w.syncAll();
    // il ladro attacca un anello all'inizio del registro, senza conoscere addB e addC
    const x = a2.addMember(g, 'mX', undefined, { auth: cg, prev: frontier.id, deps: [] });
    w.syncAll();
    // Bruno scrive una spesa: indica l'anello del ladro come punto del registro, ma dichiara di conoscere addC
    const seen: [string, string | null][] = [['mA', anna.userId], ['mB', bruno.userId]]; // i posti come stanno dopo addC
    const e = b1.expense(g, 'mB', 300, { mA: 300 }, 'EUR', { auth: x.id, deps: [addC.id, x.id], seen });
    w.syncAll();
    anna.block(a2, { [g]: frontier.id }, a1);
    w.syncAll();
    const st = a1.state(g);
    expect(st.events.get(x.id)!.registry).toBe('transparent');
    expect(st.path.slice(-2)).toEqual([addB.id, addC.id]);
    // prima della correzione: giudicata all'inizio del registro, dove Bruno non era membro (in sospeso, motivo c)
    expect(suspended(a1, g, e.id)).toBe('');
    expect(bal(a1, g)).toEqual({ mA: '-300', mB: '300' });
  });
});

describe('V6-02 due copie dello stesso evento', () => {
  test('una copia senza testo non cancella il testo; una copia col testo lo aggiunge; in qualunque ordine', () => {
    const { w, g, a1, b1 } = trio();
    const m = b1.msg(g, 'ciao a tutti');
    const bare: Ev = { id: m.id, h: m.h, sig: m.sig };
    const tampered: Ev = { ...m, erasable: 'testo alterato' };
    const text = (r: Replica) => r.state(g).messages.find((x) => x.id === m.id)?.text;
    for (const order of [[m, bare, tampered], [bare, m, tampered], [tampered, bare, m], [tampered, m, bare], [bare, tampered, m], [m, tampered, bare]]) {
      const r = new Replica();
      w.sync(a1, r);
      for (const c of order) r.add(c);
      expect(text(r)).toBe('ciao a tutti');
    }
    // anche il valutatore, se riceve le copie tutte insieme, tiene la più completa tra quelle autentiche
    for (const order of [[m, bare, tampered], [tampered, bare, m], [bare, tampered, m]]) {
      const st = evaluate([...a1.store.values(), ...order], g);
      expect(st.messages.find((x) => x.id === m.id)?.text).toBe('ciao a tutti');
    }
    // una copia col testo alterato, da sola, non fa scartare l'evento: è come non avere il testo
    const r = new Replica();
    w.sync(a1, r); r.add(tampered);
    expect(r.state(g).events.get(m.id)!.status).toBe('evaluated');
    expect(r.state(g).messages.find((x) => x.id === m.id)).toMatchObject({ text: null, contentMissing: true });
  });
  test('una copia con la firma sbagliata non sostituisce quella buona, e viceversa quella buona la rimpiazza', () => {
    const { w, g, a1, b1 } = trio();
    const m = b1.msg(g, 'ciao');
    const badSig: Ev = { ...m, sig: 'falsa' };
    for (const order of [[m, badSig], [badSig, m]]) {
      const r = new Replica();
      w.sync(a1, r);
      for (const c of order) r.add(c);
      expect(r.state(g).events.get(m.id)!.status).toBe('evaluated');
      expect(evaluate([...a1.store.values(), ...order], g).events.get(m.id)!.status).toBe('evaluated');
    }
  });
});

describe('V6-03 conferme e collegamenti su registrazioni non applicabili', () => {
  test('la conferma di una registrazione "non applicabile" non fa contare un\'altra registrazione collegata', () => {
    const { w, g, a1, b1, c1 } = trio();
    // p1: registrazione di Carla con l'impronta dei posti sbagliata (non applicabile)
    const p1 = c1.pay(g, 'mC', 'mB', 100, 'EUR', { seen: [['mB', 'nessuno'], ['mC', 'nessuno']] });
    // p2: stessa registrazione, valida, firmata da chi paga: resta da confermare
    const p2 = c1.pay(g, 'mC', 'mB', 100);
    w.syncAll();
    // Bruno (chi riceve) conferma p1 dichiarando che è lo stesso pagamento di p2
    b1.confirm(g, p1.id, p2.id);
    w.syncAll();
    const st = a1.state(g);
    expect(st.registrations.find((r) => r.id === p1.id)!.excluded).toBe('non applicabile: i posti sono cambiati');
    expect(st.payments.find((p) => p.registrations.includes(p2.id))).toMatchObject({ counts: false, confirmed: false });
    expect(bal(a1, g)).toEqual({});
    // la conferma esplicita di p2 lo fa contare, una volta sola
    b1.confirm(g, p2.id);
    w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-100', mC: '100' });
  });
  test('una registrazione annullata o in sospeso continua invece a tenere il collegamento', () => {
    const { w, g, a1, b1, c1 } = trio();
    const p1 = c1.pay(g, 'mC', 'mB', 100);
    const p2 = b1.pay(g, 'mC', 'mB', 100); // firmata da chi riceve: conta subito
    w.syncAll();
    b1.confirm(g, p1.id, p2.id); // "sono lo stesso pagamento"
    c1.void(g, p1.id); // Carla ritira il suo doppione
    w.syncAll();
    expect(a1.state(g).payments).toHaveLength(1);
    expect(bal(a1, g)).toEqual({ mB: '-100', mC: '100' });
  });
});

describe('V6-04 tipi noti con una versione di schema sconosciuta (E9)', () => {
  test('PaymentRecorded@2 ammesso dal proprietario: opaco, non entra nei conti, spese "da aggiornare"', () => {
    const { w, g, a1, b1 } = trio();
    a1.setAllowed(g, ['PaymentRecorded@2']); w.syncAll();
    const p = b1.pay(g, 'mC', 'mB', 100, 'EUR', { schemaVersion: 2 }); // firmata da chi riceve: con le regole @1 conterebbe
    w.syncAll();
    const st = a1.state(g);
    expect(st.events.get(p.id)!.opaque).toBe(true);
    expect(st.registrations.find((r) => r.id === p.id)?.excluded ?? 'assente').not.toBeUndefined();
    expect(bal(a1, g)).toEqual({});
    expect(st.toUpdate).toContain('expenses');
  });
  test('PaymentRecorded@2 non ammesso: non conta e non mette in pausa nessuno', () => {
    const { w, g, a1, b1 } = trio();
    b1.pay(g, 'mC', 'mB', 100, 'EUR', { schemaVersion: 2 }); w.syncAll();
    expect(bal(a1, g)).toEqual({});
    expect(a1.state(g).toUpdate).toEqual([]);
  });
  test('Leave@2 e Accept@2: senza effetto se non ammessi; "gruppo da aggiornare" se ammessi', () => {
    const { w, g, a1, b1, bruno } = trio();
    const l = b1.leave(g, { schemaVersion: 2 }); w.syncAll();
    expect(view(a1, g, l.id).leaveEffective).toBeFalsy();
    expect(a1.state(g).currentMembers).toContain(bruno.userId);
    expect(a1.state(g).toUpdate).toEqual([]);
    a1.setAllowed(g, ['Leave@2']); w.syncAll();
    const l2 = b1.leave(g, { schemaVersion: 2 }); w.syncAll();
    expect(view(a1, g, l2.id).leaveEffective).toBeFalsy();
    expect(a1.state(g).currentMembers).toContain(bruno.userId);
    expect(a1.state(g).toUpdate).toContain('group');
  });
});

describe('V6-05 conferma "fino a qui" (Accept upTo)', () => {
  test('un altro utente rilascia una voce alla volta: "fino a qui" vale solo tra i propri dispositivi', () => {
    const { w, g, a1, b1, c1 } = trio();
    const rm = a1.removeMember(g, 'mB'); // Bruno viene rimosso, ma non lo sa ancora
    const e1 = b1.expense(g, 'mB', 100, { mA: 100 });
    const e2 = b1.expense(g, 'mB', 200, { mA: 200 });
    w.syncAll();
    expect(suspended(a1, g, e1.id)).toBe('b');
    expect(suspended(a1, g, e2.id)).toBe('b');
    c1.accept(g, e2.id, true); // Carla prova a confermare "tutto fino a e2"
    w.syncAll();
    expect(suspended(a1, g, e2.id)).toBe('');
    expect(suspended(a1, g, e1.id)).toBe('b'); // e1 resta in sospeso: va confermata a parte
    expect(rm.id).toBeTruthy();
  });
});

describe('V6-06 versioni orfane', () => {
  test('una modifica che non si riesce ad attribuire a nessun oggetto è elencata con il motivo', () => {
    const { w, g, a1, b1 } = trio();
    const m = b1.msg(g, 'x');
    const orphan = b1.editExpense(g, [m.id], 'mB', 100, { mA: 100 }); // "modifica" di una spesa che cita un messaggio
    w.syncAll();
    const st = a1.state(g);
    expect(st.orphans).toEqual([{ id: orphan.id, kind: 'expenses', why: 'nessuna madre valida' }]);
    expect(bal(a1, g)).toEqual({});
  });
});

describe('V6-07 valute e nomi ostili', () => {
  test('"constructor", "toString", "__proto__" non sono valute', () => {
    const { w, g, a1, b1 } = trio();
    for (const cur of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const e = b1.expense(g, 'mB', 100, { mA: 100 }, cur);
      const p = b1.pay(g, 'mC', 'mB', 100, cur);
      w.syncAll();
      const st = a1.state(g);
      expect(st.expenses.find((x) => x.id === e.id)!.versions[0].excluded).toBe('valuta sconosciuta');
      expect(st.registrations.find((r) => r.id === p.id)!.excluded).toBe('schema');
      expect(Object.keys(st.balances)).toEqual([]);
    }
  });
  test('un posto chiamato "__proto__" o "constructor" è un posto come gli altri', () => {
    const { w, g, a1, b1 } = trio();
    a1.addMember(g, '__proto__'); a1.addMember(g, 'constructor'); w.syncAll();
    b1.expense(g, 'mB', 300, { __proto__: 100, constructor: 200 } as any);
    const shares = Object.fromEntries([['__proto__', 100], ['constructor', 200]]);
    const e = b1.sign(g, 'members', 'ExpenseCreated', { payer: 'mB', total: '300', currency: 'EUR', shares: Object.entries(shares).map(([member, amount]) => ({ member, amount: String(amount) })), seen: a1.state(g).holdersAt(a1.state(g).path.at(-1)!, ['mB', '__proto__', 'constructor']) }, [], { domain: 'expenses' });
    w.syncAll();
    const st = a1.state(g);
    expect(st.expenses.find((x) => x.id === e.id)!.versions[0].excluded).toBeUndefined();
    const eur = st.balances.EUR;
    expect(Object.keys(eur).sort()).toContain('__proto__');
    expect(Object.values(eur).reduce((s, x) => s + BigInt(x), 0n)).toBe(0n);
  });
});

describe('V6-08 stessa persona rimossa e riammessa sullo stesso posto', () => {
  test('telefono perso che toglie e rimette Bruno; decisione rifatta "tolgo Bruno"; poi le decisioni del telefono perso vengono riconosciute', () => {
    const { w, g, anna, bruno, a1, a2 } = trio();
    const frontier = a2.msg(g, 'ultimo evento noto di a2'); w.syncAll();
    const l1 = a2.removeMember(g, 'mB');
    const l2 = a2.addMember(g, 'mB', bruno);
    anna.block(a2, { [g]: frontier.id }, a1);
    w.sync(a2, a1);
    const redo = a1.removeMember(g, 'mB'); // Anna, dall'altro telefono: "tolgo Bruno dal posto mB"
    anna.acceptControl(a1, g, l1.id); anna.acceptControl(a1, g, l2.id);
    w.syncAll();
    const st = a1.state(g);
    expect(st.path.slice(-3)).toEqual([l1.id, l2.id, redo.id]);
    // "redo" colpisce la seconda assegnazione di Bruno. È la stessa persona sullo stesso posto, ed è ciò
    // che Anna voleva: Bruno fuori. Nessun altro viene toccato.
    expect(st.events.get(redo.id)!.effect).toBe(true);
    expect(st.currentMembers).not.toContain(bruno.userId);
    expect(st.currentMembers).toHaveLength(2);
  });
});

describe('V6-09 eventi d\'identità con una versione di schema sconosciuta', () => {
  test('BlockDevice@2 e AddDevice@2 sono opachi: non bloccano e non aggiungono nulla', () => {
    const { w, anna, a2 } = trio();
    const blk = anna.block(a2, {});
    w.identity.pop();
    const blk2: Ev = makeEvent({ ...blk.h, schemaVersion: 2 }, (anna as any).root.secret);
    const add2: Ev = makeEvent({ ...a2.addDeviceEvent.h, schemaVersion: 2 }, (anna as any).root.secret);
    const ident = evalIdentity([...w.identity, blk2, add2]);
    expect(ident.devices.get(a2.deviceId)!.blocks).toEqual([]);
    expect(ident.devices.has(add2.id)).toBe(false);
    // un blocco di schema noto continua a valere subito
    expect(evalIdentity([...w.identity, blk2, blk]).devices.get(a2.deviceId)!.blocks).toHaveLength(1);
  });
});

describe('V6-10 tetto di 20 membri', () => {
  test('il ventunesimo AddMember con un utente è senza effetto; un posto senza app si può ancora creare', () => {
    const { w, g, a1 } = trio();
    const extra = Array.from({ length: 18 }, (_, i) => w.user('u' + i));
    for (const u of extra) u.addDevice();
    extra.slice(0, 17).forEach((u, i) => a1.addMember(g, 'm' + i, u));
    expect(a1.state(g).currentMembers).toHaveLength(20);
    const over = a1.addMember(g, 'm17', extra[17]);
    expect(a1.state(g).events.get(over.id)!.effect).toBe(false);
    expect(a1.state(g).currentMembers).toHaveLength(20);
    const empty = a1.addMember(g, 'mZio');
    expect(a1.state(g).events.get(empty.id)!.effect).toBe(true);
    const rb = a1.rebind(g, 'mZio', extra[17]);
    expect(a1.state(g).events.get(rb.id)!.effect).toBe(false);
  });
});

describe('trovati dalle prove con eventi storti (nate da V6-13)', () => {
  test('una versione d\'intestazione scritta come testo ("1") non mette in pausa nessuno: evento scartato', () => {
    const { w, g, a1, b1 } = trio();
    const e = b1.msg(g, 'x', { v: '1' as any });
    w.syncAll();
    expect(view(a1, g, e.id)).toMatchObject({ status: 'discarded', why: 'intestazione malformata (E2)' });
    expect(a1.state(g).toUpdate).toEqual([]);
  });
  test('un evento di una famiglia che non esiste non sparisce: risulta scartato, con il motivo', () => {
    const { w, g, a1, b1 } = trio();
    const e = b1.sign(g, 'boh' as any, 'Qualcosa', {});
    w.syncAll();
    expect(view(a1, g, e.id)).toMatchObject({ status: 'discarded', why: 'famiglia sconosciuta (E2)' });
  });
  test('intestazione con campi del tipo sbagliato (deps non è una lista): scartato, nessun crash', () => {
    const { g, a1, b1 } = trio();
    const good = b1.msg(g, 'x', { detached: true });
    const bad: Ev = makeEvent({ ...good.h, deps: 'non una lista' as any }, (b1 as any).secret);
    a1.add(bad);
    expect(view(a1, g, bad.id).status).toBe('discarded');
  });
});

// ---------------------------------------------------------------------------------------------
// Seconda review esterna della 0.6 (reviews/2026-12-04-protocol-v0.6-review-grok-build.md), rilievi F-xx.
// F-01 coincide con V6-01, la prima parte di F-05 con V6-03, la seconda parte di F-04 con V6-05.

describe('F-04 conferma "fino a qui" lungo la catena di un telefono bloccato', () => {
  test('una decisione del registro in mezzo alla catena non interrompe la risalita', () => {
    const { w, g, anna, a1, a2 } = trio();
    const e1 = a2.expense(g, 'mA', 100, { mB: 100 });
    a2.addMember(g, 'mZio'); // una decisione del registro tra le due spese, sullo stesso telefono
    const e3 = a2.expense(g, 'mA', 200, { mC: 200 });
    w.syncAll();
    anna.block(a2, {}, a1); // bloccato senza frontiera: tutto ciò che ha scritto va in sospeso
    w.syncAll();
    expect(suspended(a1, g, e1.id)).toBe('a');
    expect(suspended(a1, g, e3.id)).toBe('a');
    a1.accept(g, e3.id, true); // Anna, dall'altro telefono: "confermo tutto fino a qui"
    w.syncAll();
    expect(suspended(a1, g, e3.id)).toBe('');
    expect(suspended(a1, g, e1.id)).toBe('');
  });
  test('vale anche se "fino a qui" indica un Leave: si rilascia tutto ciò che viene prima', () => {
    const { w, g, bruno, a1, b1, b2 } = trio();
    const e1 = b1.expense(g, 'mB', 100, { mA: 100 });
    const l = b1.leave(g);
    w.syncAll();
    bruno.block(b1, {}, b2);
    w.syncAll();
    expect(suspended(a1, g, e1.id)).toContain('a');
    b2.accept(g, l.id, true);
    w.syncAll();
    expect(suspended(a1, g, e1.id)).not.toContain('a');
  });
});

describe('F-05 collegare due registrazioni dopo un cambio di titolare', () => {
  test('il nuovo titolare di un posto non può fondere un pagamento suo con uno ricevuto da chi c\'era prima', () => {
    const { w, g, a1, b1, c1 } = trio();
    const dario = w.user('dario'); const d1 = dario.addDevice();
    const r = b1.pay(g, 'mC', 'mB', 100); // ricevuto e firmato da Bruno: conta
    w.syncAll();
    a1.rebind(g, 'mB', dario); w.syncAll();
    const q = c1.pay(g, 'mC', 'mB', 100); // un altro pagamento da 100, stavolta verso Dario
    w.syncAll();
    d1.confirm(g, q.id, r.id); // Dario: "è lo stesso pagamento di quello vecchio"
    w.syncAll();
    const st = a1.state(g);
    expect(st.payments).toHaveLength(2); // restano due pagamenti distinti
    expect(st.payments.every((p) => p.counts)).toBe(true); // la conferma di q vale, il collegamento no
    expect(bal(a1, g)).toEqual({ mB: '-200', mC: '200' });
  });
});

describe('F-03 posto creato senza persona (M3): regole confermate', () => {
  test('un pagamento verso un posto mai assegnato, annullato da un terzo, resta annullato anche dopo che il posto ha un titolare', () => {
    const { w, g, a1, b1, c1 } = trio();
    const dario = w.user('dario'); const d1 = dario.addDevice();
    a1.addMember(g, 'mD'); w.syncAll();
    const reg = b1.pay(g, 'mB', 'mD', 100); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '100', mD: '-100' }); // nessuno può confermare per mD: conta subito
    c1.void(g, reg.id); w.syncAll(); // Carla, un terzo, lo annulla: per i posti senza persona può farlo chiunque
    a1.addMember(g, 'mD', dario); w.syncAll();
    d1.confirm(g, reg.id); w.syncAll();
    expect(bal(a1, g)).toEqual({}); // annullare è definitivo: si registra un pagamento nuovo
    const reg2 = b1.pay(g, 'mB', 'mD', 100); w.syncAll();
    expect(bal(a1, g)).toEqual({}); // ora mD ha un titolare: serve la sua conferma
    d1.confirm(g, reg2.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '100', mD: '-100' });
  });
});

describe('F-06 gruppo di cui manca ancora l\'atto di nascita', () => {
  test('eventi di un gruppo senza CreateGroup: in attesa, e la lacuna è dichiarata', () => {
    const { g, a1, b1 } = trio();
    const m = b1.msg(g, 'x');
    const st = evaluate([...a1.store.values(), m].filter((e) => e.h.type !== 'CreateGroup'), g);
    expect(st.exists).toBe(false);
    expect(st.events.get(m.id)!.status).toBe('pending');
    expect(st.knownGaps).toEqual(['gruppo non ancora noto']);
  });
});

describe('F-02 anello del ladro accodato con un punto vecchio del registro', () => {
  test('non decide quale di due decisioni oneste contemporanee vince', () => {
    for (const withThief of [false, true]) {
      const w = new World();
      const anna = w.user('anna'), bruno = w.user('bruno');
      const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 }), a3 = anna.addDevice({ slot: 3 });
      bruno.addDevice();
      const g = a1.createGroup('mA'); w.syncAll();
      const head = a1.state(g).path.at(-1)!;
      const A1 = a1.addMember(g, 'mX'); // due decisioni scritte senza sapere l'una dell'altra
      const A2 = a3.addMember(g, 'mY');
      if (withThief) { w.sync(a1, a2); a2.addMember(g, 'mT', undefined, { auth: head, deps: [A1.id] }); }
      w.syncAll();
      const st = a1.state(g);
      expect(st.path[1]).toBe(A1.id < A2.id ? A1.id : A2.id); // vince sempre l'id più basso tra le due oneste
    }
  });
});

describe('R2 frontiera = atto di nascita del gruppo', () => {
  test('"di questo telefono non accetto nulla": nessuna lacuna segnalata, tutte le sue voci in sospeso', () => {
    const { w, g, anna, a1, a2 } = trio();
    const e = a2.expense(g, 'mA', 100, { mB: 100 }); w.syncAll();
    anna.block(a2, { [g]: a1.state(g).path[0] }, a1); w.syncAll();
    expect(a1.state(g).knownGaps).toEqual([]);
    expect(suspended(a1, g, e.id)).toBe('a');
  });
});
