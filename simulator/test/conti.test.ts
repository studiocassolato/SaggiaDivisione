// "Prova del nove" del controllo dei conti (review 0.6, V6-11): se il calcolo dei saldi sbagliasse,
// il controllo indipendente se ne deve accorgere. Qui si trucca apposta il risultato e si verifica l'allarme.
import { describe, expect, test } from 'vitest';
import { financeCheck, zeroSum } from '../src/sim/invariants.js';
import { trio } from './helpers.js';

function scene() {
  const t = trio();
  t.b1.expense(t.g, 'mB', 300, { mA: 100, mB: 100, mC: 100 });
  const p = t.b1.pay(t.g, 'mC', 'mB', 100); // firmata da chi riceve: conta subito
  t.w.syncAll();
  const st = t.a1.state(t.g);
  return { ...t, p, st, evs: [...t.a1.store.values()] };
}

describe('il controllo dei conti si accorge degli errori', () => {
  test('conti giusti: nessun allarme', () => {
    const { st, evs } = scene();
    expect(st.balances.EUR).toEqual({ mA: '-100', mB: '100', mC: '0' });
    expect(financeCheck(st, evs)).toEqual([]);
  });
  test('pagamento contato due volte: la somma fa ancora zero, ma il controllo suona', () => {
    const { st, evs } = scene();
    st.balances.EUR = { mA: '-100', mB: '0', mC: '100' }; // il pagamento di 100 applicato due volte
    expect(zeroSum(st)).toEqual([]);
    expect(financeCheck(st, evs).join('\n')).toMatch(/CONTI: il saldo EUR\|mB/);
  });
  test('pagamento messo sul posto sbagliato: il controllo suona', () => {
    const { st, evs } = scene();
    st.balances.EUR = { mA: '0', mB: '100', mC: '-100' }; // i 100 di Carla finiti ad Anna
    expect(zeroSum(st)).toEqual([]);
    expect(financeCheck(st, evs).join('\n')).toMatch(/CONTI: il saldo EUR\|mA/);
  });
  test('la stessa registrazione in due pagamenti: il controllo suona', () => {
    const { st, evs } = scene();
    st.payments.push({ ...st.payments[0] });
    expect(financeCheck(st, evs).join('\n')).toMatch(/registrazione in due pagamenti logici/);
  });
  test('un pagamento che conta senza una registrazione valida: il controllo suona', () => {
    const { st, evs, p } = scene();
    st.registrations.find((r) => r.id === p.id)!.voided = true;
    expect(financeCheck(st, evs).join('\n')).toMatch(/senza nessuna registrazione valida/);
  });
  test('un saldo intestato a un posto che non esiste: il controllo suona', () => {
    const { st, evs } = scene();
    st.balances.EUR.mFantasma = '0';
    expect(financeCheck(st, evs).join('\n')).toMatch(/posto che non esiste/);
  });
});
