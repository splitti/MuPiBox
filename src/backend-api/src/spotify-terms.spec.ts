import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spotifySignedIn, spotifyTerms } from './app-api/spotify-terms'

test('Spotify terms: a first set-up waits for the confirmation, a box signed in before only gets the note once', () => {
  // a new box: nothing set up
  assert.deepEqual(spotifyTerms(undefined), { accepted: false, acceptedAt: null, required: true, notice: false })
  // client id typed but never signed in: still a first set-up
  assert.equal(spotifyTerms({ clientId: 'abc' }).required, true)
  // signed in before 5.1.9: goes on, the note shows until closed or confirmed
  const before = { accessToken: 'a', refreshToken: 'r' }
  assert.equal(spotifySignedIn(before), true)
  assert.deepEqual(spotifyTerms(before), { accepted: false, acceptedAt: null, required: false, notice: true })
  assert.equal(spotifyTerms({ ...before, termsNoticeSeen: true }).notice, false)
  // confirmed: nothing needed, no note
  const ok = spotifyTerms({ termsAccepted: true, termsAcceptedAt: '2026-12-23T18:00:00.000Z' })
  assert.deepEqual(ok, { accepted: true, acceptedAt: '2026-12-23T18:00:00.000Z', required: false, notice: false })
  // "Reset data" deletes the login: without the confirmation the set-up waits for it again
  assert.equal(spotifyTerms({ accessToken: '', refreshToken: '', termsNoticeSeen: true }).required, true)
  // only true counts
  assert.equal(spotifyTerms({ termsAccepted: 'true' }).accepted, false)
})
