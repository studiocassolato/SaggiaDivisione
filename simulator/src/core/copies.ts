// Due copie dello stesso evento (stesso id) possono differire in ciò che l'id NON copre:
// la firma e la parte cancellabile. Unirle deve dare lo stesso risultato in qualunque ordine
// arrivino, e una copia peggiore non deve mai rovinare una copia migliore.
import { eventIdOf } from './crypto.js';
import { H } from './hash.js';
import type { Ev } from './types.js';

/** Toglie la parte cancellabile se non corrisponde all'hash dichiarato: è come non averla. */
export function cleanCopy(e: Ev): Ev {
  // la parte cancellabile è un testo: ["ciao"] darebbe lo stesso hash di "ciao" (red team RTC-26)
  if (e.erasable === undefined || (typeof e.erasable === 'string' && e.h.erasableHash === H('erasable', e.erasable))) return e;
  return { id: e.id, h: e.h, sig: e.sig };
}

/**
 * Unisce una copia nuova `b` a quella già tenuta `a`.
 * `sigOk` dice se la firma di una copia è buona; `undefined` = non si può ancora sapere
 * (manca la chiave di chi firma). Restituisce `null` quando le due firme differiscono e non si
 * può ancora decidere: chi chiama deve tenerle entrambe e riprovare.
 */
export function mergeCopies(a: Ev | undefined, b: Ev, sigOk: (e: Ev) => boolean | undefined): Ev | null {
  b = cleanCopy(b);
  if (!a) return b;
  const idA = a.id === eventIdOf(a.h), idB = b.id === eventIdOf(b.h);
  if (!idB) return a;
  if (!idA) return b;
  // da qui le due intestazioni sono identiche (stesso hash)
  let base = a;
  if (a.sig !== b.sig) {
    const okA = sigOk(a);
    if (okA === undefined) return null;
    if (!okA && sigOk(b)) base = b;
  }
  const erasable = a.erasable ?? b.erasable;
  if (erasable === base.erasable) return base;
  return { id: base.id, h: base.h, sig: base.sig, erasable };
}
