// Giro di attacco della sera del 4 dicembre 2026 (agent Opus): K-xx = correzioni del giorno, T-xx = trasporto.
import { describe, expect, test } from 'vitest';
import { bal, trio } from './helpers.js';

describe('K-01: escape "posto vuoto" di R-02', () => {
  test('pagamento verso posto vuoto, confermato dal primo titolare: chi subentra dopo non lo annulla', () => {
    const { w, g, a1, c1 } = trio();
    const dario = w.user('dario'); const d1 = dario.addDevice();
    const eva = w.user('eva'); const e1 = eva.addDevice();
    a1.removeMember(g, 'mB'); w.syncAll();
    const r = c1.pay(g, 'mC', 'mB', 500); w.syncAll(); // seen: mB -> null
    a1.addMember(g, 'mB', dario); w.syncAll();
    d1.confirm(g, r.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
    a1.removeMember(g, 'mB'); a1.addMember(g, 'mB', eva); w.syncAll();
    e1.void(g, r.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
  });
});

describe('K-02: Rebind dopo un pagamento non ancora confermato', () => {
  test('pagamento a Bruno prima del Rebind: dopo, qualcuno deve poterlo confermare', () => {
    const { w, g, a1, b1, c1 } = trio();
    const dario = w.user('dario'); const d1 = dario.addDevice();
    const r = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const oldAuth = a1.state(g).path.at(-1)!;
    a1.rebind(g, 'mB', dario); w.syncAll();
    d1.confirm(g, r.id); w.syncAll();
    const dopoDario = bal(a1, g);
    b1.confirm(g, r.id, undefined, { auth: oldAuth } as any); w.syncAll();
    const dopoBruno = bal(a1, g);
    // almeno una delle due strade deve far contare il pagamento ricevuto da Bruno
    expect([dopoDario, dopoBruno]).toContainEqual({ mB: '-500', mC: '500' });
  });
});

describe('K-03: AcceptControl falso (firma non valida) riaccende la pausa B7-01', () => {
  test('dopo il blocco con frontiera, un AcceptControl senza firma valida non rimette il gruppo "da aggiornare"', () => {
    const { w, g, anna, a1, a2, b1 } = trio();
    const buono = a2.msg(g, 'ultimo buono'); w.syncAll();
    const boh = a2.sign(g, 'registry', 'TipoFuturo', { x: 1 }, []); w.syncAll();
    anna.block(a2, { [g]: buono.id }); w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
    // chiunque costruisce l'intestazione (dati pubblici) e ci mette una firma qualsiasi
    const vero = anna.rootSign(a1, g, 'registry', 'AcceptControl', {}, [boh.id], { detached: true } as any);
    const falso = { id: vero.id, h: vero.h, sig: 'firma-inventata' };
    b1.add(falso as any);
    expect(b1.state(g).events.get(falso.id)?.status).toBe('discarded');
    expect(b1.state(g).toUpdate).toEqual([]);
  });
});
