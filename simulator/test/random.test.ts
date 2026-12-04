// Migliaia di partite a caso. FUZZ_RUNS=20000 npm run fuzz per insistere di più.
import fc from 'fast-check';
import { expect, test } from 'vitest';
import { checkStory } from '../src/sim/invariants.js';
import { runStory, type Move } from '../src/sim/story.js';
import { experiments } from '../src/core/evaluate.js';

// FUZZ_C3=knowledge prova la correzione proposta per R1 (vedi docs/SIMULATORE_RISULTATI.md)
if (process.env.FUZZ_C3 === 'knowledge') experiments.c3 = 'knowledge';

const runs = Number(process.env.FUZZ_RUNS ?? 300);
const seed = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : 20261204;
const n = fc.nat(40);
const kind = (weight: number, ...ks: number[]) => ({ weight, arbitrary: fc.constantFrom(...ks) });
// pesi: molte spese e sincronizzazioni, qualche mossa di registro, furti e blocchi rari ma presenti
const k = fc.oneof(
  kind(30, 0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 6, 7, 9, 9, 16),
  kind(8, 12),
  kind(22, 11),
  kind(10, 10),
  kind(3, 13),
  kind(14, 20, 21, 21, 22, 23, 24, 25),
  kind(3, 15),
);
const move = fc.record({ k, a: n, b: n, c: n, d: n });
const story = (maxLength: number) => fc.array(move, { minLength: 10, maxLength, size: 'max' });

async function play(moves: Move[], users: number, thieves: boolean) {
  await new Promise((r) => setImmediate(r)); // lascia respirare il test runner nelle corse lunghe
  const s = runStory(moves, { users, thieves });
  let v = checkStory(s);
  // R1 è un difetto NOTO della regola C3 così com'è scritta (test/trovati.test.ts): con la regola
  // scritta non lo si conta di nuovo a ogni partita; con FUZZ_C3=knowledge il controllo è pieno.
  if (experiments.c3 === 'spec') v = v.filter((x) => !x.startsWith('DECISIONI'));
  if (v.length) throw new Error(v.join('\n') + '\n--- partita ---\n' + s.log.join('\n'));
}

test('partite oneste: nessuna regola d\'oro si rompe', async () => {
  await fc.assert(fc.asyncProperty(story(60), fc.integer({ min: 3, max: 5 }), (m, u) => play(m, u, false)), { numRuns: runs, seed });
}, 3_600_000);

test('partite con ladri: nessuna regola d\'oro si rompe', async () => {
  await fc.assert(fc.asyncProperty(story(60), fc.integer({ min: 3, max: 5 }), (m, u) => play(m, u, true)), { numRuns: runs, seed });
}, 3_600_000);
