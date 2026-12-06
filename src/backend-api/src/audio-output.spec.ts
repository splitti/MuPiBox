import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type FollowState, followAction } from './audio-output'

// Bluetooth devices that go and come back (audio-output.ts followAction): the box follows instead of PulseAudio

const SPEAKER = 'alsa_output.platform-soc_sound.stereo-fallback'
const JACK = 'alsa_output.platform-bcm2835_audio.analog-stereo'
const HEADSET = 'bluez_sink.41_42_1C_26_7F_12.a2dp_sink'
const OTHER = 'bluez_sink.00_11_22_33_44_55.a2dp_sink'

function state(s: Partial<FollowState>): FollowState {
  return { before: SPEAKER, now: SPEAKER, sinksBefore: [JACK, SPEAKER], sinks: [JACK, SPEAKER], chosenMac: null, home: async () => SPEAKER, ...s }
}

describe('a Bluetooth device that goes and comes back', () => {
  it('gone: the box plays on its own card, not on the jack PulseAudio chose', async () => {
    const act = await followAction(state({ before: HEADSET, now: JACK, sinksBefore: [JACK, SPEAKER, HEADSET], chosenMac: '41:42:1C:26:7F:12' }))
    assert.deepEqual(act, { sink: SPEAKER, why: 'gone' })
  })

  it('gone, and PulseAudio already chose the box: nothing to do', async () => {
    assert.equal(await followAction(state({ before: HEADSET, now: SPEAKER, sinksBefore: [JACK, SPEAKER, HEADSET] })), null)
  })

  it('the jack chosen in the app is the home: it stays', async () => {
    const act = await followAction(state({ before: HEADSET, now: JACK, sinksBefore: [JACK, SPEAKER, HEADSET], home: async () => JACK }))
    assert.equal(act, null)
  })

  it('the chosen device back: plays on it again', async () => {
    const act = await followAction(state({ sinks: [JACK, SPEAKER, HEADSET], chosenMac: '41:42:1C:26:7F:12' }))
    assert.deepEqual(act, { sink: HEADSET, why: 'back' })
  })

  it('a device not chosen comes: the streams PulseAudio gave it go back to the default', async () => {
    const act = await followAction(state({ sinks: [JACK, SPEAKER, OTHER], chosenMac: '41:42:1C:26:7F:12' }))
    assert.deepEqual(act, { sink: SPEAKER, why: 'restored' })
    // (the speaker chosen since: the headset that comes back is not followed either)
    assert.deepEqual(await followAction(state({ sinks: [JACK, SPEAKER, HEADSET] })), { sink: SPEAKER, why: 'restored' })
  })

  it('nothing changed, or the first look: nothing', async () => {
    assert.equal(await followAction(state({})), null)
    assert.equal(await followAction(state({ sinksBefore: null, sinks: [JACK, SPEAKER, HEADSET] })), null)
    // (playing on the chosen device: it stays)
    assert.equal(await followAction(state({ before: HEADSET, now: HEADSET, sinksBefore: [SPEAKER, HEADSET], sinks: [SPEAKER, HEADSET], chosenMac: '41:42:1C:26:7F:12' })), null)
  })
})
