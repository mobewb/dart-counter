/** Which player each guest's phone plays as: player token → player index. Tokens are kept by the host only. */
export type Bindings = Readonly<Record<string, number>>

export type Joined = { ok: true; bindings: Bindings; player: number | null } | { ok: false; reason: 'nameTaken' }

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

/**
 * Binds a joining guest. A token already bound keeps its player, whatever the
 * name (a reconnect). A new token takes the player of the same name, unless
 * another guest holds it; a name no player has makes a spectator (null).
 */
export function bindGuest(bindings: Bindings, names: readonly string[], name: string, token: string): Joined {
  const bound = bindings[token]
  if (bound !== undefined) return { ok: true, bindings, player: bound }
  const player = names.findIndex((candidate) => sameName(candidate, name))
  if (player < 0) return { ok: true, bindings, player: null }
  if (Object.values(bindings).includes(player)) return { ok: false, reason: 'nameTaken' }
  return { ok: true, bindings: { ...bindings, [token]: player }, player }
}
