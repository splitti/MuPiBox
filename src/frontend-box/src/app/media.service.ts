import { HttpClient } from '@angular/common/http'
import { Injectable, signal } from '@angular/core'
import {
  asapScheduler,
  combineLatest,
  concat,
  defer,
  EMPTY,
  firstValueFrom,
  forkJoin,
  from,
  iif,
  interval,
  merge,
  Observable,
  of,
  ReplaySubject,
  Subject,
  type Subscription,
  throwError,
  timer,
} from 'rxjs'
import {
  catchError,
  concatMap,
  debounceTime,
  distinctUntilChanged,
  exhaustMap,
  finalize,
  map,
  mergeAll,
  mergeMap,
  retry,
  scan,
  share,
  shareReplay,
  startWith,
  subscribeOn,
  switchMap,
  takeUntil,
  take,
  tap,
  timeout,
  toArray,
} from 'rxjs/operators'
import { environment } from '../environments/environment'
import type { AlbumStop } from './albumstop'
import type { Artist } from './artist'
import type { CurrentMPlayer } from './current.mplayer'
import type { CurrentSpotify } from './current.spotify'
import { isResumeEntry, type CategoryType, type Media, type MediaInfoCache } from './media'
import { Mupihat } from './mupihat'
import type { Network } from './network'
import { NetworkService } from './network.service'
import { RssFeedService } from './rssfeed.service'
import { newOnlyOnChosen } from './episode-pick'
import { SpotifyService } from './spotify.service'
import { type ExtraDataMedia, localizeCoverUrl } from './utils'

// A Spotify album the library already describes (title and cover - the sync and the app store them): its tile is
// built from the entry. Asking Spotify for every album whenever the list is built (hundreds for one artist
// subscription, and again when the kept answers got old) ran Spotify apps under its 2026 rules into blocks of many
// hours. The album's tracks are still asked for when it is opened or played. Entries without title or cover go on
// asking Spotify (getMediaByID).
function storedSpotifyAlbum(item: Media): Media | undefined {
  // (a placeholder that got into resume.json - "not available", the no-cover picture - is asked for again)
  if (!item.title || !item.cover || item.unavailable || item.cover.includes('nocover')) return undefined
  return { ...item, type: 'spotify', artist: item.artist || 'Unknown Artist', cover: localizeCoverUrl(item.cover) }
}

// A playlist (Spotify or TIDAL) or a radio station without an artist: a tile of its own on the start page, a tap plays
// it (with an artist it is in that artist's folder)
export function isStandaloneMedia(media: Media | undefined): boolean {
  if (!media || media.artist) return false
  return !!media.playlistid || media.type === 'radio' || (media.type === 'tidal' && media.tidalKind === 'playlist') || (media.type === 'jellyfin' && media.jellyfinKind === 'playlist')
}

// The data.json row a Spotify entry comes from (Media.row): what is looked up for it
function rowKey(item: Media): string | undefined {
  if (item.query) return `q:${item.query}`
  if (item.artistid && !item.id) return `a:${item.artistid}`
  if (item.showid) return `s:${item.showid}`
  if (item.playlistid) return `p:${item.playlistid}`
  if (item.audiobookid) return `b:${item.audiobookid}`
  if (item.id) return `i:${item.id}`
  return undefined
}

// A list made while Spotify failed (blocking the box, a timeout): a row that came back as a placeholder gets its
// entries of the list kept before - an artist stayed a grey "not available" tile for as long as Spotify blocked
// (hours), or was gone from the list. Lists kept before rows were noted: the kept entries of the placeholder's artist
// the new list lacks.
// What the app sets for a podcast, for the episodes that stand in for it: as the library has it now, also when removed.
const rssSettings = (m: Media): Partial<Media> => ({
  shuffle: m.shuffle,
  aPartOfAll: m.aPartOfAll,
  aPartOfAllMin: m.aPartOfAllMin,
  aPartOfAllMax: m.aPartOfAllMax,
  episodePick: m.episodePick,
  sorting: m.sorting,
})

function fillFailedRows(media: Media[], kept: Media[] | undefined): Media[] {
  const failed = new Set(media.filter((m) => m.unavailable && m.row).map((m) => m.row as string))
  // (a TIDAL artist or a podcast that could not be asked for and has nothing kept: left out, see below)
  const leftOut = (m: Media) => m.type === 'tidal' || m.type === 'jellyfin' || m.type === 'audible' || m.type === 'rss'
  if (failed.size === 0 || !kept?.length) return media.filter((m) => !(m.unavailable && leftOut(m)))
  const present = new Set(media.filter((m) => !m.unavailable && m.id).map((m) => m.id))
  return media.flatMap((m) => {
    if (!(m.unavailable && m.row && failed.has(m.row))) return [m]
    let fromKept = kept.filter((k) => k.row === m.row && !k.unavailable)
    if (!fromKept.length) {
      fromKept = kept.filter(
        (k) =>
          !k.row && k.type === 'spotify' && !k.unavailable && k.id && !present.has(k.id) && (m.id ? k.id === m.id : k.artist === m.artist),
      )
    }
    failed.delete(m.row) // (once per row)
    // (a TIDAL artist without kept albums, a podcast without kept episodes: none - the placeholder is nothing to show or play)
    if (!fromKept.length) return leftOut(m) ? [] : [m]
    for (const k of fromKept) if (k.id) present.add(k.id)
    // (a playlist: its folder and name as the library has them now - moved to a tile of its own or renamed while the
    // kept one is older; the placeholder's artist is the library's, none for a tile of its own)
    // (a podcast: its settings and its folder as the library has them now)
    const place = m.playlistid
      ? { artist: m.artist, ...(m.libraryTitle ? { title: m.libraryTitle } : {}) }
      : m.type === 'rss'
        ? { ...rssSettings(m), ...(m.artist ? { artist: m.artist } : {}), ...(m.artistcover ? { artistcover: m.artistcover } : {}) }
        : {}
    // (with the row: the list made now is the kept one of the next time)
    const standIns = fromKept.map((k) => ({ ...k, ...place, category: m.category, index: m.index, row: m.row }))
    if (m.type === 'rss') newOnlyOnChosen(standIns, m.episodePick)
    return standIns
  })
}
import type { WLAN } from './wlan'

@Injectable({
  providedIn: 'root',
})
export class MediaService {
  response = ''
  public readonly current$: Observable<CurrentSpotify>
  public readonly local$: Observable<CurrentMPlayer>
  public readonly albumStop$: Observable<AlbumStop>
  public readonly mupihat$: Observable<Mupihat>

  private wlanSubject = new Subject<WLAN[]>()

  // Cache for album/playlist/show information (refreshes when switching media)
  private mediaInfoCache: MediaInfoCache = {}

  constructor(
    private http: HttpClient,
    private spotifyService: SpotifyService,
    private rssFeedService: RssFeedService,
    private networkService: NetworkService,
  ) {
    // Prepare subscriptions.
    // shareReplay replays the most recent (bufferSize) emission on each subscription
    // Keep the buffered emission(s) (refCount) even after everyone unsubscribes. Can cause memory leaks.
    // Hybrid approach: Poll Web Playback SDK state for localhost, HTTP polling for remote
    this.current$ = this.spotifyService.shouldUsePlayer()
      ? // Local: Poll Web Playback SDK state every second for accurate position
        interval(1000).pipe(
          switchMap(() => {
            if (this.spotifyService.isPlayerReady()) {
              return this.spotifyService
                .getCurrentState()
                .then(async (state) => {
                  if (!state || !state.track_window?.current_track) {
                    return {} as CurrentSpotify
                  }

                  const currentTrack = state.track_window.current_track
                  const contextUri = state.context?.uri

                  // Get enhanced media information if context is available
                  let mediaInfo = null
                  // (undefined when the track is not in the list - more than 50 tracks, a list that could not be
                  // loaded: it was "1", and resume started that album at track 1 at the position of track N)
                  let trackPosition: number | undefined
                  // whether the track belongs to the album or playlist that plays (Spotify's autoplay goes on with
                  // others in the same context); only told when the list of tracks is complete
                  let inContext: boolean | undefined

                  if (contextUri) {
                    mediaInfo = await this.getMediaInfo(contextUri)

                    // Calculate track/episode/chapter position based on context type
                    if (contextUri.includes('spotify:album:') && mediaInfo && mediaInfo.tracks) {
                      const currentTrackIndex = mediaInfo.tracks.findIndex(
                        (track: any) => track.id === currentTrack.id || track.uri === currentTrack.uri,
                      )
                      if (currentTrackIndex !== -1) {
                        trackPosition = currentTrackIndex + 1
                      }
                      if (mediaInfo.tracks.length >= (mediaInfo.total_tracks ?? 0)) inContext = currentTrackIndex !== -1
                    } else if (contextUri.includes('spotify:playlist:') && mediaInfo && mediaInfo.tracks) {
                      const currentTrackIndex = mediaInfo.tracks.findIndex(
                        (track: any) => track.id === currentTrack.id || track.uri === currentTrack.uri,
                      )
                      if (currentTrackIndex !== -1) {
                        trackPosition = currentTrackIndex + 1
                      }
                      // (no "in context" for playlists: the list from Spotify's embed is cut at about 100 tracks and
                      // may be older than the playlist - a track past it or newly added ended the playlist with a stop)
                    } else if (contextUri.includes('spotify:show:')) {
                      // Both shows and audiobooks use spotify:show: URIs
                      if (mediaInfo?.episodes) {
                        // This is a podcast show
                        const currentEpisodeIndex = mediaInfo.episodes.findIndex(
                          (episode: any) => episode.id === currentTrack.id || episode.uri === currentTrack.uri,
                        )
                        if (currentEpisodeIndex !== -1) {
                          trackPosition = currentEpisodeIndex + 1
                        }
                      } else if (mediaInfo?.chapters) {
                        // This is an audiobook (treated as show with chapters)
                        const currentChapterIndex = mediaInfo.chapters.findIndex(
                          (chapter: any) => chapter.id === currentTrack.id || chapter.uri === currentTrack.uri,
                        )
                        if (currentChapterIndex !== -1) {
                          trackPosition = currentChapterIndex + 1
                        }
                      }
                    }
                  }

                  const contextType = contextUri ? contextUri.split(':')[1] : undefined

                  return {
                    context_uri: contextUri || undefined,
                    in_context: inContext,
                    progress_ms: state.position,
                    is_playing: !state.paused,
                    item: {
                      id: currentTrack.id,
                      name: currentTrack.name,
                      duration_ms: currentTrack.duration_ms,
                      track_number: ['album', 'playlist', 'show'].includes(contextType)
                        ? trackPosition
                        : currentTrack.track_number || undefined,
                      album: currentTrack.album,
                      ...(mediaInfo && {
                        album: {
                          ...currentTrack.album,
                          name: this.getMediaName(mediaInfo) || currentTrack.album?.name,
                          total_tracks: mediaInfo.total_tracks,
                        },
                        show: {
                          name: mediaInfo.show_name,
                          total_episodes: mediaInfo.total_episodes,
                        },
                      }),
                    },
                    ...(contextType === 'playlist' &&
                      mediaInfo && {
                        playlist: {
                          name: mediaInfo.playlist_name,
                          total_tracks: mediaInfo.total_tracks,
                          current_track_position: trackPosition,
                        },
                      }),
                    ...(contextType === 'show' &&
                      mediaInfo &&
                      mediaInfo.episodes && {
                        show_details: {
                          name: mediaInfo.show_name,
                          total_episodes: mediaInfo.total_episodes,
                          current_episode_position: trackPosition,
                        },
                      }),
                    ...(contextType === 'show' &&
                      mediaInfo &&
                      mediaInfo.chapters && {
                        audiobook: {
                          name: mediaInfo.audiobook_name,
                          total_chapters: mediaInfo.total_chapters,
                          current_chapter_position: trackPosition,
                        },
                      }),
                  } as CurrentSpotify
                })
                .catch(() => ({}) as CurrentSpotify)
            }
            return of({} as CurrentSpotify)
          }),
          shareReplay({ bufferSize: 1, refCount: true }),
        )
      : // Remote: HTTP polling.
        // B11: a single HTTP failure (network blip, backend restart)
        // would error the source observable, and shareReplay would
        // forever replay that error to subscribers — UI stops getting
        // state updates until the page is reloaded. Wrap the inner
        // get in catchError(of({})) so transient failures show as
        // "no current state" without tearing down the polling stream.
        interval(10000).pipe(
          switchMap(
            (): Observable<CurrentSpotify> =>
              this.http
                .get<CurrentSpotify>(`${this.getPlayerBackendUrl()}/state`)
                .pipe(catchError(() => of({} as CurrentSpotify))),
          ),
          shareReplay({ bufferSize: 1, refCount: true }),
        )
    // Same B11 pattern for local$ / albumStop$ / mupihat$ — all polling
    // streams that should swallow transient errors instead of becoming
    // permanently broken.
    this.local$ = interval(1000).pipe(
      switchMap(
        (): Observable<CurrentMPlayer> =>
          this.http
            .get<CurrentMPlayer>(`${this.getPlayerBackendUrl()}/local`)
            .pipe(catchError(() => of({} as CurrentMPlayer))),
      ),
      shareReplay({ bufferSize: 1, refCount: true }),
    )

    this.albumStop$ = interval(1000).pipe(
      switchMap(
        (): Observable<AlbumStop> =>
          this.http
            .get<AlbumStop>(`${this.getApiBackendUrl()}/albumstop`)
            .pipe(catchError(() => of({} as AlbumStop))),
      ),
      // refCount=true like mupihat$ (M2): only the player page listens, and with refCount=false
      // the poll kept hitting /api/albumstop once a second forever after its first visit.
      shareReplay({ bufferSize: 1, refCount: true }),
    )
    // Every 2 seconds should be enough for timely charging update.
    // M2: refCount=true so the polling stops when no UI is subscribed.
    // Previously the stream kept hitting /api/mupihat every 2s for the
    // entire app lifetime even when the mupihat-icon wasn't rendered
    // (~1800 wasted req/h). The only consumer is mupihat-icon.component,
    // which switchMaps in only when hat_active === true — so refCount
    // ensures the upstream interval idles when that icon is unmounted
    // (any page without the toolbar/footer rendering it).
    this.mupihat$ = interval(2000).pipe(
      switchMap(
        (): Observable<Mupihat> =>
          this.http
            .get<Mupihat>(`${this.getApiBackendUrl()}/mupihat`)
            .pipe(catchError(() => of({} as Mupihat))),
      ),
      shareReplay({ bufferSize: 1, refCount: true }),
    )

    this.initTelegramNotifications()
  }

  // --------------------------------------------
  // Telegram Notifications
  // --------------------------------------------

  private initTelegramNotifications(): void {
    this.spotifyService.trackChangeDetected$.subscribe((track) => {
      if (track) {
        this.sendTelegramNotification()
      }
    })
  }

  private sendTelegramNotification(): void {
    firstValueFrom(this.current$)
      .then((spotify) => {
        const item = spotify?.item
        if (!item?.name) return

        const parts: string[] = []

        if (item.show?.name) {
          parts.push(item.show.name)
          parts.push(item.name)
        } else {
          if (item.album?.name) {
            parts.push(item.album.name)
          }
          parts.push(item.name)
          if (item.track_number && item.album?.total_tracks) {
            parts.push(`Track: ${item.track_number}/${item.album.total_tracks}`)
          }
        }

        const message = parts.join('\n')
        this.http.post(`${this.getApiBackendUrl()}/telegram/screen`, { message }).subscribe({
          error: (err) => console.warn('Failed to send Telegram notification:', err),
        })
      })
      .catch((err) => console.warn('Failed to get current state for Telegram:', err))
  }

  // --------------------------------------------
  // Network state (delegated to NetworkService)
  // --------------------------------------------

  /** Network state observable - delegates to NetworkService */
  public get network$(): Observable<Network> {
    return this.networkService.network$
  }

  public isOnline(): Observable<boolean> {
    return this.networkService.isOnline()
  }

  // --------------------------------------------
  // Handling of RAW media entries from data.json
  // --------------------------------------------

  public fetchRawMedia(): Observable<Media[]> {
    return this.http.get<Media[]>(`${this.getApiBackendUrl()}/data`)
  }

  private libraryVersion$?: Observable<string>
  private dataVersion$?: Observable<string>
  private versions$?: Observable<{ version: string; local: string; nasTab: boolean; tidal: boolean; jellyfin: boolean; audible: boolean }>

  /**
   * Phase 17g: cheap library-change signal. Polls /api/data-version (a stat,
   * not the full list) every 20s and emits the change-token, de-duped. The
   * home/medialist pages fold this into their fetch trigger so the display
   * auto-refreshes shortly after a Smart-Sync changes the library — without
   * downloading the whole list on every tick. shareReplay+refCount keeps the
   * poll alive only while a page is subscribed (idle on the player screen).
   */
  // The pages' version also changes when files were uploaded into the local media folders (web app); the kept lists
  // of the home page only depend on data.json (getDataVersion).
  public getLibraryVersion(): Observable<string> {
    if (!this.libraryVersion$) {
      this.libraryVersion$ = this.versions().pipe(
        map((v) => (v.version === '' ? '' : `${v.version}|${v.local}`)),
        MediaService.keepLastVersion(),
        distinctUntilChanged(),
      )
    }
    return this.libraryVersion$
  }

  private getDataVersion(): Observable<string> {
    if (!this.dataVersion$) {
      this.dataVersion$ = this.versions().pipe(
        map((v) => v.version),
        MediaService.keepLastVersion(),
        distinctUntilChanged(),
      )
    }
    return this.dataVersion$
  }

  // A poll without an answer ('': the box was busy, e.g. with a Smart-Sync) is no change of the library: the last
  // version stays. It used to count as one - and the next answer as another, so the pages loaded their lists twice
  // for nothing, and the covers on the start page jumped. Only as long as no answer came at all, '' goes through.
  private static keepLastVersion() {
    return scan<string, string>((last, version) => (version === '' ? last : version), '')
  }

  /** Whether the NAS tab is wanted: shown NAS folders are left that have no category (older backends: always). */
  public getNasTabWanted(): Observable<boolean> {
    return this.versions().pipe(
      map((v) => v.nasTab),
      distinctUntilChanged(),
    )
  }

  private versions(): Observable<{ version: string; local: string; nasTab: boolean; tidal: boolean; jellyfin: boolean; audible: boolean }> {
    if (!this.versions$) {
      this.versions$ = interval(20000).pipe(
        startWith(0),
        switchMap(() =>
          this.http.get<{ version: string; local?: string; nasTab?: boolean; tidal?: boolean; jellyfin?: boolean; audible?: boolean }>(`${this.getApiBackendUrl()}/data-version`).pipe(
            // (tidal: an older server without it - its entries are shown, as before; jellyfin the same)
            map((r) => ({ version: r?.version ?? '', local: r?.local ?? '', nasTab: r?.nasTab !== false, tidal: r?.tidal !== false, jellyfin: r?.jellyfin !== false, audible: r?.audible !== false })),
            catchError(() => of({ version: '', local: '', nasTab: true, tidal: true, jellyfin: true, audible: true })),
          ),
        ),
        shareReplay({ bufferSize: 1, refCount: true }),
      )
    }
    return this.versions$
  }

  updateWLAN() {
    const url = `${this.getApiBackendUrl()}/wlan`
    this.http.get<WLAN[]>(url).subscribe((wlan) => {
      this.wlanSubject.next(wlan)
    })
  }

  deleteRawMediaAtIndex(index: number) {
    const url = `${this.getApiBackendUrl()}/delete`
    const body = {
      index,
    }

    this.http.post(url, body, { responseType: 'text' }).subscribe((response) => {
      this.response = response
    })
  }

  editRawMediaAtIndex(index: number, data: Media) {
    const url = `${this.getApiBackendUrl()}/edit`
    const body = {
      index,
      data,
    }

    this.http.post(url, body, { responseType: 'text' }).subscribe((response) => {
      this.response = response
    })
  }

  // the shuffle switch of a Spotify album or playlist row, found by its id (not by an index - see the server)
  saveShuffle(media: Media) {
    const body = media.row?.startsWith('p:') ? { playlistid: media.playlistid, shuffle: !!media.shuffle } : { id: media.id, shuffle: !!media.shuffle }
    this.http.post(`${this.getApiBackendUrl()}/library/shuffle`, body, { responseType: 'text' }).subscribe({ error: () => undefined })
  }

  addRawMedia(media: Media) {
    const url = `${this.getApiBackendUrl()}/add`

    this.http.post(url, media, { responseType: 'text' }).subscribe((response) => {
      this.response = response
    })
  }

  addRawResume(media: Media) {
    // (a placeholder of a Spotify entry Spotify did not answer for: not kept - see resume-builder cleanResumePlaceholder)
    if (media.unavailable) return
    const url = `${this.getApiBackendUrl()}/addresume`

    this.http.post(url, media, { responseType: 'text' }).subscribe((response) => {
      this.response = response
    })
  }

  addWLAN(wlan: WLAN) {
    const url = `${this.getApiBackendUrl()}/addwlan`

    this.http.post(url, wlan, { responseType: 'text' }).subscribe((_response) => {
      //this.response = response;
      this.updateWLAN()
    })
  }

  // Collect albums from a given artist in the current category
  // Album lists of the artists opened last, so going back from the player (which rebuilds the album
  // page) shows the list at once instead of loading it again (2-3 s for a big Spotify artist). Keyed by
  // the library version: any change of data.json (Smart-Sync, add/edit) starts over. Local folders and
  // the NAS are read live on purpose (new files show up at once) and are not kept here.
  private artistMediaCache = new Map<string, { at: number; media: Observable<Media[]> }>()
  private static readonly ARTIST_CACHE_MS = 10 * 60 * 1000
  private static readonly ARTIST_CACHE_MAX = 20

  public fetchMediaFromArtist(artist: Artist, category: CategoryType, libraryVersion?: string): Observable<Media[]> {
    const live = !!artist.coverMedia?.libraryPath || (category === 'nas' && !!artist.coverMedia?.nasPath)
    if (live || libraryVersion === undefined) {
      return this.loadMediaFromArtist(artist, category)
    }
    const key = `${libraryVersion}|${category}|${artist.name}|${artist.coverMedia?.artistid ?? ''}`
    const hit = this.artistMediaCache.get(key)
    // every caller gets its own copy: the player page changes the clicked entry (resume, shuffle)
    const copy = map((list: Media[]) => {
      try {
        return structuredClone(list)
      } catch {
        return list.map((m) => ({ ...m })) // something not cloneable in an entry: at least a new object per entry
      }
    })
    if (hit && Date.now() - hit.at < MediaService.ARTIST_CACHE_MS) {
      return hit.media.pipe(copy)
    }
    // shareReplay: a second caller during the first load waits for it instead of loading twice
    // (a lookup that failed meanwhile - Spotify blocking requests, a timeout - leaves the list short or empty; it is
    // shown, but not kept: the next tap loads it anew instead of showing the gap for ten minutes)
    const failuresBefore = this.spotifyService.failures
    const rssFailuresBefore = this.rssFailures
    const media = this.loadMediaFromArtist(artist, category).pipe(
      tap(() => {
        if (this.spotifyService.failures !== failuresBefore || this.rssFailures !== rssFailuresBefore) this.artistMediaCache.delete(key)
      }),
      catchError((error) => {
        this.artistMediaCache.delete(key) // don't keep a failed load
        throw error
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    )
    for (const [k, v] of this.artistMediaCache) {
      if (!k.startsWith(`${libraryVersion}|`) || Date.now() - v.at >= MediaService.ARTIST_CACHE_MS) this.artistMediaCache.delete(k)
    }
    if (this.artistMediaCache.size >= MediaService.ARTIST_CACHE_MAX) {
      this.artistMediaCache.delete(this.artistMediaCache.keys().next().value as string)
    }
    this.artistMediaCache.set(key, { at: Date.now(), media })
    return media.pipe(copy)
  }

  private loadMediaFromArtist(artist: Artist, category: CategoryType): Observable<Media[]> {
    if (artist.coverMedia?.libraryPath) {
      // Local folder: list one level live from disk.
      return this.http.get<Media[]>(
        `${this.getApiBackendUrl()}/library/children?path=${encodeURIComponent(artist.coverMedia.libraryPath)}`,
      )
    }
    if (category === 'nas' && artist.coverMedia?.nasPath) {
      // NAS folders can be nested any number of levels deep; every level is
      // listed live from the NAS, one level at a time.
      // 503: the NAS could not be read just now (waking up, WiFi hiccup) - a few more tries before the level
      // shows up empty or with albums missing.
      return this.http
        .get<Media[]>(`${this.getApiBackendUrl()}/nas/children?path=${encodeURIComponent(artist.coverMedia.nasPath)}`)
        .pipe(
          retry({
            count: 3,
            delay: (error: { status?: number }) => (error?.status === 503 ? timer(3000) : throwError(() => error)),
          }),
        )
    }
    // Fast path for Spotify artists: we already know the artistid from the
    // navigation state, so call getMediaByArtistID directly. Previously this
    // ran fetchMedia(category) which loads EVERY item in the category — for
    // a library with 8 spotify-artists + 7 spotify-albums + 143 library
    // entries the page fired ~55 backend calls just to filter Benjamin
    // Blümchen out at the end. Direct call is 6 backend calls (with QW1+QW2
    // pagination) and no other items contend for the event loop.
    const cm = artist.coverMedia
    if (cm.type === 'spotify' && cm.artistid && cm.artistid.length > 0) {
      const extra: ExtraDataMedia = {
        artistcover: cm.artistcover,
        shuffle: cm.shuffle,
        aPartOfAll: cm.aPartOfAll,
        aPartOfAllMin: cm.aPartOfAllMin,
        aPartOfAllMax: cm.aPartOfAllMax,
        sorting: cm.sorting,
        lastPlayedAt: cm.lastPlayedAt,
      }
      return this.spotifyService.getMediaByArtistID(cm.artistid, category, 0, extra)
    }
    // Library/local entries fall back to the original load-then-filter path
    // because multiple data.json rows may share the same artist name (each
    // album its own row), and there's no single API call that retrieves
    // them as a group.
    // onlyArtist: rows that name another artist are skipped before their Spotify/RSS lookup -
    // the result is the same, but an artist of single albums (e.g. 169 rows) no longer waits for
    // the lookups of the whole category (327 rows).
    return this.fetchMedia(category, artist.name).pipe(
      map((media: Media[]) => {
        return media.filter((currentMedia) => currentMedia.artist === artist.name)
      }),
    )
  }

  public fetchMediaData(category: CategoryType): Observable<Media[]> {
    return this.fetchMedia(category).pipe(
      map((media: Media[]) => {
        return media.sort((a, b) =>
          a.title.localeCompare(b.title, undefined, {
            numeric: true,
            sensitivity: 'base',
          }),
        )
      }),
    )
  }

  // The home page: the kept list at once and, when it is out of date, the new one after it (see homeListMedia).
  // background: the list is already on the screen and is loaded again because the library changed - only the
  // finished list then, no steps on the way (they made the covers jump or the list shrink for a moment).
  public fetchArtistData(category: CategoryType, background = false): Observable<Artist[]> {
    return this.fetchMedia(category, undefined, !background, background).pipe(
      map((media: Media[]) => {
        // Separate playlists without artists from regular media
        const regularMedia: Media[] = []
        const standalonePlaylistsData: Artist[] = []

        for (const currentMedia of media) {
          // A playlist (Spotify or TIDAL) or a radio station without an artist gets an entry of its own (a tap plays
          // it right away). Without this a station added without a label was not shown at all.
          if (isStandaloneMedia(currentMedia)) {
            standalonePlaylistsData.push({
              name: currentMedia.title || (currentMedia.type === 'radio' ? 'Radio' : 'Unknown Playlist'),
              albumCount: '1', // Playlists have 1 "album" (themselves)
              cover: currentMedia.cover || currentMedia.artistcover || '../assets/images/nocover_mupi.png',
              coverMedia: currentMedia,
            })
          } else if (currentMedia.artist) {
            // Regular media with artist - include in normal grouping
            regularMedia.push(currentMedia)
          }
          // Skip other media without artist (they would cause undefined grouping)
        }

        // Process regular media with artist grouping. A folder of the SD card or the NAS is a tile of its own, even
        // with the name of another one (a NAS "Benjamin Blümchen" next to the one of the SD card: merged, one tap
        // opened only one of them).
        const groupOf = (m: Media) => (m.nasPath ? `nas:${m.nasPath}` : m.libraryPath ? `lib:${m.libraryPath}` : `artist:${m.artist}`)
        const names: Record<string, string> = {}
        const mediaCounts = regularMedia.reduce<Record<string, number>>((tempCounts, currentMedia) => {
          const key = groupOf(currentMedia)
          names[key] = currentMedia.artist
          tempCounts[key] = (tempCounts[key] || 0) + 1
          return tempCounts
        }, {})

        const covers = regularMedia
          .sort((a, b) => (a.title <= b.title ? -1 : 1))
          .reduce<Record<string, string>>((tempCovers, currentMedia) => {
            const key = groupOf(currentMedia)
            if (!tempCovers[key]) {
              tempCovers[key] = currentMedia.artistcover || currentMedia.cover
            }
            return tempCovers
          }, {})

        // (a podcast with a new episode: a dot on its tile)
        const hasNew = new Set(regularMedia.filter((m) => m.episodeNew).map(groupOf))

        const coverMedia = regularMedia
          .sort((a, b) => (a.title <= b.title ? -1 : 1))
          .reduce<Record<string, Media>>((tempMedia, currentMedia) => {
            const key = groupOf(currentMedia)
            if (!tempMedia[key]) {
              tempMedia[key] = currentMedia
            }
            return tempMedia
          }, {})

        // Build Array of Artist objects sorted by Artist name
        const regularArtists: Artist[] = Object.keys(mediaCounts)
          .sort()
          .map((key) => {
            const artist: Artist = {
              name: names[key],
              albumCount: mediaCounts[key].toString(),
              cover: covers[key],
              coverMedia: coverMedia[key],
              ...(hasNew.has(key) ? { hasNew: true } : {}),
            }
            return artist
          })

        // Combine regular artists with standalone playlists
        const allArtists = [...regularArtists, ...standalonePlaylistsData]

        // Sort the combined array by name
        return allArtists.sort((a, b) => (a.name <= b.name ? -1 : 1))
      }),
    )
  }

  public fetchActiveResumeData(): Observable<Media[]> {
    // Category is irrelevant if 'resume' is set to true.
    // Sort by lastPlayedAt DESC so "most recently played" is at position 1.
    // Previously the page used a blind `.reverse()` of the array, which
    // matches the file insertion order — but addresume updates existing
    // entries in place (preserving their position) so a freshly-played
    // album never moved to the top until it was a *new* entry. Items
    // without a timestamp (legacy entries pre-migration) sort to 0 and
    // land at the bottom; the backend back-fills synthetic stamps
    // preserving original order on the next addresume so this is
    // self-healing.
    return this.updateMedia(`${this.getApiBackendUrl()}/activeresume`, true, 'resume').pipe(
      map((media: Media[]) => {
        return [...media].sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
      }),
    )
  }

  // true when the NAS list could not be loaded even after the retries (the home page shows the placeholder)
  public readonly nasUnavailable = signal(false)
  // the NAS folders of each category tab as last loaded (shown at once the next time, see fetchMedia)
  private readonly nasInCategory = new Map<CategoryType, Media[]>()

  // --- Lists of the home page (see /api/home-lists in the backend) ---------------------------------------------
  // The data.json part of a category (Spotify, podcasts, playlists, radio) as resolved Media, per data.json version.
  // Resolving it again on every switch took seconds (e.g. all album pages of every Spotify artist); it is kept here
  // and on the box, shown at once, and made again in the background when data.json changed or it is older than
  // HOME_LIST_MAX_AGE_MS (new albums of an artist on Spotify). Local folders are still read live on every switch
  // (fast, and new files show up at once), the NAS has its own index.
  private static readonly HOME_LIST_MAX_AGE_MS = 6 * 60 * 60 * 1000
  private static readonly HOME_LIST_CATEGORIES: CategoryType[] = ['audiobook', 'music', 'other']
  // added to the data.json version of a kept list: a list kept by an older display (before 5.1.7 the box ignored the
  // parents' artist and category of an entry of the Spotify-Sync) is made again at once, not only after 6 hours
  private static readonly HOME_LIST_FORMAT = '|f2'
  private homeLists = new Map<CategoryType, { version: string; at: number; media: Media[] }>()
  // how often the albums of a TIDAL artist could not be asked for (see tidalArtistAlbums; as SpotifyService.failures)
  private tidalFailures = 0
  // the same for a whole Jellyfin artist (see jellyfinArtistAlbums)
  private jellyfinFailures = 0
  // the same for a whole Audible series (see audibleSeriesBooks)
  private audibleFailures = 0
  // how often a podcast could not be fetched (see rssEpisodes)
  private rssFailures = 0
  private homeListsLoaded$?: Observable<void>
  // (keyed by category and data.json version: a run for an older version does not stand in for the new one)
  private homeListRuns = new Map<string, Observable<Media[]>>()
  // the data.json version of the newest run per category (see remakeHomeList)
  private newestHomeListRun = new Map<CategoryType, string>()
  private homeListsWarming?: Subscription

  // the lists the box kept (once per start of the display)
  private loadHomeLists(): Observable<void> {
    if (!this.homeListsLoaded$) {
      this.homeListsLoaded$ = this.http
        .get<Record<string, { version: string; at: number; media: Media[] }>>(`${this.getApiBackendUrl()}/home-lists`)
        .pipe(
          timeout(5000),
          map((lists) => {
            for (const category of MediaService.HOME_LIST_CATEGORIES) {
              const list = lists?.[category]
              if (list && typeof list.version === 'string' && Array.isArray(list.media) && !this.homeLists.has(category)) {
                this.homeLists.set(category, list)
              }
            }
          }),
          catchError(() => {
            // (not answered this time - the backend still starting: asked again at the next chance, else every
            // category was made from scratch for the whole session)
            this.homeListsLoaded$ = undefined
            return of(undefined)
          }),
          shareReplay({ bufferSize: 1, refCount: false }),
        )
    }
    return this.homeListsLoaded$
  }

  private homeListIsCurrent(category: CategoryType, version: string): boolean {
    const kept = this.homeLists.get(category)
    // (an empty one is always looked at again: kept once by mistake, a tab stayed empty for hours with its entries in data.json)
    return !!kept?.media.length && version !== '' && kept.version === version + MediaService.HOME_LIST_FORMAT && Date.now() - kept.at < MediaService.HOME_LIST_MAX_AGE_MS
  }

  // made again from data.json (one run per category at a time), then kept here and on the box
  private remakeHomeList(category: CategoryType, version: string): Observable<Media[]> {
    const runKey = `${category}|${version}`
    let run = this.homeListRuns.get(runKey)
    if (!run) {
      // (a lookup that failed meanwhile - Spotify blocking requests, a timeout: the list has placeholders or lacks
      // entries. Shown, but not kept as the current one: it is made again at the next chance, see SpotifyService.failures)
      const failuresBefore = this.spotifyService.failures
      const tidalFailuresBefore = this.tidalFailures
      const jellyfinFailuresBefore = this.jellyfinFailures
      const audibleFailuresBefore = this.audibleFailures
      const rssFailuresBefore = this.rssFailures
      this.newestHomeListRun.set(category, version)
      run = this.updateMedia(`${this.getApiBackendUrl()}/data`, false, category).pipe(
        map((media) => fillFailedRows(media, this.homeLists.get(category)?.media)),
        tap((media) => {
          // (a run for an older data.json that ends after the newer one: not kept - it put the old list back, also
          // on the box)
          if (this.newestHomeListRun.get(category) !== version) return
          // (an empty list without a failure is one: the category was emptied, and the old list must not come back at the next start)
          const complete = this.spotifyService.failures === failuresBefore && this.tidalFailures === tidalFailuresBefore && this.jellyfinFailures === jellyfinFailuresBefore && this.audibleFailures === audibleFailuresBefore && this.rssFailures === rssFailuresBefore
          this.homeLists.set(category, { version: complete && version !== '' ? version + MediaService.HOME_LIST_FORMAT : '', at: Date.now(), media })
          if (version !== '' && complete) {
            this.http.put(`${this.getApiBackendUrl()}/home-lists/${category}`, { version: version + MediaService.HOME_LIST_FORMAT, media }).subscribe({ error: () => undefined })
          }
        }),
        finalize(() => this.homeListRuns.delete(runKey)),
        shareReplay({ bufferSize: 1, refCount: false }),
      )
      this.homeListRuns.set(runKey, run)
    }
    return run
  }

  // The data.json part of a category. showKept (home page): the kept list at once, and the new one after it when
  // the kept one is out of date. Otherwise one answer: the kept list when it belongs to the current data.json,
  // else a new one.
  // onlyArtist (album page of an artist): the kept list when it is current, else only that artist's rows looked up.
  private homeListMedia(category: CategoryType, showKept: boolean, onlyArtist?: string): Observable<Media[]> {
    const copy = (list: Media[]) => {
      try {
        return structuredClone(list) // the pages change entries (resume, shuffle): never the kept ones
      } catch {
        return list.map((m) => ({ ...m }))
      }
    }
    return forkJoin([this.loadHomeLists(), this.getDataVersion().pipe(take(1))]).pipe(
      switchMap(([, version]) => {
        const kept = this.homeLists.get(category)
        if (kept && this.homeListIsCurrent(category, version)) {
          return of(copy(kept.media))
        }
        if (onlyArtist !== undefined) {
          return this.updateMedia(`${this.getApiBackendUrl()}/data`, false, category, onlyArtist).pipe(
            map((media) => fillFailedRows(media, kept?.media)),
          )
        }
        if (kept && showKept) {
          // a failed remake keeps what is shown
          return concat(
            of(copy(kept.media)),
            this.remakeHomeList(category, version).pipe(
              map(copy),
              // (said in the log: a list that could not be made again stayed the old one, unnoticed)
              catchError((error) => {
                console.warn(`[MediaService] list of ${category} not made again:`, error)
                return EMPTY
              }),
            ),
          )
        }
        return this.remakeHomeList(category, version).pipe(map(copy))
      }),
    )
  }

  // Keeps the lists of the given categories up to date in the background, so a switch to another category shows
  // it at once already the first time: shortly after the start, after every change of data.json and when they get
  // old. One category after the other, only the ones out of date.
  public keepHomeListsWarm(categories: () => CategoryType[]): void {
    if (this.homeListsWarming) return
    this.homeListsWarming = combineLatest([this.getDataVersion(), timer(15_000, MediaService.HOME_LIST_MAX_AGE_MS / 4)])
      .pipe(
        debounceTime(5_000),
        exhaustMap(([version]) =>
          this.loadHomeLists().pipe(
            switchMap(() => from(categories().filter((c) => MediaService.HOME_LIST_CATEGORIES.includes(c)))),
            concatMap((category) =>
              this.homeListIsCurrent(category, version)
                ? EMPTY
                : this.remakeHomeList(category, version).pipe(
                    catchError((error) => {
                      console.warn(`[MediaService] list of ${category} not made again:`, error)
                      return EMPTY
                    }),
                  ),
            ),
          ),
        ),
      )
      .subscribe()
  }

  // A part of the home page's list: as it comes - or, when it is not there after PARTIAL_AFTER_MS, empty first and then
  // itself (replayed: a kept list comes at once, before the second subscription of merge below)
  private static readonly PARTIAL_AFTER_MS = 4000
  private shownAfter(source: Observable<Media[]>): Observable<Media[]> {
    return defer(() => {
      const shared = source.pipe(share({ connector: () => new ReplaySubject<Media[]>(1), resetOnRefCountZero: true }))
      return merge(timer(MediaService.PARTIAL_AFTER_MS).pipe(map(() => [] as Media[]), takeUntil(shared)), shared)
    })
  }

  private fetchMedia(category: CategoryType, onlyArtist?: string, showKept = false, background = false): Observable<Media[]> {
    if (category === 'nas') {
      // NAS media is fetched live from the NAS on every call (never cached
      // into data.json), so it bypasses the Spotify-oriented updateMedia pipeline
      // below entirely - the backend already returns ready-to-use Media[].
      // The backend answers 503 while marked folders cannot be read (NAS not reachable yet, e.g. right after
      // boot before the network is up): try again a few times instead of showing an empty tab for good.
      // (50 s in all at most: a list that loads for a minute makes the loading component reload the page - and an
      // attempt at a NAS that is asleep takes the backend's 15 s login timeout each)
      return defer(() => {
        this.nasUnavailable.set(false)
        return this.http.get<Media[]>(`${this.getApiBackendUrl()}/nas/artists?category=nas`)
      }).pipe(
        retry({ count: 8, delay: () => timer(5000) }),
        timeout(50_000),
        catchError(() => {
          this.nasUnavailable.set(true)
          return of([] as Media[])
        }),
      )
    }
    const dataMedia = MediaService.HOME_LIST_CATEGORIES.includes(category)
      ? this.homeListMedia(category, showKept, onlyArtist)
      : this.updateMedia(`${this.getApiBackendUrl()}/data`, false, category, onlyArtist).pipe(map((media) => fillFailedRows(media, undefined)))

    if (category === 'audiobook' || category === 'music' || category === 'other') {
      // Local files are read live from the media folders (any folder depth), so
      // changes made in the file explorer show up right away - no "reload media
      // database" needed. Everything that is not a local file (Spotify, podcasts,
      // radio) still comes from data.json, unchanged.
      const localFolders = this.http
        .get<Media[]>(`${this.getApiBackendUrl()}/library/artists?category=${category}`)
        .pipe(catchError(() => of([] as Media[])))
      // NAS folders the parents put into this category (app: NAS › "Anzeigen"). The NAS may answer slowly or not at
      // all: the list shows at once with the NAS folders of last time, the new ones follow.
      // (loaded again in the background: only the NAS's answer, not last time's list first)
      const nasAnswer = this.http.get<Media[]>(`${this.getApiBackendUrl()}/nas/artists?category=${category}`).pipe(
        timeout(20000),
        retry({ count: 2, delay: () => timer(5000) }),
        tap((list) => this.nasInCategory.set(category, list)),
        catchError(() => of(this.nasInCategory.get(category) ?? [])),
      )
      const nasFolders = background
        ? nasAnswer
        : nasAnswer.pipe(
            startWith(this.nasInCategory.get(category) ?? []),
            distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          )
      // combineLatest: the data.json part may come twice (kept list, then the new one), each time with the folders.
      // Home page (showKept): a part not there after a few seconds is shown empty first, the rest follows - a big
      // library made from scratch (after an update: many Spotify entries) showed only loading dots for minutes, and
      // after a minute the page was even loaded again (LoadingComponent), which started it all over.
      if (showKept) {
        return combineLatest([this.shownAfter(dataMedia), this.shownAfter(localFolders), nasFolders]).pipe(
          map(([data, local, nas]) => [...data.filter((item) => item.type !== 'library'), ...local, ...nas]),
        )
      }
      return combineLatest([dataMedia, localFolders, nasFolders]).pipe(
        map(([data, local, nas]) => [...data.filter((item) => item.type !== 'library'), ...local, ...nas]),
      )
    }
    return dataMedia
  }

  // Get the media data for the current category from the server
  private updateMedia(url: string, resume: boolean, category: CategoryType, onlyArtist?: string): Observable<Media[]> {
    // Custom rxjs pipe applied to every iif-branch's service-call output.
    // Carries the original item's user-relevant fields onto the Media that
    // the spotify/rss/library service builds out of upstream API data:
    // - artist: optional user-defined override
    // - lastPlayedAt: ResumePage sorts DESC by this; spotify.service's
    //   getMediaByID etc. don't accept it as a param, so without this carry
    //   the field gets dropped on every resume entry that goes through a
    //   service call. fetchActiveResumeData's sort then sees zeros and the
    //   user's most-recently-played item ends up at a random swiper position.
    // - isResume: marks resume entries; same loss-on-service-call risk.
    // - row: the data.json row of a Spotify entry or a podcast (see fillFailedRows)
    const overwriteArtist =
      (item: Media) =>
      (source$: Observable<Media[]>): Observable<Media[]> => {
        const row = !resume && (item.type === 'spotify' || item.type === 'rss') ? rowKey(item) : undefined
        return source$.pipe(
          map((items) => {
            for (const currentItem of items) {
              if (item.artist?.length > 0) currentItem.artist = item.artist
              if (typeof item.lastPlayedAt === 'number') currentItem.lastPlayedAt = item.lastPlayedAt
              if (item.isResume === true) currentItem.isResume = true
              if (row) currentItem.row = row
            }
            return items
          }),
        )
      }

    // (TIDAL, Jellyfin or Audible switched off in the app - or Jellyfin's server, Audible away: its entries are left out -
    // they stay in the library, to be managed there)
    // (the library could not be read for a moment: asked again, the server answers with an error then, not an empty list)
    return forkJoin([this.http.get<Media[]>(url).pipe(retry({ count: 2, delay: () => timer(2000) })), this.versions().pipe(take(1))]).pipe(
      map(([items, v]) => items.filter((it) => (v.tidal || it?.type !== 'tidal') && (v.jellyfin || it?.type !== 'jellyfin') && (v.audible || it?.type !== 'audible'))),
      // Filter to get only items for the chosen category.
      map((items) => {
        if (resume) {
          return items
        }
        // Else: !resume.
        for (const item of items) {
          // An entry of the Spotify-Sync keeps the parents' artist and category apart (the next sync must not undo them):
          // they win here. The box grouped and sorted by Spotify's values, while the app showed the parents' ones.
          const artist = item.artist_override?.trim()
          if (artist) item.artist = artist
          if (item.category_override) item.category = item.category_override
          item.category = item.category === undefined ? 'audiobook' : item.category
          // Older entries have the category 'radio', which has no tab of its own: they belong to the radio tab ('other').
          if ((item.category as string) === 'radio') item.category = 'other'
        }
        return items.filter(
          (item) =>
            item.category === category &&
            // A row with its own artist keeps it (overwriteArtist), so it can only match that artist.
            (onlyArtist === undefined || !(item.artist?.length > 0) || item.artist === onlyArtist),
        )
      }),
      mergeMap((items) => from(items)), // parallel calls for each item
      map(
        // get media for the current item
        (item) =>
          iif(
            // Get media by query
            () => !!(item.query && item.query.length > 0),
            this.spotifyService
              .getMediaByQuery(item.query, item.category, item.index, item)
              .pipe(overwriteArtist(item)),
            iif(
              // Get media by artist (not an album row that also names its artist: a compilation of the Smart-Sync was
              // shown as the artist's whole discography)
              () => !!(item.artistid && item.artistid.length > 0 && !item.id),
              this.spotifyService
                .getMediaByArtistID(item.artistid, item.category, item.index, item)
                .pipe(overwriteArtist(item)),
              iif(
                // Get media by show
                () => !!(item.showid && item.showid.length > 0 && !isResumeEntry(item)),
                this.spotifyService
                  .getMediaByShowID(item.showid, item.category, item.index, item)
                  .pipe(overwriteArtist(item)),
                iif(
                  // Get media by show supporting resume
                  () => !!(item.showid && item.showid.length > 0 && isResumeEntry(item)),
                  this.spotifyService
                    .getMediaByEpisode(
                      item.showid,
                      item.category,
                      item.index,
                      item.shuffle,
                      item.artistcover,
                      item.resumespotifyduration_ms,
                      item.resumespotifyprogress_ms,
                      item.resumespotifytrack_number,
                    )
                    .pipe(
                      map((currentItem) => [currentItem]),
                      overwriteArtist(item),
                    ),
                  iif(
                    // Get media by playlist
                    () => !!(item.type === 'spotify' && item.playlistid && item.playlistid.length > 0),
                    this.spotifyService
                      .getMediaByPlaylistID(
                        item.playlistid,
                        item.category,
                        item.index,
                        item.shuffle,
                        item.artistcover,
                        item.resumespotifyduration_ms,
                        item.resumespotifyprogress_ms,
                        item.resumespotifytrack_number,
                      )
                      .pipe(
                        // (the name given in the app - "Name der Kachel" - before the playlist's name at Spotify, also on
                        // the placeholder of one that could not be fetched)
                        map((currentItem) => [
                          !resume && item.title ? { ...currentItem, title: item.title, ...(currentItem.unavailable ? { libraryTitle: item.title } : {}) } : currentItem,
                        ]),
                        overwriteArtist(item),
                      ),
                    iif(
                      // Get media by rss feed.
                      // MED-10 attempted to enrich RSS resume entries with
                      // fresh feed data, but the `id` of a RSS resume entry
                      // is the *episode's MP3 URL*, not the channel feed
                      // URL — the enrichment fetch streamed the MP3 audio
                      // (multi-MB) into the rss-parser path before MED-2's
                      // size-cap aborted with 413. Six RSS resume entries
                      // = ~24 s freeze on the resume page. Reinstate the
                      // resume-skip gate: every persisted field needed for
                      // the resume tile (title, cover, artistcover, release
                      // date, duration, progress) is already on disk; no
                      // network round-trip needed for resume rendering.
                      // (an entry without an id - a resume entry written without the feed - must not end the whole list)
                      () => !!(item.type === 'rss' && item.id && item.id.length > 0 && !isResumeEntry(item)),
                      this.rssEpisodes(item, resume).pipe(overwriteArtist(item)),
                      iif(
                        // Get media by album (resume).
                        () => !!(item.type === 'spotify' && item.id && item.id.length > 0),
                        storedSpotifyAlbum(item)
                          ? of([storedSpotifyAlbum(item) as Media]).pipe(overwriteArtist(item))
                          : this.spotifyService
                              .getMediaByID(
                                item.id,
                                item.category,
                                item.index,
                                item.shuffle,
                                item.artistcover,
                                item.resumespotifyduration_ms,
                                item.resumespotifyprogress_ms,
                                item.resumespotifytrack_number,
                              )
                              .pipe(
                                map((currentItem) => [currentItem]),
                                overwriteArtist(item),
                              ),
                        iif(
                          // Get media by audiobook (resume).
                          () => !!(item.type === 'spotify' && item.audiobookid && item.audiobookid.length > 0),
                          this.spotifyService
                            .getAudiobookByID(
                              item.audiobookid,
                              item.category,
                              item.index,
                              item.shuffle,
                              item.artistcover,
                              item.resumespotifyduration_ms,
                              item.resumespotifyprogress_ms,
                              item.resumespotifytrack_number,
                            )
                            .pipe(
                              map((currentItem) => [currentItem]),
                              overwriteArtist(item),
                            ),
                          iif(
                            // a whole TIDAL artist: its albums, from the box's TIDAL service (through the player)
                            () => item.type === 'tidal' && item.tidalKind === 'artist' && !!item.id && !isResumeEntry(item),
                            this.tidalArtistAlbums(item),
                            iif(
                              // a whole Jellyfin artist: its albums, from Jellyfin through the backend
                              () => item.type === 'jellyfin' && item.jellyfinKind === 'artist' && !!item.id && !isResumeEntry(item),
                              this.jellyfinArtistAlbums(item),
                              iif(
                                // a whole Audible series: the account's books of it, from Audible through the backend
                                () => item.type === 'audible' && item.audibleKind === 'series' && !!item.id && !isResumeEntry(item),
                                this.audibleSeriesBooks(item),
                                of([item]), // Single album. Also return as array, so we always have the same data type
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ),
      // L2: cap concurrent inner subscriptions. Upstream is Observable<Observable<Media[]>>
      // -- one inner Observable per library item, each doing a Spotify/RSS HTTP fetch.
      // Without a cap, 100+ inner Observables subscribe in parallel and the backend
      // sees a thundering herd of HTTP requests + Spotify SDK calls. 5 keeps the
      // Spotify rate-limiter (100 ms minRequestInterval) comfortable -- ~50 req/s
      // peak, well under quota, and the staggering smooths the cache-write storm
      // on SD.
      // (each one started in a step of its own: most of them answer at once - a stored album, a local folder - and each
      // started the next one inside its own end, deeper and deeper; a few hundred of them in a row ran out of call
      // stack, the error got lost and the list never came - seen after a dozen albums more had name and cover)
      mergeMap((items) => from(items).pipe(subscribeOn(asapScheduler)), 5),
      mergeAll(), // merge everything together
      toArray(), // convert to array
      map((media) => {
        // add dummy image for missing covers (the artist's picture first, when only that one is set - as on the tiles)
        return media.map((currentMedia) => {
          if (!currentMedia.cover) {
            currentMedia.cover = currentMedia.artistcover || '../assets/images/nocover_mupi.png'
          }
          return currentMedia
        })
      }),
    )
  }

  // Get all media entries for the current category
  getResponse() {
    const tmpResponse = this.response
    this.response = ''

    return tmpResponse
  }

  private getApiBackendUrl(): string {
    return environment.backend.apiUrl
  }

  private getPlayerBackendUrl(): string {
    return environment.backend.playerUrl
  }

  // The episodes of a podcast. Could not be fetched: a placeholder of the row - the episodes of the list kept before
  // stand in for it (fillFailedRows), else none - and the list counts as not complete: without this a podcast was gone
  // for six hours, its tab having other entries.
  private rssEpisodes(item: Media, resume: boolean): Observable<Media[]> {
    return this.rssFeedService.getRssFeed(item.id, item.category, item.index, item).pipe(
      catchError(() => {
        this.rssFailures++
        return of(resume ? [] : [{ type: 'rss', id: item.id, artist: item.artist, artistcover: item.artistcover, category: item.category, index: item.index, unavailable: true, ...rssSettings(item) } as Media])
      }),
    )
  }

  // The albums of a TIDAL artist entry (tidalKind 'artist'), each a TIDAL album of the entry's artist and category - the
  // service asks TIDAL every time, so albums that came out later are there too. Not reachable (offline, TIDAL off or not
  // signed in): a placeholder of the row - the albums of the list kept before stand in for it (fillFailedRows), else
  // none - and the list counts as not complete (tidalFailures): it is not kept as the current one, and made again
  // later. (An empty answer kept as complete left the artist's albums gone for six hours, also once TIDAL was back.)
  private tidalArtistAlbums(item: Media): Observable<Media[]> {
    // (with its range and the albums left out: the albums kept for another choice - before one was left out in the
    // app - do not stand in for this one)
    const row = `t:${item.id}${tidalRangeQuery(item)}`
    return this.http
      .get<{ albums?: { id: string; name: string; cover?: string | null; year?: number | null; date?: string | null }[] }>(
        `${this.getPlayerBackendUrl()}/tidal/artist/${encodeURIComponent(item.id)}/albums${tidalRangeQuery(item)}`,
      )
      .pipe(
        timeout(60000),
        map((r) =>
          (r.albums ?? []).map(
            (a) =>
              ({
                type: 'tidal',
                tidalKind: 'album',
                id: String(a.id),
                title: a.name,
                artist: item.artist,
                category: item.category,
                cover: a.cover ?? undefined,
                artistcover: item.artistcover_override ?? item.artistcover ?? item.cover,
                release_date: a.date || (a.year ? String(a.year) : undefined),
                // (the order chosen in the library's sheet: the album list sorts by the tile's first album - without
                // it here every TIDAL artist was A-Z)
                sorting: item.sorting,
                index: item.index,
                row,
              }) as Media,
          ),
        ),
        catchError(() => {
          this.tidalFailures++
          return of([
            { type: 'tidal', tidalKind: 'artist', id: item.id, artist: item.artist, category: item.category, sorting: item.sorting, index: item.index, unavailable: true, row } as Media,
          ])
        }),
      )
  }

  // The albums of a whole Jellyfin artist (jellyfinKind 'artist'), as tidalArtistAlbums: asked every time (later albums
  // come too), without the ones left out in the library's sheet; not reachable: a placeholder of the row, the albums
  // kept before stand in for it (fillFailedRows), and the list counts as not complete (jellyfinFailures).
  private jellyfinArtistAlbums(item: Media): Observable<Media[]> {
    const left = new Set((item.exclude_album_ids ?? []).map(String))
    const row = `j:${item.id}${left.size ? `-${[...left].sort().join(',')}` : ''}`
    return this.http
      .get<{ albums?: { id: string; name: string; image?: boolean; year?: number | null; date?: string }[] }>(`${this.getApiBackendUrl()}/jellyfin/artist/${encodeURIComponent(item.id)}/albums`)
      .pipe(
        timeout(60000),
        map((r) =>
          (r.albums ?? [])
            .filter((a) => !left.has(String(a.id)))
            .map(
              (a) =>
                ({
                  type: 'jellyfin',
                  jellyfinKind: 'album',
                  id: String(a.id),
                  title: a.name,
                  artist: item.artist,
                  category: item.category,
                  cover: a.image ? `/api/jellyfin/image/${a.id}?w=400` : (item.cover ?? undefined),
                  artistcover: item.artistcover_override ?? item.artistcover ?? item.cover,
                  release_date: a.date || (a.year ? String(a.year) : undefined),
                  sorting: item.sorting,
                  index: item.index,
                  row,
                }) as Media,
            ),
        ),
        catchError(() => {
          this.jellyfinFailures++
          return of([
            { type: 'jellyfin', jellyfinKind: 'artist', id: item.id, artist: item.artist, category: item.category, sorting: item.sorting, index: item.index, unavailable: true, row } as Media,
          ])
        }),
      )
  }

  // The books of a whole Audible series (audibleKind 'series'), as jellyfinArtistAlbums: asked every time (books bought
  // later come too), in the series' order (as dates for the list's order "by release"); not reachable: a placeholder of
  // the row, the books kept before stand in for it (fillFailedRows), and the list counts as not complete (audibleFailures).
  private audibleSeriesBooks(item: Media): Observable<Media[]> {
    // (the books left out in the library's sheet - and the row differs with them, as Jellyfin's artist)
    const left = new Set((item.exclude_ids ?? []).map(String))
    const row = `a:${item.id}${left.size ? `-${[...left].sort().join(',')}` : ''}`
    return this.http
      .get<{ books?: { asin: string; title: string; image?: string }[] }>(`${this.getApiBackendUrl()}/audible/series/${encodeURIComponent(item.id)}/books`)
      .pipe(
        timeout(60000),
        map((r) =>
          (r.books ?? []).filter((b) => !left.has(String(b.asin))).map(
            (b, i) =>
              ({
                type: 'audible',
                audibleKind: 'book',
                id: String(b.asin),
                title: b.title,
                artist: item.artist,
                category: item.category,
                cover: b.image ? `/api/audible/image/${b.image}?w=500` : (item.cover ?? undefined),
                artistcover: item.artistcover_override ?? item.artistcover ?? item.cover,
                // (the series' order: a year per place - "by release" sorts them so)
                release_date: String(1001 + i),
                sorting: item.sorting,
                index: item.index,
                row,
              }) as Media,
          ),
        ),
        catchError(() => {
          this.audibleFailures++
          return of([{ type: 'audible', audibleKind: 'series', id: item.id, artist: item.artist, category: item.category, sorting: item.sorting, index: item.index, unavailable: true, row } as Media])
        }),
      )
  }

  /**
   * Clear the media info cache (useful for manual cache invalidation)
   */
  public clearMediaInfoCache(): void {
    this.mediaInfoCache = {}
  }

  /**
   * Get the appropriate name based on media type
   */
  private getMediaName(mediaInfo: MediaInfoCache): string | undefined {
    switch (mediaInfo.mediaType) {
      case 'album':
        return mediaInfo.album_name
      case 'playlist':
        return mediaInfo.playlist_name
      case 'show':
        return mediaInfo.show_name
      case 'audiobook':
        return mediaInfo.audiobook_name
      default:
        return mediaInfo.album_name || mediaInfo.playlist_name || mediaInfo.show_name || mediaInfo.audiobook_name
    }
  }

  /**
   * Get enhanced media information (total tracks/episodes/chapters) for all content types
   * Uses caching to avoid repeated API calls for the same media ID
   */
  private async getMediaInfo(contextUri: string): Promise<{
    total_tracks?: number
    total_episodes?: number
    total_chapters?: number
    name?: string
    tracks?: any[]
    episodes?: any[]
    chapters?: any[]
    playlist_name?: string
    show_name?: string
    album_name?: string
    audiobook_name?: string
  } | null> {
    try {
      let mediaId: string | null = null

      // Parse the URI to determine the type and extract the ID
      if (contextUri.includes('spotify:album:')) {
        mediaId = contextUri.split('spotify:album:')[1]
      } else if (contextUri.includes('spotify:playlist:')) {
        mediaId = contextUri.split('spotify:playlist:')[1]
      } else if (contextUri.includes('spotify:show:')) {
        mediaId = contextUri.split('spotify:show:')[1]
      }

      if (mediaId === null) {
        return null
      }

      if (this.mediaInfoCache.currentId === mediaId) {
        return this.mediaInfoCache
      }
      // (asked once per second while it plays: a lookup on its way is waited for, a failed one is tried again after
      // 30 s - it was kept as the context's info for good, and its empty track list gave every track position 1)
      const failedAt = this.mediaInfoFailedAt.get(mediaId)
      if (failedAt && Date.now() - failedAt < 30_000) return null
      const running = this.mediaInfoRunning.get(mediaId)
      if (running) return running
      const lookup = this.lookUpMediaInfo(contextUri, mediaId)
      this.mediaInfoRunning.set(mediaId, lookup)
      try {
        return await lookup
      } finally {
        this.mediaInfoRunning.delete(mediaId)
      }
    } catch (error) {
      console.warn('Failed to get media info for URI:', contextUri, error)
    }
    return null
  }

  private readonly mediaInfoFailedAt = new Map<string, number>()
  private readonly mediaInfoRunning = new Map<string, Promise<any>>()

  private async lookUpMediaInfo(contextUri: string, mediaId: string): Promise<any> {
    try {
      let mediaInfo: any = null

      if (contextUri.includes('spotify:album:')) {
        mediaInfo = await firstValueFrom(this.spotifyService.getAlbumInfo(mediaId))
      } else if (contextUri.includes('spotify:playlist:')) {
        mediaInfo = await firstValueFrom(this.spotifyService.getPlaylistInfo(mediaId))
      } else if (contextUri.includes('spotify:show:')) {
        // Both shows and audiobooks use spotify:show: URIs: the audiobook first, a podcast show if it is none
        // (getAudiobookInfo never throws - it answers "failed": the show was never asked)
        mediaInfo = await firstValueFrom(this.spotifyService.getAudiobookInfo(mediaId))
        if (mediaInfo?.failed) mediaInfo = await firstValueFrom(this.spotifyService.getShowInfo(mediaId))
      }

      if (mediaInfo?.failed) {
        this.mediaInfoFailedAt.set(mediaId, Date.now())
        return null
      }
      this.mediaInfoFailedAt.delete(mediaId)

      if (mediaInfo && mediaId) {
        // Determine media type and set appropriate name
        let mediaType: 'album' | 'playlist' | 'show' | 'audiobook' = 'album'
        if (contextUri.includes('spotify:playlist:')) {
          mediaType = 'playlist'
        } else if (contextUri.includes('spotify:show:')) {
          // Both shows and audiobooks use spotify:show: URIs
          // Determine type based on the returned data structure
          if (mediaInfo.chapters && mediaInfo.total_chapters) {
            mediaType = 'audiobook'
          } else {
            mediaType = 'show'
          }
        }

        // Cache the new result (replacing the old one)
        this.mediaInfoCache = {
          ...mediaInfo,
          currentId: mediaId,
          mediaType,
        }

        // MED-7: cache-hit branch (line 645+) returns this.mediaInfoCache
        // which has currentId + mediaType, but the previous miss-branch
        // returned the raw mediaInfo without those fields. Callers that
        // checked `result.mediaType` saw different shapes depending on
        // whether the entry was already cached. Return the cache object
        // we just wrote so the shape is consistent across hits and misses.
        return this.mediaInfoCache
      }
    } catch (error) {
      console.warn('Failed to get media info for URI:', contextUri, error)
    }

    return null
  }
}

// The range (positions by release, 1 = the oldest - or the episodes' numbers in their names, range_by "number") and the
// left-out albums of an entry of a whole TIDAL artist, as the box's TIDAL service takes them (tidal_service.py narrowed;
// the parents' app sets them) - '' without any
function tidalRangeQuery(item: Media): string {
  const q = new URLSearchParams()
  if (Number(item.range_from) >= 1) q.set('from', String(Math.floor(Number(item.range_from))))
  if (Number(item.range_to) >= 1) q.set('to', String(Math.floor(Number(item.range_to))))
  if (item.range_by === 'number' && q.size) q.set('by', 'number')
  // (sorted: the same choice gives the same text - it is also the row of the entry, see tidalArtistAlbums)
  const ex = (Array.isArray(item.exclude_album_ids) ? item.exclude_album_ids : [])
    .map(String)
    .filter((x) => /^\d{1,15}$/.test(x))
    .sort()
  if (ex.length) q.set('exclude', ex.join(','))
  const text = q.toString()
  return text ? `?${text}` : ''
}
