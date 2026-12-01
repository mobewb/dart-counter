import type { PartyPlayer } from '../../application/party/protocol'
import type { Key } from '../i18n'

/** What a party's player list says of a player's phone: the host's, none, or a guest's, online or not. */
export const playerStatus = ({ device, online }: PartyPlayer): Key =>
  device === 'host' ? 'host' : device === null ? 'noDevice' : online ? 'online' : 'offline'
