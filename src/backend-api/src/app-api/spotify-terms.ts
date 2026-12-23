// Spotify's terms: Spotify does not allow its platform in offers made for children (Spotify Developer Policy). Before Spotify
// is set up on a box, the parents confirm that the box is used by grown-ups only (as in the MuPiBox NG). A box that is
// signed in to Spotify already (set up before 5.1.9) goes on playing; the app shows it the same note once, with the same
// confirmation, and blocks nothing.
//
// Kept in mupiboxconfig.json under spotify: termsAccepted (true once confirmed), termsAcceptedAt (ISO, when),
// termsNoticeSeen (the note of a box signed in before was closed).

type SpotifyConfig = Record<string, unknown> | undefined

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Is the box signed in to Spotify (both tokens stored)? */
export function spotifySignedIn(sp: SpotifyConfig): boolean {
  return str(sp?.accessToken) !== '' && str(sp?.refreshToken) !== ''
}

/** What the app shows: confirmed; needed before the set-up goes on; the note of a box signed in before still to show. */
export function spotifyTerms(sp: SpotifyConfig): { accepted: boolean; acceptedAt: string | null; required: boolean; notice: boolean } {
  const accepted = sp?.termsAccepted === true
  const signedIn = spotifySignedIn(sp)
  return {
    accepted,
    acceptedAt: accepted ? str(sp?.termsAcceptedAt) || null : null,
    // (a first set-up - also after "Reset data", which deletes the login - waits for the confirmation)
    required: !accepted && !signedIn,
    notice: !accepted && signedIn && sp?.termsNoticeSeen !== true,
  }
}

/** The answer of a set-up step that waits for the confirmation (403). */
export const SPOTIFY_TERMS_ERROR = {
  error: 'spotify_terms',
  message: 'Bitte zuerst die Spotify-Nutzungsbedingungen bestätigen.',
} as const
