import { notebookPathKey } from "./notebook/notebookTabs";

const identities = new Map<string, string>();
let sequence = 0;

/** Browser fixtures keep legacy default IDs; retained owners key files by path. */
export function browserMockFileIdentity(ownerId: string, path: string, legacy: string): string {
  if (ownerId === "default") return legacy;
  const key = JSON.stringify([ownerId, notebookPathKey(path)]);
  let identity = identities.get(key);
  if (!identity) {
    identity = `owned-${++sequence}`;
    identities.set(key, identity);
  }
  return identity;
}
