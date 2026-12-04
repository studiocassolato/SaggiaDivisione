// Catalogo §17.1: versioni (§9.1), spese e pagamenti (§9.2), chat (§9.3).
import { describe, expect, test } from 'vitest';
import { evaluate } from '../src/core/evaluate.js';
import { bal, suspended, trio, view } from './helpers.js';

const exp = (d: any, g: string, id: string) => d.state(g).expenses.find((e: any) => e.id === id)!;
const pays = (d: any, g: string) => d.state(g).payments.filter((p: any) => p.counts).length;

describe('versioni', () => {
  test('PoC 6 / T07 doppia modifica: conflitto visibile, vale la versione comune, poi chiusura', () => {
    const { w, g, a1, b1, c1 } = trio();
    const x = a1.expense(g, 'mA', 300, { mB: 300 });
    w.syncAll();
    const e1 = b1.editExpense(g, [x.id], 'mA', 400, { mB: 400 });
    const e2 = c1.editExpense(g, [x.id], 'mA', 500, { mB: 500 });
    w.syncAll();
    expect(exp(a1, g, x.id).conflict).toBe(true);
    expect(exp(a1, g, x.id).current).toBe(x.id);
    expect(bal(a1, g).mA).toBe('300');
    // chiusura parziale: non chiude
    // due chiusure diverse e concorrenti: vale la versione comune sotto di loro (nessuno spareggio)
    const r1 = b1.editExpense(g, [e1.id, e2.id], 'mA', 400, { mB: 400 });
    const r2 = c1.editExpense(g, [e1.id, e2.id], 'mA', 500, { mB: 500 });
    w.syncAll();
    expect(exp(a1, g, x.id).conflict).toBe(true);
    expect(exp(a1, g, x.id).current).toBe(x.id);
    const fin = a1.editExpense(g, [r1.id, r2.id], 'mA', 450, { mB: 450 });
    w.syncAll();
    expect(exp(c1, g, x.id).conflict).toBe(false);
    expect(exp(c1, g, x.id).current).toBe(fin.id);
    expect(bal(c1, g)).toEqual({ mA: '450', mB: '-450' });
    // modifica tardiva su un ramo già sostituito: riapre il conflitto, visibile
    b1.editExpense(g, [e1.id], 'mA', 1, { mB: 1 }, 'EUR', { deps: [] });
    w.syncAll();
    expect(exp(c1, g, x.id).conflict).toBe(true);
    expect(exp(c1, g, x.id).current).toBe(e1.id);
  });
  test('T07 chiusura parziale e annullamento concorrente', () => {
    const { w, g, a1, b1, c1 } = trio();
    const x = a1.expense(g, 'mA', 300, { mB: 300 });
    w.syncAll();
    const e1 = a1.editExpense(g, [x.id], 'mA', 400, { mB: 400 });
    const e2 = b1.editExpense(g, [x.id], 'mA', 500, { mB: 500 });
    const del = c1.deleteExpense(g, [x.id]);
    w.syncAll();
    expect(exp(a1, g, x.id).heads.length).toBe(3);
    a1.editExpense(g, [e1.id, e2.id], 'mA', 450, { mB: 450 });
    w.syncAll();
    expect(exp(b1, g, x.id).conflict).toBe(true); // resta aperto con l'annullamento
    expect(bal(b1, g).mA).toBe('300');
    void del;
  });
  test('T07 versione madre in sospeso: la figlia è orfana, non applicata, niente sparisce', () => {
    const { w, g, bruno, a1, b1, b2, c1 } = trio();
    const x = b2.expense(g, 'mB', 300, { mA: 300 });
    w.syncAll();
    const ed = c1.editExpense(g, [x.id], 'mB', 100, { mA: 100 });
    bruno.block(b2, {}, b1);
    w.syncAll();
    const v = exp(a1, g, x.id);
    expect(v.current).toBeNull();
    expect(v.versions.find((q: any) => q.id === ed.id).excluded).toMatch(/orfana/);
    expect(suspended(a1, g, ed.id)).toBe(''); // chi cita non viene messo in sospeso
    b1.accept(g, x.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mA: '-100', mB: '100' });
  });
  test('T24 conflitto con 17 e con 40 teste, chiuso a tappe', () => {
    for (const n of [17, 40]) {
      const { w, g, a1, b1, c1 } = trio();
      const x = a1.expense(g, 'mA', 300, { mB: 300 });
      w.syncAll();
      const base = b1.msg(g, 'base');
      for (let i = 0; i < n; i++) b1.editExpense(g, [x.id], 'mA', 1000 + i, { mB: 1000 + i }, 'EUR', { prev: base.id, deps: [] });
      w.syncAll();
      expect(exp(c1, g, x.id).heads.length).toBe(n);
      let rest = exp(c1, g, x.id).heads as string[];
      while (rest.length > 1) {
        expect(exp(c1, g, x.id).current).toBe(x.id); // a ogni tappa vale la versione comune
        c1.editExpense(g, rest.slice(0, 16), 'mA', 777, { mB: 777 });
        rest = exp(c1, g, x.id).heads;
      }
      w.syncAll();
      expect(bal(a1, g)).toEqual({ mA: '777', mB: '-777' });
    }
  });
  test('T22/T41 posto inesistente: non applicabile, nessun saldo fantasma; il rimedio è riscrivere', () => {
    const { w, g, a1, b1, c1 } = trio();
    const x = b1.expense(g, 'mB', 300, { mA: 300 });
    const bad = b1.editExpense(g, [x.id], 'mB', 300, { mFantasma: 300 });
    w.syncAll();
    c1.accept(g, bad.id); w.syncAll(); // un Accept non crea posti
    expect(exp(a1, g, x.id).current).toBe(x.id);
    expect(bal(a1, g).mFantasma).toBeUndefined();
    // rimedio 1: riscrivere citando le MADRI della versione esclusa
    const fix = c1.editExpense(g, [x.id], 'mB', 300, { mC: 300 });
    w.syncAll();
    expect(exp(a1, g, x.id).current).toBe(fix.id);
    // 0.6: creare DOPO il posto non rimette in gioco la versione: chi l'ha scritta quel posto non l'aveva visto
    a1.addMember(g, 'mFantasma'); w.syncAll();
    expect(exp(c1, g, x.id).conflict).toBe(false);
    expect(exp(c1, g, x.id).current).toBe(fix.id);
    expect(bal(c1, g).mFantasma).toBeUndefined();
  });
  test('T16 valute con 0, 2, 3 decimali; importo massimo; somme oltre 2^53', () => {
    const { w, g, a1, c1 } = trio();
    const max = 10n ** 12n;
    for (let i = 0; i < 12000; i += 4000) a1.expense(g, 'mA', max, { mB: max - 1n, mC: 1n }, 'JPY');
    a1.expense(g, 'mA', 1001, { mB: 334, mC: 667 }, 'KWD');
    a1.expense(g, 'mA', 100, { mB: 100 }, 'EUR');
    const tooBig = a1.expense(g, 'mA', max + 1n, { mB: max + 1n }, 'EUR');
    const badSum = a1.expense(g, 'mA', 100, { mB: 99 }, 'EUR');
    const badCur = a1.expense(g, 'mA', 100, { mB: 100 }, 'XXX');
    w.syncAll();
    const st = c1.state(g);
    expect(st.balances.JPY.mA).toBe((3n * max).toString());
    expect(st.balances.KWD).toEqual({ mA: '1001', mB: '-334', mC: '-667' });
    expect(st.balances.EUR).toEqual({ mA: '100', mB: '-100' });
    for (const bad of [tooBig, badSum, badCur]) expect(exp(c1, g, bad.id).current).toBeNull();
    expect(BigInt(st.balances.JPY.mA) + BigInt(st.balances.JPY.mB) + BigInt(st.balances.JPY.mC)).toBe(0n);
  });
  test('T16 somme oltre 2^53 restano esatte', () => {
    const { g, a1 } = trio();
    const max = 10n ** 12n;
    const st0 = a1.state(g);
    const auth = st0.path.at(-1)!;
    const seen = st0.holdersAt(auth, ['mA', 'mB']);
    for (let i = 0; i < 9100; i++) a1.expense(g, 'mA', max, { mB: max }, 'JPY', { deps: [], auth, seen });
    const st = a1.state(g);
    expect(st.balances.JPY.mA).toBe((9100n * max).toString());
    expect(BigInt(st.balances.JPY.mA) > 2n ** 53n).toBe(true);
  }, 60000);
  test('T61 chat: eliminazione definitiva, solo autore, oggetti distinti', () => {
    const { w, g, a1, b1, c1 } = trio();
    const m = b1.msg(g, 'uno'); const m2 = b1.msg(g, 'due');
    w.syncAll();
    const hack = c1.editMsg(g, [m.id], 'modificato da un altro');
    const del = b1.deleteMsg(g, [m.id]);
    const revive = b1.editMsg(g, [del.id], 'ripensamento');
    const mix = b1.editMsg(g, [m.id, m2.id], 'due oggetti');
    w.syncAll();
    const mv = a1.state(g).messages.find((x) => x.id === m.id)!;
    expect(mv.deleted).toBe(true);
    expect(mv.text).toBeNull();
    expect(mv.versions.find((v) => v.id === hack.id)!.excluded).toMatch(/autore/);
    expect(view(a1, g, mix.id).status).toBe('evaluated');
    expect(a1.state(g).messages.find((x) => x.id === m2.id)!.text).toBe('due');
    void revive;
  });
});

describe('pagamenti', () => {
  test('T06 registrato da debitore e creditore insieme; doppia conferma; importo ripetuto davvero; annullamento', () => {
    const { w, g, a1, a2, b1, c1 } = trio();
    const pB = b1.pay(g, 'mB', 'mA', 1000);
    const pA = a1.pay(g, 'mB', 'mA', 1000);
    w.syncAll();
    expect(bal(c1, g)).toEqual({ mA: '-1000', mB: '1000' }); // solo quella di chi riceve conta
    a1.confirm(g, pB.id, pA.id); a2.confirm(g, pB.id, pA.id); // doppia conferma, collegate
    w.syncAll();
    expect(pays(c1, g)).toBe(1);
    expect(bal(c1, g)).toEqual({ mA: '-1000', mB: '1000' });
    const again = b1.pay(g, 'mB', 'mA', 1000); w.syncAll();
    a1.confirm(g, again.id); w.syncAll(); // un altro pagamento vero, identico
    expect(bal(c1, g)).toEqual({ mA: '-2000', mB: '2000' });
    b1.void(g, again.id); w.syncAll();
    expect(bal(c1, g)).toEqual({ mA: '-1000', mB: '1000' });
    c1.void(g, pA.id); w.syncAll(); // Carla non è una delle parti
    expect(bal(c1, g)).toEqual({ mA: '-1000', mB: '1000' });
  });
  test('T25 stesso pagamento da due telefoni di chi riceve: contati entrambi, doppione visibile, poi collegati', () => {
    const { w, g, a1, a2, c1 } = trio();
    const p1 = a1.pay(g, 'mB', 'mA', 500);
    const p2 = a2.pay(g, 'mB', 'mA', 500);
    w.syncAll();
    expect(bal(c1, g).mB).toBe('1000');
    expect(c1.state(g).possibleDuplicates.length).toBe(1);
    a1.confirm(g, p1.id, p2.id); w.syncAll();
    expect(bal(c1, g).mB).toBe('500');
    expect(c1.state(g).possibleDuplicates.length).toBe(0);
  });
  test('T26/T56 collegamenti e annullamenti', () => {
    const { w, g, a1, b1, c1 } = trio();
    const p1 = b1.pay(g, 'mB', 'mA', 500), p2 = b1.pay(g, 'mB', 'mA', 500), p3 = b1.pay(g, 'mB', 'mA', 500);
    w.syncAll();
    a1.confirm(g, p1.id, p2.id); a1.confirm(g, p3.id, p2.id); // tre collegate a una centrale
    w.syncAll();
    expect(bal(c1, g).mB).toBe('500');
    b1.void(g, p2.id); w.syncAll(); // annullata la centrale: le altre contano UNA volta
    expect(bal(c1, g).mB).toBe('500');
    const p4 = b1.pay(g, 'mB', 'mA', 500); w.syncAll(); // i pagamenti veri erano due: se ne registra uno nuovo
    a1.confirm(g, p4.id); w.syncAll();
    expect(bal(c1, g).mB).toBe('1000');
    b1.void(g, p1.id); b1.void(g, p3.id); w.syncAll(); // ritirato per intero
    expect(bal(c1, g).mB).toBe('500');
  });
  test('T56 annullamento di chi paga concorrente al collegamento di chi riceve: quella contata resta', () => {
    const { w, g, a1, b1, c1 } = trio();
    const counted = a1.pay(g, 'mB', 'mA', 500);
    const dup = b1.pay(g, 'mB', 'mA', 500);
    w.syncAll();
    b1.void(g, dup.id);
    a1.confirm(g, dup.id, counted.id);
    w.syncAll();
    expect(bal(c1, g).mB).toBe('500');
    a1.void(g, counted.id); w.syncAll();
    expect(bal(c1, g).mB ?? '0').toBe('0'); // ora sono annullate tutte e due: pagamento ritirato per intero
  });
  test('T56 annullata la sola registrazione confermata di una coppia collegata: l\'altra conta', () => {
    const { w, g, a1, b1, c1 } = trio();
    const p1 = b1.pay(g, 'mB', 'mA', 500), p2 = b1.pay(g, 'mB', 'mA', 500);
    w.syncAll();
    a1.confirm(g, p1.id, p2.id); w.syncAll();
    b1.void(g, p1.id); w.syncAll();
    expect(bal(c1, g).mB).toBe('500');
  });
  test('T27 posto mai assegnato: conta subito; poi Rebind: continua a contare; chi può annullare', () => {
    const { w, g, a1, b1, c1 } = trio();
    const dario = w.user('dario'); const d1 = dario.addDevice();
    a1.addMember(g, 'mD'); w.syncAll();
    const p = b1.pay(g, 'mB', 'mD', 700); w.syncAll();
    expect(bal(c1, g)).toEqual({ mB: '700', mD: '-700' });
    const p2 = b1.pay(g, 'mB', 'mD', 50); w.syncAll();
    c1.void(g, p2.id); w.syncAll(); // chiunque può annullare, finché il posto non ha titolare
    expect(bal(a1, g).mB).toBe('700');
    a1.rebind(g, 'mD', dario); w.syncAll();
    expect(bal(d1, g)).toEqual({ mB: '700', mD: '-700' }); // non deve riconfermare il passato
    c1.void(g, p.id); w.syncAll(); // dopo l'arrivo del titolare Carla non può più
    expect(bal(d1, g).mB).toBe('700');
    const p3 = b1.pay(g, 'mB', 'mD', 20); w.syncAll();
    expect(bal(d1, g).mB).toBe('700'); // ora serve la conferma di Dario
    d1.confirm(g, p3.id); w.syncAll();
    expect(bal(a1, g).mB).toBe('720');
  });
  test('T37 atto su posto senza titolare firmato con auth vecchio dopo che il posto ha un titolare', () => {
    const { w, g, a1, b1, c1 } = trio();
    const dario = w.user('dario'); dario.addDevice();
    const mk = a1.addMember(g, 'mD'); w.syncAll();
    a1.rebind(g, 'mD', dario); w.syncAll();
    const cheat = b1.pay(g, 'mB', 'mD', 9999, 'EUR', { auth: mk.id, deps: [] });
    w.syncAll();
    expect(bal(c1, g).mB).toBeUndefined();
  });
  test('T27/T47 posto rimasto vuoto dopo una rimozione: "da confermare"; poi riassegnato', () => {
    const { w, g, a1, b1, c1, carla } = trio();
    const before = b1.pay(g, 'mB', 'mC', 100); w.syncAll();
    c1.confirm(g, before.id); w.syncAll();
    a1.removeMember(g, 'mC'); w.syncAll();
    const during = b1.pay(g, 'mB', 'mC', 200); w.syncAll();
    expect(bal(a1, g).mB).toBe('100');
    const dario = w.user('dario'); const d1 = dario.addDevice();
    a1.addMember(g, 'mC', dario); w.syncAll();
    d1.confirm(g, during.id); w.syncAll();
    expect(bal(a1, g).mB).toBe('300');
    void carla;
  });
  test('T48 registrazione verso un posto inesistente: esclusa', () => {
    const { w, g, a1, b1 } = trio();
    b1.pay(g, 'mB', 'mNessuno', 100); a1.pay(g, 'mNessuno', 'mA', 100); a1.pay(g, 'mA', 'mA', 5);
    w.syncAll();
    expect(bal(a1, g)).toEqual({});
  });
  test('T49 conferma firmata da un ex titolare e rilasciata con Accept: non vale come conferma', () => {
    const { w, g, a1, b1, c1 } = trio();
    const p = b1.pay(g, 'mB', 'mC', 400); w.syncAll();
    a1.removeMember(g, 'mC'); // Carla non lo sa
    const conf = c1.confirm(g, p.id);
    w.syncAll();
    expect(suspended(a1, g, conf.id)).toBe('b');
    b1.accept(g, conf.id); w.syncAll();
    expect(suspended(a1, g, conf.id)).toBe('');
    expect(bal(a1, g).mB).toBeUndefined();
  });
});
