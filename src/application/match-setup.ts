import {
  modules,
  toMatchSetup,
  type GameModeId,
  type MatchSetup,
  type OptionsOf,
  type Random,
  type Setup,
  type Sides,
} from './modes'

export const MAX_TEAMS = 4

/** The most players a match takes, on one device or in a party. */
export const MAX_PLAYERS = 8

/**
 * Groups players by team number (one number per player). Teams come in
 * number order, members in the players' order; unused numbers are skipped.
 */
export function teamsFrom(assignment: readonly number[]): Sides {
  const numbers = [...new Set(assignment)].sort((a, b) => a - b)
  return numbers.map((n) => assignment.flatMap((team, player) => (team === n ? [player] : [])))
}

/** The players' sides as picked before a match: team play on or off, each player's team number, and the starter drawn. */
export interface SidesPick {
  playerCount: number
  teamPlay: boolean
  /** One team number per player; used in team play only. */
  teams: readonly number[]
  starter: number
}

/**
 * The sides a pick makes: one per player, or one per team in team play
 * (which takes 2 players or more, and 2 teams to start). The starter falls
 * back to the first side when the sides shrank below it.
 */
export function pickSides({ playerCount, teamPlay, teams, starter }: SidesPick): {
  teamMode: boolean
  sides: Sides
  starter: number
  canStart: boolean
} {
  const teamMode = teamPlay && playerCount >= 2
  const sides = teamMode ? teamsFrom(teams.slice(0, playerCount)) : Array.from({ length: playerCount }, (_, i) => [i])
  return { teamMode, sides, starter: starter < sides.length ? starter : 0, canStart: !teamMode || sides.length >= 2 }
}

/** A new player's team: alternately team 1 and team 2. */
export const defaultTeam = (player: number): number => player % 2

/** The team after `team` when a player's badge is tapped, back to the first after the last. */
export const nextTeam = (team: number, teamCount: number): number => (team + 1) % teamCount

/** Draws who throws first among `sideCount` sides. */
export const drawStarter = (sideCount: number, random: Random = Math.random): number => Math.floor(random() * sideCount)

/** Who plays: the player names, and the teams in team play. */
type Players = Pick<MatchSetup, 'names' | 'teams'>

export function sidesOf(setup: Players): Sides {
  return setup.teams ?? setup.names.map((_, i) => [i])
}

/** A player's name, or the team members' names, e.g. "Ann & Cid". */
export function sideNames(setup: Players): string[] {
  return sidesOf(setup).map((members) => members.map((i) => setup.names[i]).join(' & '))
}

/**
 * What the player picks before a match. `teams` gives each player a team
 * number for team play; without it, everyone plays for themselves.
 * `maxRounds` cuts the match (an X01 leg) short; 0 means no limit.
 */
interface Request<K extends GameModeId> {
  mode: K
  options: OptionsOf<K>
  names: string[]
  teams?: number[]
  maxRounds?: number
  /** The side that throws first, as a side index; 0 (the first side) by default. */
  starter?: number
}

export type MatchRequest = { [K in GameModeId]: Request<K> }[GameModeId]

/** The round limit to add to a config, if one was picked. */
const limitOf = (maxRounds: number | undefined) => (maxRounds === undefined ? {} : { maxRounds })

/** The starting side to add to a config; left off for the first side, so default setups are unchanged. */
function starterOf(starter: number | undefined, sides: number): { starter?: number } {
  if (!starter) return {}
  if (!Number.isInteger(starter) || starter < 0 || starter >= sides)
    throw new Error(`The starter must be a side in [0, ${sides - 1}]`)
  return { starter }
}

function setupFor<K extends GameModeId>(request: Request<K>, random: Random): Setup<K> {
  const { mode, names } = request
  const module = modules[mode]
  if (names.length > MAX_PLAYERS) throw new Error(`A match takes ${MAX_PLAYERS} players at most`)
  const teams = request.teams && teamsFrom(request.teams)
  if (teams && (teams.length < 2 || teams.length > MAX_TEAMS))
    throw new Error(`Team play needs 2 to ${MAX_TEAMS} teams`)
  const sides = teams?.length ?? names.length
  if (sides < module.minSides) throw new Error(`${mode} needs at least ${module.minSides} sides`)
  const config = {
    ...module.deal(request.options, sides, random),
    ...limitOf(request.maxRounds),
    ...starterOf(request.starter, sides),
  }
  return { mode, config, names, ...(teams ? { teams } : {}) }
}

export function startMatch(request: MatchRequest, random: Random = Math.random): MatchSetup {
  return toMatchSetup(setupFor(request, random))
}

function redealt<K extends GameModeId>(setup: Setup<K>, random: Random): Setup<K> {
  const { redeal } = modules[setup.mode]
  if (!redeal) return setup
  return { ...setup, config: { ...redeal(setup.config, random), ...limitOf(setup.config.maxRounds) } }
}

/** Same players and rules; Crazy Cricket deals a fresh set of numbers. */
export function rematch(setup: MatchSetup, random: Random = Math.random): MatchSetup {
  return toMatchSetup(redealt(setup, random))
}
