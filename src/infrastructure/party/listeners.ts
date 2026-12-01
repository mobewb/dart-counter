import type { Unsubscribe } from '../../application/party/transport'

/** A set of listeners to one kind of event. */
export function listeners<A extends unknown[]>() {
  const set = new Set<(...args: A) => void>()
  return {
    add(listener: (...args: A) => void): Unsubscribe {
      set.add(listener)
      return () => void set.delete(listener)
    },
    emit: (...args: A) => set.forEach((listener) => listener(...args)),
  }
}
