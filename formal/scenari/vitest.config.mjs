// Configurazione per far girare gli scenari di formal/scenari con il Vitest già installato in simulator/,
// senza toccare il simulatore:   cd simulator && npx vitest run --config ../formal/scenari/vitest.config.mjs
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

export default {
  root: dirname(fileURLToPath(import.meta.url)),
  test: { globals: true, include: ['*.test.ts'], cache: false },
};
