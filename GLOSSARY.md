# Glossary

The ubiquitous language of Dart Counter. Code, docs and commits use these terms; UI labels map to them below.

## Core

| Term | Definition | UI (EN / FR) |
| --- | --- | --- |
| **Match** | The whole contest between players, from start to winner. | "match" / "match" |
| **Game mode** | The rule set a match is played with: X01, Cricket, Crazy Cricket, Around the Clock, Killer or 321. | Game / Jeu |
| **Player** | A participant in a match (1 to 8). | Player / Joueur |
| **Team** | One or more players sharing one score in team play; members take turns. | Team / Équipe |
| **Side** | Who a score belongs to: a single player, or a team. The domain code calls sides "players" (`currentPlayer`, `playerCount`). | — |
| **Thrower** | The player throwing the current turn; in team play, the team member whose turn it is. | to throw / à lancer |
| **Turn** | One player's visit at the board: up to 3 darts. | — |
| **Starter** | The side that throws first, chosen or drawn at random before a match; the first side by default. In X01 it is also the first leg's starter. The domain code calls it `starter` (a side index on the config). | Who starts, Draw / Qui commence, Tirer au sort |
| **Round** | Every player has taken one turn. | Round / Tour |
| **Round limit** | The most rounds a match (an X01 leg) lasts; then the best-placed side wins. | Max rounds / Tours max |
| **Sudden death** | Extra rounds after the limit, one at a time, until one of the tied sides leads alone. | Sudden death / Mort subite |
| **Dart** | One throw: a segment and a multiplier. | Darts / Fléchettes |
| **Segment** | The number hit: 1–20, 25 for the bull, 0 for a miss. | — |
| **Multiplier** | Single (1), double (2) or triple (3). The bull has no triple. | Single, Double, Triple / Simple, Double, Triple |
| **Bull** | Segment 25. Outer bull is a single (25), bull's eye is a double (50). | Bull / Bull |
| **Miss** | A dart that scores nothing (segment 0). | Miss / Raté |
| **Target** | A segment the game mode tells a side to hit. Each mode says which: Cricket's targets, Around the Clock's next number. | Targets, Aim at / Cibles, Visez |
| **Winning dart** | A dart that would win the leg (X01) or the match if the thrower hit it now; shown on the board and pad. None are shown when the side would win anyway by missing out its turn (a lead at the round limit). | — |
| **Current match** | The match being played, saved after every dart so it can be resumed. | — |
| **Achievement** | A badge a named player earns once, derived from the match history; some are secret until earned. | Achievements / Succès |
| **Easter egg** | A hidden interaction, found once per device. | Easter eggs / Secrets cachés |
| **Match history** | The finished matches kept on the device, most recent first. | — |

## Party

| Term | Definition | UI (EN / FR) |
| --- | --- | --- |
| **Party** | A match played across several phones: each player follows the match and enters their own darts on their own phone. Needs internet; solo play does not. | Party / Partie |
| **Host** | The admin's phone in a party. It owns the config and the dart log, runs the rules, saves the match and sends every change to the guests. | Host / Hôte |
| **Guest** | A phone that joined a party, bound to one player. It sends intents (join, throw a dart, undo a dart of its side's turn in progress) that the host accepts or rejects; it never changes the match itself. | Guest / Invité |
| **Spectator** | A phone that joined after the player list was locked: it follows the match read-only and saves nothing to its history. | Spectator / Spectateur |
| **Relay** | Our server that every phone of a party connects to. It passes messages between the host and its guests and holds the room code for the host; it never reads or runs the match. Avoid: broker, peer, game server. | — |
| **Room code** | The 6-character code (no 0/O, 1/I/L) a guest uses to find the host's party, by QR code, link or typing it. | Room code / Code de la partie |
| **Room secret** | What the relay gives the host when it opens a room, and the proof that the room code is the host's: with it, the host takes the same code back after a reload or a dropped connection, while the room waits for it. Only the host has it; guests never see it. Avoid: password, room token. | — |
| **Player token** | A random id each phone keeps for parties. Joining again with it (a reload, the link opened again) gives a guest back the same player; only the host sees it. | — |
| **Offline** | A guest whose phone lost its connection to the party. Its player stays in the match; the admin can enter their darts until the phone is back. | Offline / Hors ligne |
| **Waiting for host** | What a guest's phone shows while the host is unreachable (e.g. reloading): no darts can be entered, and it carries on once the host is back. | Waiting for host… / En attente de l'hôte… |
| **Admin** | The person running the party on the host. Beyond a guest, they undo any dart, enter darts for any player, remove a player, end the match and end the party. | — |
| **Lobby** | The party before a match, and again after one for a rematch: guests join (8 players at most), the admin arranges the players and starts the match. | Lobby / Salon |
| **Intent** | What a guest's phone asks the host: join, throw a dart (on its side's turn), undo a dart (its side's, in the turn in progress). The host accepts or rejects each one. | — |
| **Snapshot** | The whole party as the host sends it to every phone after each change: the match's setup and dart log (none in the lobby), the players and whether their phone is online, and which player the receiving phone is. Guests replay the log; there are no diffs. | — |
| **Binding** | Which player a guest's phone plays as, by its player token. Made in the lobby (a guest joining, or the admin linking a guest to a player with no phone), locked when the match starts; the admin can undo one by removing the phone. The code keeps them as `Bindings` (token → player). | — |
| **Seat** | A place in the lobby's player list: a name, and whose phone enters its darts (the host's, a guest's, or none, the admin then does). | — |
| **Roster** | The players of a party's match, in order, with their bindings: what the lobby starts the match with, and gets back after it. | — |
| **Handover** | The lobby passing its open room and the guests' connected phones to the match when it starts; the match passes them back to the lobby after. | — |
| **Removed player** | A player whose phone the admin took out of the party. In the lobby they leave the player list; mid-match they stay in it (the sides are locked) and the admin enters their darts. Their phone shows the removed screen, once back if it was offline, and stays out of the party (the host keeps its player token) until the party ends. | You were removed from the party / Vous avez été retiré de la partie |
| **End the party** | The admin closing the party: every guest is disconnected and sees "Party ended", and the room code is freed. Ending the *match* instead takes the party back to the lobby. | End the party / Terminer la partie |

## X01

| Term | Definition | UI (EN / FR) |
| --- | --- | --- |
| **Start score** | The score each player starts a leg from: 301, 501 or 701. | Start score / Score de départ |
| **Remaining** | Points a player still needs to finish the leg. | — |
| **Leg** | One countdown from the start score to zero. | Legs / **Manches** |
| **Set** | Won by winning a set number of legs. | Sets / Sets |
| **Leg starter** | The player who throws first in a leg; rotates every leg. | — |
| **Double in** | A player's score only starts counting once they hit a double. | Double in / Double pour entrer |
| **Double out** | A leg must be finished on a double. | Double out / Double pour finir |
| **Bust** | An invalid score (below zero, zero without a valid finish, or 1 with double out). The turn is cancelled and the remaining score restored. | BUST / BUST |
| **Checkout** | A suggested sequence of darts to finish the leg this turn; its next dart is pointed to on the board and pad. | Checkout / Finition |
| **3-dart average** | Points scored per 3 darts; busted darts count, their points do not. | Avg / Moy. |

> "Manches" is the French UI label for **Leg**, not for Set or Round.

## Cricket

| Term | Definition | UI (EN / FR) |
| --- | --- | --- |
| **Cricket target** | One of the seven segments that count in the match (six numbers plus the bull). | Shoot for / Visez |
| **Mark** | One hit on a target: a single is 1 mark, a double 2, a triple 3. | — |
| **Closed** | A target on which a player has 3 marks. | — |
| **Dead** | A target closed by every player; it no longer scores. | Dead / Mort |
| **Points** | Earned by marks beyond the third on a target an opponent has not closed. | Points / Points |
| **Target policy** | How a cricket match picks its targets: *fixed* (20–15 and the bull) or *reroll* (Crazy Cricket). | — |
| **Reroll** | Crazy Cricket: after a round, targets nobody hit are replaced from the pool; their marks are discarded. | CRAZY ROLL / ROULETTE FOLLE |

## Around the Clock

| Term | Definition | UI (EN / FR) |
| --- | --- | --- |
| **Sequence** | The targets to hit in order: 1 to 20, then the bull. Any multiplier counts. | — |
| **Skip ahead** | A double moves a side 2 targets on, a triple 3; the bull is never skipped, it must be hit itself. Always on. | — |

The first side to hit the bull wins straight away. The French UI name is "Horloge" (mode) and "Tour de l'horloge" (hint).

## Killer

| Term | Definition | UI (EN / FR) |
| --- | --- | --- |
| **Draw** | The opening phase: each side throws one dart for its number. | Throw for your number / Lancez pour tirer votre numéro |
| **Number** | A side's own segment, 1–20, from the draw. | — |
| **Lives** | What a side starts with (1–5); losing the last one knocks it out. | Lives / Vies |
| **Killer** | A side that has hit its own double; only killers take lives. | KILLER / KILLER |
| **Knockout** | A side losing its last life. | Out, Knockouts / Éliminé, Éliminations |

## 321

| Term | Definition | UI (EN / FR) |
| --- | --- | --- |
| **Score** | Points a side has added up from 0; 321 exactly wins. The code calls the mode `three21`. | Score / Score |
| **Bounce** | A dart that goes over 321 counts the excess backwards (360 → 282). | BOUNCE / REBOND |
| **Knock-back** | Landing exactly on an opponent's score sends that opponent back to 0. | KNOCKED BACK / RENVOYÉ |

## Avoid

| Don't say | Say |
| --- | --- |
| game (for the contest) | match |
| visit, throw (for 3 darts) | turn |
| manche (in code or docs) | leg |
| number (in cricket) | target |
