// Crittografia FINTA ma deterministica. Una firma è un hash che solo chi conosce
// il segreto sa calcolare; la verifica passa da un registro interno al simulatore.
// Serve a provare le REGOLE, non la crittografia: quella vera (libsodium) si
// innesta qui senza toccare il resto. Deterministica perché una storia rotta deve
// potersi ripetere identica (anche gli eventId, che decidono lo spareggio di C3).
import { H, canon } from './hash.js';
import type { Ev, Header } from './types.js';

const secrets = new Map<string, string>();

export function keypair(seed: string): { pub: string; secret: string } {
  const pub = H('pub', seed);
  secrets.set(pub, seed);
  return { pub, secret: seed };
}
export const sign = (secret: string, msg: string): string => H('sig', secret, msg);
export function verify(pub: string, msg: string, sig: string): boolean {
  const s = secrets.get(pub);
  return s !== undefined && sig === H('sig', s, msg);
}
export const userIdOf = (rootPub: string): string => H('uid', rootPub);
export const eventIdOf = (h: Header): string => H('event', canon(h));
export const groupIdOf = (creatorUserId: string, createGroupId: string): string =>
  H('group', creatorUserId, createGroupId);

export function makeEvent(h: Header, secret: string, erasable?: string): Ev {
  const hh = erasable !== undefined ? { ...h, erasableHash: H('erasable', erasable) } : h;
  const id = eventIdOf(hh);
  const ev: Ev = { id, h: hh, sig: sign(secret, id) };
  if (erasable !== undefined) ev.erasable = erasable;
  return ev;
}
