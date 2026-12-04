# ADR-008: Party relay on Cloudflare

- Status: Accepted
- Date: 2026-12-04
- Supersedes: the transport decisions of [ADR-007](007-multiplayer-host-authoritative-over-webrtc.md) (WebRTC through PeerJS, STUN only, peer IDs)

## Context

ADR-007 linked a party's phones directly over WebRTC, introduced by the free PeerJS cloud broker, with public STUN and no TURN. In practice that failed exactly where parties happen: a guest on 4G could not reach a host on the pub's Wi-Fi (symmetric NATs need TURN), and the fix we offered, "join the host's Wi-Fi", is often not possible. Every party also depended on a free third-party broker being up, and on nobody else holding our `dart-counter-<CODE>` peer IDs.

The options were:

- **Add a TURN server to WebRTC:** keeps phones talking directly, but TURN is itself a relay we would have to host or pay for, on top of the PeerJS broker.
- **A relay of our own:** every phone holds a WebSocket to a small server that forwards messages within a room. Works on any network that reaches the internet.
- **A server that runs the match:** the server owns the dart log and the rules. It would duplicate ADR-001's model on a server, add a second place where the rules run, and break the host's offline-first saving.

## Decision

- **A relay of our own, and only a relay.** A Cloudflare Worker in this repo (`relay/`), with one Durable Object per room code. It forwards opaque messages between a room's host and its guests, tells the host when a guest connects or drops, tells guests when the host drops, and closes the room when the host ends the party. It never parses the party protocol.
- **ADR-007's party design is kept:** host-authoritative, guests send intents, full snapshots, the transport port. Only the adapter changes: a WebSocket adapter to the relay replaces the PeerJS adapter, which is removed with the `peerjs` dependency.
- **Room ownership by secret.** Opening a held code is refused (`roomTaken`) and the host draws another. The relay gives the host a room secret; the host keeps it with its saved party, and after a reload or a dropped connection it takes the same code back with it during a grace period (2 minutes) while the room waits. A room taken back keeps its secret, so a host that never heard the relay's answer still holds the right one; if the room is lost anyway (another connection took it back with the secret, or another host opened the code once the grace period ended), the host is told, forgets the party and its match goes on alone.
- **Liveness.** Phones ping the relay every few seconds and the relay answers without waking the room; a socket silent for a few seconds is closed, so a sleeping host phone is noticed quickly.
- **Limits.** Message size and guests per room are capped by the relay.
- **Per environment.** CI deploys the Worker with wrangler (`main` and `develop` each get their own Worker), and each Pages build gets its relay URL at build time (`VITE_RELAY_URL`). Tests and CI run the Worker locally and never contact a deployed relay.

## Consequences

- Parties work on any network with internet, including 4G joining Wi-Fi. Phones still need internet; solo play stays fully offline and never contacts the relay.
- We now run a server: a Cloudflare account, API token and deploys to keep working, on the Workers Free plan (SQLite-backed Durable Objects, WebSocket hibernation so idle rooms cost nothing). While a room has connections, its Durable Object wakes every few seconds to check liveness.
- The app is still a static site. Only the GitHub Pages deploys get a relay URL: the GitLab Pages build has none, so parties work only on the GitHub Pages deploys.
- Still host-authoritative: the relay holds no match state, so a host that leaves still stops the party for everyone ("Waiting for host…"), as in ADR-007.
- All party traffic goes through Cloudflare instead of directly between phones. It carries names and darts, nothing more, and the relay keeps none of it.
- When the host's connection drops and comes back, every guest is disconnected with it and joins again, so guests briefly show offline (and their phones "Waiting for host…") even on a short blip. Accepted for now.
- The room secret travels in the WebSocket URL's query string, so it may appear in Cloudflare's request logs. Accepted for a room that only lives for a party.
