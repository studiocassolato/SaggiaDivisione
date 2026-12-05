// Il modello TLA+ dice la stessa cosa del simulatore di riferimento?
// Per ogni stato campionato da TLC (formal/tracce/*.txt.gz, prodotti da formal/campiona.sh) si ricostruiscono gli
// stessi eventi nel simulatore, li si valuta con evaluate.ts in tre ordini di arrivo diversi e si confronta il
// risultato con quello del modello: registro efficace, titolari dei posti, membri attuali, eventi in attesa,
// eventi scartati (nessuno), lacuna del registro, autori di lacune, uscite efficaci, voci in sospeso,
// spese valide, pagamenti contati, annullati, saldi.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { confronta, leggiCampioni } from './tla.js';

const dir = process.env.TRACCE ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'tracce');
const files = readdirSync(dir).filter((f) => f.endsWith('.txt') || f.endsWith('.txt.gz')).sort();

describe('conformità: modello TLA+ contro evaluate.ts', () => {
  test('ci sono campioni da confrontare', () => { expect(files.length).toBeGreaterThan(0); });
  for (const f of files) {
    test(`${f}: stesso stato nel modello e nel simulatore, in tre ordini di arrivo`, () => {
      const campioni = leggiCampioni(join(dir, f));
      expect(campioni.length).toBeGreaterThan(0);
      const errori: string[] = [];
      campioni.forEach((c, i) => {
        const d = confronta(c);
        if (d.length && errori.length < 5) errori.push(`campione ${i} (${c.ev.length} eventi, ${c.blk.length} blocchi):\n  ` + d.join('\n  ') + '\n  eventi: ' + JSON.stringify(c.ev.map((e, k) => [k + 1, e.t, e.by, e.s1, e.s2, e.u, e.ref, e.auth, e.past])) + '\n  blocchi: ' + JSON.stringify(c.blk));
      });
      expect(errori.join('\n')).toBe('');
    }, 600_000);
  }
});
