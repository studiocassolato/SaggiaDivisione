// Corsa delle storie piccole esaustive per un "tema" (PROTOCOL.md §17). Limiti: variabile PICCOLE_EVENTI
// (mosse che scrivono qualcosa, oltre ai 2-3 eventi iniziali del gruppo). Di norma 2, perché `npm test` resti breve.
import { expect, test } from 'vitest';
import { controllaPiccola, gioca, tutteLeStorie, type PiccoleConfig } from '../src/sim/piccole.js';

export const TEMI: Record<string, PiccoleConfig> = {
  registro: { carlaDentro: false, vittima: null, tipi: ['spesa', 'ammette', 'rimuove', 'esce', 'sblocca', 'imbroglio'] },
  pagamenti: { carlaDentro: true, vittima: null, tipi: ['paga', 'conferma', 'annulla', 'rimuove', 'esce', 'imbroglio'] },
  ladro: { carlaDentro: true, vittima: 'B1', tipi: ['spesa', 'paga', 'annulla', 'furto', 'ladro', 'blocco', 'rimuove'] },
  'ladro-proprietaria': { carlaDentro: false, vittima: 'A2', tipi: ['spesa', 'paga', 'conferma', 'ammette', 'rimuove', 'esce', 'furto', 'ladro', 'blocco'] },
};

export function corsa(tema: string) {
  const eventi = Number(process.env.PICCOLE_EVENTI ?? 2);
  test(`storie piccole, tema "${tema}", fino a ${eventi} mosse: tutte le regole tengono in ogni storia e in ogni ordine di arrivo`, async () => {
    const cfg = TEMI[tema];
    const storie = await tutteLeStorie(cfg, eventi);
    let rotte = 0;
    const esempi: string[] = [];
    let i = 0;
    for (const st of storie) {
      if (++i % 100 === 0) await new Promise((r) => setImmediate(r));
      const v = controllaPiccola(gioca(st, cfg));
      if (v.length) { rotte++; if (esempi.length < 3) esempi.push(`storia: ${st.join(' / ')}\n  ${v.join('\n  ')}`); if (process.env.NO_SHRINK) break; }
    }
    console.log(`tema ${tema}: ${storie.length} stati diversi controllati (fino a ${eventi} mosse), ${rotte} con problemi`);
    expect(esempi.join('\n\n')).toBe('');
  }, 24 * 3600_000);
}
