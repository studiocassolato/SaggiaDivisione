import { createHash } from 'node:crypto';

// JSON canonico: chiavi ordinate, nessuno spazio. Sostituisce il CBOR ristretto
// della specifica: al simulatore serve solo che lo stesso contenuto dia lo stesso hash.
export function canon(x: unknown): string {
  if (x === null || x === undefined) return 'null';
  // un intero grande non deve avere lo stesso testo della stringa con le stesse cifre (red team RTC-26)
  if (typeof x === 'bigint') return x.toString() + 'n';
  if (typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  const o = x as Record<string, unknown>;
  return (
    '{' +
    Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + canon(o[k]))
      .join(',') +
    '}'
  );
}

export function H(...parts: string[]): string {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 32);
}
