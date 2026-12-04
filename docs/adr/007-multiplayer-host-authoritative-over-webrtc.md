# ADR-007: Multiplayer: host-authoritative over WebRTC; guests send intents

- Status: Accepted; transport partly superseded by [ADR-008](008-party-relay-on-cloudflare.md) (a relay of our own replaces WebRTC through PeerJS; the host-authoritative design, intents, snapshots and the transport port still hold)
- Date: 2026-12-01

## Context

Party mode lets every player follow and enter their own darts on their own phone, while the admin's phone keeps running the match. The app has no backend (static hosting on GitHub and GitLab Pages), and single-device play must stay fully offline and unchanged.

Phones need some way to reach each other. The options were:

- **A relay of our own** (a WebSocket server): reliable on any network, but a server to host, pay for, secure and keep running, for a hobby app with no backend today.
- **WebRTC peer to peer with a public broker:** phones talk directly; a free signalling server (the PeerJS cloud) only introduces them. No server of ours. Without a TURN relay, some networks can't connect (symmetric NATs, common on 4G joining a host on Wi-Fi).
- **Shared state** (every phone holds and edits the match, synced): needs conflict resolution between phones throwing and undoing at once.

## Decision

- **WebRTC peer to peer through PeerJS**, using the free PeerJS cloud broker and Google's public STUN server only. No TURN in v1. The library is lazy-loaded when a party is hosted or joined, so solo play never fetches it.
- **Host-authoritative.** The admin's device is the host for the whole party (no handover, no host migration). It owns the config and the dart log, runs the rules and saves after every dart, as in solo play ([ADR-001](001-dart-log-is-source-of-truth.md)).
- **Guests send intents, never state:** join, throw a dart, undo a dart. The host validates each one (a dart only for the guest's own side on its turn; an undo only of a dart its side threw in the turn in progress, which any member of a team may undo) and rejects the rest.
- **Full snapshots.** After every change the host sends the config, the dart log, the player bindings and who is online. Guests replay the log with the same mode modules ([ADR-006](006-mode-modules-and-one-replayed-match.md)). No diffs or sequence numbers: a reconnect is just the next snapshot. Every message carries a protocol version.
- **A transport port** in `application/party/transport.ts`, with adapters in `infrastructure/party/`: an in-memory hub and a BroadcastChannel fake for tests, and the PeerJS adapter for phones. Automated tests and CI never contact the PeerJS cloud.
- **Room code and peer ID.** A room code is 6 characters from an unambiguous alphabet (no 0/O, 1/I/L). The host registers the peer ID `dart-counter-<CODE>`. If the broker says the ID is taken, the host draws a new code. After a reload, the host reclaims the same ID, retrying for a few seconds while the broker releases the dead one.
- A guest that can't reach the host within about 10 seconds gets a failure message (join the host's Wi-Fi, or ask the admin).

## Consequences

- No server to run, and the app stays a static site. Solo play stays offline; a party needs internet on every phone, for the broker.
- Some networks can't connect without TURN, typically a phone on 4G joining a host on Wi-Fi. The guest sees the failure message; the fix is to join the same Wi-Fi. A TURN server can be added later behind the same adapter.
- We depend on the free PeerJS cloud being up, and on peer IDs being first come, first served: another app could hold `dart-counter-<CODE>`, which is handled like any taken code.
- The host is a single point of failure: if the admin's phone sleeps or leaves, guests wait for it ("Waiting for host…") and can't enter darts.
- Snapshots grow with the dart log, which stays small (a few hundred darts per match), so sending everything is cheaper than keeping diffs consistent.
- The rules run only on the host; guests replay the same log with the same code, so they can't disagree with it, and a cheating guest can only send intents the host refuses.
