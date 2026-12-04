import { describe, expect, it } from 'vitest'
import { inviteLink, parseRoute } from './route'

describe('the hash route', () => {
  it('opens the join screen for the code of an invite link', () => {
    expect(parseRoute('#/join/abc234')).toEqual({ screen: 'join', code: 'ABC234' })
  })

  it('opens the join screen with no code for a bad one, to type it', () => {
    expect(parseRoute('#/join/nope')).toEqual({ screen: 'join', code: null })
    expect(parseRoute('#/join')).toEqual({ screen: 'join', code: null })
  })

  it('opens the app as usual otherwise', () => {
    expect(parseRoute('')).toEqual({ screen: 'home' })
    expect(parseRoute('#/elsewhere')).toEqual({ screen: 'home' })
  })

  it("builds invite links under the app's own path, whatever it is deployed under", () => {
    expect(inviteLink({ origin: 'https://x.github.io', pathname: '/dart-counter/develop/' }, 'ABC234')).toBe(
      'https://x.github.io/dart-counter/develop/#/join/ABC234',
    )
  })
})
