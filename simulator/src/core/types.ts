// Tipi di base del nucleo. Vedi docs/PROTOCOL.md §4 (E1).
export type Hash = string;

export type Signer =
  | { kind: 'device'; deviceId: Hash }
  | { kind: 'root'; userId: string; rootPub: string };

export type Family = 'identity' | 'registry' | 'members';
export type Domain = 'chat' | 'expenses' | 'service';

export interface Header {
  v: number; // versione d'intestazione
  groupId: string | null; // null solo nel CreateGroup; negli eventi d'identità = userId
  signer: Signer;
  seq?: number;
  prev?: Hash | null;
  deps: Hash[];
  auth: Hash | null;
  refs: Hash[];
  family: Family;
  domain?: Domain;
  type: string;
  schemaVersion: number;
  payload: any; // parte fissa (nel protocollo vero c'è solo il suo hash)
  erasableHash?: Hash; // hash della parte cancellabile, se dichiarata
}

export interface Ev {
  id: Hash;
  h: Header;
  sig: string;
  erasable?: string; // parte cancellabile: può mancare
}
