import { describe, expect, it } from 'vitest'
import { isTransportError } from '../../application/party/transport'
import { createPeerJsTransport } from './peerjs-transport'
import { createStubBroker } from './stub-peerjs'

const fast = { timeout: 100, reclaimFor: 300, retryEvery: 20 }

describe('the PeerJS party transport', () => {
  it('loads PeerJS only when hosting or joining', async () => {
    const broker = createStubBroker()
    const transport = createPeerJsTransport({ ...fast, loadPeer: broker.load })
    expect(broker.loads).toBe(0)
    ;(await transport.host('ABC234')).close()
    expect(broker.loads).toBe(1)
  })

  it('registers the host as dart-counter-<CODE>, with Google STUN only', async () => {
    const broker = createStubBroker()
    const link = await createPeerJsTransport({ ...fast, loadPeer: broker.load }).host('ABC234')
    expect(broker.ids()).toEqual(['dart-counter-ABC234'])
    expect(broker.options[0]?.config?.iceServers).toEqual([{ urls: 'stun:stun.l.google.com:19302' }])
    link.close()
  })

  it('reports a taken ID as a taken room, so the host draws a new code', async () => {
    const broker = createStubBroker()
    broker.hold('dart-counter-ABC234')
    const transport = createPeerJsTransport({ ...fast, loadPeer: broker.load })
    await expect(transport.host('ABC234')).rejects.toSatisfy((e) => isTransportError(e, 'roomTaken'))
  })

  it('reclaims its ID after a reload, retrying while the broker releases the dead host', async () => {
    const broker = createStubBroker()
    broker.hold('dart-counter-ABC234')
    setTimeout(() => broker.release('dart-counter-ABC234'), 100)
    const link = await createPeerJsTransport({ ...fast, loadPeer: broker.load }).host('ABC234', { reclaim: true })
    expect(link.code).toBe('ABC234')
    expect(broker.ids()).toEqual(['dart-counter-ABC234'])
    link.close()
  })

  it('gives up reclaiming after a few seconds', async () => {
    const broker = createStubBroker()
    broker.hold('dart-counter-ABC234')
    const transport = createPeerJsTransport({ ...fast, loadPeer: broker.load })
    await expect(transport.host('ABC234', { reclaim: true })).rejects.toSatisfy((e) => isTransportError(e, 'roomTaken'))
  })

  it('fails to join when the host never answers', async () => {
    const broker = createStubBroker()
    const transport = createPeerJsTransport({ ...fast, loadPeer: broker.load })
    const link = await transport.host('ABC234')
    broker.ignore('dart-counter-ABC234')
    await expect(transport.join('ABC234')).rejects.toSatisfy((e) => isTransportError(e, 'unreachable'))
    expect(broker.ids()).toEqual(['dart-counter-ABC234'])
    link.close()
  })

  it('fails to host or join when PeerJS cannot load', async () => {
    const transport = createPeerJsTransport({ ...fast, loadPeer: () => Promise.reject(new Error('offline')) })
    await expect(transport.host('ABC234')).rejects.toSatisfy((e) => isTransportError(e, 'unreachable'))
    await expect(transport.join('ABC234')).rejects.toSatisfy((e) => isTransportError(e, 'unreachable'))
  })
})
