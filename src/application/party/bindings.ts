/** Which player each guest's phone plays as: player token → player index. Tokens are kept by the host only. */
export type Bindings = Readonly<Record<string, number>>
