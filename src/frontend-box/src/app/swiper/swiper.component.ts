import { AsyncPipe } from '@angular/common'
import { HttpClient } from '@angular/common/http'
import {
  ChangeDetectionStrategy,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  Signal,
  signal,
  untracked,
  viewChild,
  WritableSignal,
} from '@angular/core'
import { IonCard, IonCardHeader, IonCardTitle, IonCol, IonGrid, IonIcon, IonRow } from '@ionic/angular/standalone'
import { addIcons } from 'ionicons'
import { checkmark, folder, link, play } from 'ionicons/icons'
import { Observable } from 'rxjs'
import Swiper from 'swiper'
import { environment } from '../../environments/environment'
import type { MupiboxConfig } from '../mupibox-config.model'
import { CoverFlipService } from '../cover-flip.service'
import { DisplayTextsService } from '../display-texts.service'
import { albumsPerView } from '../per-view'
import { noCoverStyle } from '../no-cover'
import { PlayerService } from '../player.service'
import { KmThemeService } from '../theme/km-theme.service'

export interface SwiperData<T> {
  name: string
  imgSrc: Observable<string>
  data: T
  // Phase 14e: optional small overlay badge for the card — used by the
  // medialist to mark `source='spotify-sync'` items so parents/kids can
  // tell at a glance which entries are auto-synced from a MuPiBox
  // playlist. Renders as a tiny emoji/glyph in the top-right corner of
  // the card; absent badges add no DOM.
  badge?: string
  // km themes: what a tap on the cover does (artist level, folder with more albums, album, the folder's own titles
  // as the first entry) - shown as card stack / badge - and whether it is synced from Spotify.
  kind?: 'artist' | 'folder' | 'album' | 'own'
  synced?: boolean
  // A podcast (episode) with something new: a dot; an episode's progress (percent) and heard to its end: a bar / a tick
  isNew?: boolean
  progress?: number
  done?: boolean
  // an album of a list (5.1, #180): started (a yellow tick) - heard to its end is `done` (a green one)
  started?: boolean
  // a tile of the start page whose day's limit is used up (5.1): paler, with a lock (a tap says so, see HomePage)
  locked?: boolean
  // (set by the swiper itself: what the list keeps a slide by - its name, see entryKeys)
  trackKey?: string
  // a photo album on the stage (5.1, tab "Fotos" with the stage on): drawn as its stack of pictures - imgSrc the front
  // one, mid the one behind it, the number of pictures as a badge; away: grey with its note (as in the tab's row)
  stack?: { mid?: string; count: number; away?: boolean; awayLabel?: string }
}

@Component({
  selector: 'mupi-swiper',
  templateUrl: './swiper.component.html',
  styleUrls: ['./swiper.component.scss'],
  imports: [AsyncPipe, IonCard, IonCardHeader, IonCardTitle, IonCol, IonGrid, IonIcon, IonRow],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.compact]': 'compactActive()',
    '[class.cf-big]': 'coverflowBig()',
    '[style.--swiper-k]': 'compactScale()',
    '[style.--swiper-shift]': 'compactShift()',
  },
})
export class SwiperComponent<T> {
  public data = input.required<SwiperData<T>[]>()
  // The start page's top bar is folded away: the row of covers is drawn larger and moves up to 60 px below the top of
  // the display (the covers sit lower than the bar was high: 60 px, so the picture does not crowd the edge). All of it is one scaling of the whole row (the Cover Flow is worked out for the row's own width, so it
  // follows the narrower width it is laid out in - see swiper.component.scss).
  public compact = input<boolean>(false)
  private static readonly COMPACT_TOP = 60
  private static readonly HEADER_HEIGHT = 70
  // Cover Flow without the bar: the cover in the middle is COMPACT_CENTER px high and the side covers (their outer edge, the highest
  // part of a tilted cover) COMPACT_SIDE px high on a display REFERENCE_HEIGHT px high. Both follow the display's height from there.
  private static readonly REFERENCE_HEIGHT = 480
  private static readonly COMPACT_COVER = 350 // (without "Coverflow Endlosschleife": the covers are as large as the player's cover)
  private static readonly COMPACT_CENTER = 370
  private static readonly COMPACT_SIDE = 270
  private static readonly COVERFLOW_COVER = 300
  // (not the children's themes: their covers sit in a layout of their own)
  protected readonly compactActive = computed(() => this.compact() && !this.km())
  // the row's own padding above the covers: 20 px in Cover Flow, 35 px in the other themes
  private compactRowTop(): number {
    return this.coverflow() ? 20 : 35
  }
  // the covers' area ran from row top to the bottom of the display (height - header) and now runs from 10 px to the
  // bottom: that is the factor, capped so a tall screen does not blow the covers up
  protected readonly compactScale = computed(() => {
    const h = window.innerHeight
    if (this.coverflow() && !this.coverflowLoop()) return (SwiperComponent.COMPACT_COVER / SwiperComponent.COVERFLOW_COVER).toFixed(4)
    if (this.coverflow()) {
      const k = (SwiperComponent.COMPACT_CENTER * (h / SwiperComponent.REFERENCE_HEIGHT)) / SwiperComponent.COVERFLOW_COVER
      return Number.isFinite(k) && k > 0 ? k.toFixed(4) : '1'
    }
    const k = (h - SwiperComponent.COMPACT_TOP) / (h - SwiperComponent.HEADER_HEIGHT - this.compactRowTop())
    return Number.isFinite(k) ? Math.min(1.3, Math.max(1, k)).toFixed(4) : '1'
  })
  /**
   * Extra shrinking of a side cover in Cover Flow, so that it is COMPACT_SIDE / COMPACT_CENTER as high as the cover in the middle (measured
   * on the display: the height of a tilted cover as it shows is the cover's height times this factor, the perspective does not add to it).
   * 1 in the middle, the full shrink from the first place out (`t`: places away from the middle). It is a ratio, so it holds for every
   * display height.
   */
  private coverflowSideScale(t: number): number {
    if (!this.coverflowLoop() || (!this.compactActive() && !this.coverflowBig())) return 1
    const full = SwiperComponent.COMPACT_SIDE / SwiperComponent.COMPACT_CENTER
    return 1 - (1 - full) * Math.min(t, 1)
  }
  // Cover Flow with the bar showing: the large covers are drawn all the same (the row is scaled like without the bar), just below the bar
  protected readonly coverflowBig = computed(() => this.coverflow() && this.coverflowLoop() && !this.km() && !this.compactActive())
  private static readonly BAR_HEIGHT = 72
  private static readonly BAR_COVER_TOP = 76 // where the top of the covers stands on the display with the bar showing
  protected readonly compactShift = computed(() => {
    const k = Number(this.compactScale())
    if (this.coverflowBig()) return `${(SwiperComponent.BAR_COVER_TOP - SwiperComponent.BAR_HEIGHT - this.compactRowTop() * k).toFixed(1)}px`
    return `${(SwiperComponent.COMPACT_TOP - this.compactRowTop() * k).toFixed(1)}px`
  })
  // Identifies the list (e.g. category + artist). A page can be rebuilt when the player opens (the album
  // list is), which lost the remembered position with the component; kept per key it survives that.
  public positionKey = input<string | undefined>(undefined)
  private static readonly positions = new Map<string, number>()
  public roundImages = input<boolean>(false)
  // Cover Flow as a ring (the lists of the library): the first entry is in the middle with the last one on its left, and swiping
  // goes round without end. With fewer than three entries nothing can go round: the plain row.
  public loop = input<boolean>(false)
  public elementClicked = output<SwiperData<T>>()

  // Track URLs we've already triggered a preload-fetch for, so we don't
  // re-create Image() objects for the same cover on every slide change.
  // The set lives for the lifetime of the component instance — that matches
  // the underlying cover-cache lifetime well enough. See preloadCoversNear().
  private readonly preloadedSrcs = new Set<string>()
  private static readonly PRELOAD_LOOKAHEAD = 12
  private static readonly PRELOAD_LOOKBEHIND = 4

  protected swiperContainer = viewChild<ElementRef>('swiper')
  protected swiper: Signal<Swiper> = computed(() => this.swiperContainer()?.nativeElement.swiper)
  protected pageIsShown: WritableSignal<boolean> = signal(false)
  // Progressive-render cap. Starts small (~viewport + swipe-buffer) and
  // grows in deterministic timeout-driven chunks until the full list is
  // in the DOM. Used to use requestIdleCallback for the late chunks but
  // it didn't fire reliably on the Pi kiosk (the browser's Spotify-SDK
  // polling kept the main thread non-idle), so very large lists never
  // grew past stage 2 — Benjamin Blümchen rendered only 60 of 276 albums.
  private renderableLimit: WritableSignal<number> = signal(15)
  private static readonly RENDER_INITIAL = 15
  private static readonly RENDER_CHUNK_SIZE = 30
  private static readonly RENDER_CHUNK_DELAY_MS = 80
  // Slides kept rendered ahead of the current position (10 screens of three). The list grows only
  // when the user gets that close to the end of what is rendered: building 30 slides every 80 ms in
  // the background made the first pages stutter while the user was already swiping through them.
  private static readonly RENDER_AHEAD = 30
  private renderTimer: number | undefined

  // This is a hacky workaround for the problem that the swiper doesn't allow to scroll
  // after an ionic navigation event if the data is not updated. Thus, we copy the given
  // data here internally to fake updated data.
  // This might be removed when we have a generic API cache so we can just get new results
  // on every ionic navigation.
  protected shownData: Signal<SwiperData<T>[]>

  // km themes (see theme/km-theme.service.ts): extra markup only while one of them is active
  private readonly kmTheme = inject(KmThemeService)
  protected readonly km = this.kmTheme.isKm
  // a cover that is missing (or does not load): the theme's placeholder picture
  protected readonly kmCoverPlaceholder = this.kmTheme.coverPlaceholder
  protected readonly displayTexts = inject(DisplayTextsService)
  // The width the row of covers has (the list, the Cover Flow or the stage); how many covers a row shows follows it: three on the 5" display
  // (and anything narrower), more on a wider one - the covers keep their size
  protected readonly rowWidth = signal(window.innerWidth)
  protected readonly perView = computed(() => albumsPerView(this.rowWidth()))
  private readonly stageRow = viewChild<ElementRef>('stageRow')
  private readonly ringRow = viewChild<ElementRef>('ringRow')
  protected readonly speakingName = signal<string | undefined>(undefined)
  private speakingTimer: ReturnType<typeof setTimeout> | undefined
  // the picture addresses that did not load (by address, not by name: two entries of the same name can have different
  // pictures, and a new address of an entry gets its try)
  private readonly missingCovers = signal(new Set<string>())

  // km "Bühne" (stage, MuPi-Conf > "Cover-Flow-Ansicht"): the covers around the one in the middle, drawn by hand
  // (not by swiper) - only these few are in the DOM, so a list of 200 albums moves as easily as one of 5.
  protected readonly kmStage = computed(() => !this.coverflow() && this.kmTheme.stage())
  protected readonly stageIndex = signal(0)
  private readonly stageDragDx = signal(0)
  protected readonly stageDragging = computed(() => this.stageDragDx() !== 0)
  private stagePointerX: number | undefined
  private stageDragged = false
  // Centre distance, size and opacity of the covers 0, 1, 2 and 3 places away from the middle (3: fading in / out). On the 5" display (800 px)
  // two covers show on each side; on a wider one the row goes on the same way: every further cover another STAGE_STEP out, as small as the
  // third one, and as clear as the second one until the last one that fits, which fades out.
  private static readonly STAGE_OFFSET = [0, 250, 420, 560]
  private static readonly STAGE_STEP = 140
  private static readonly STAGE_SCALE = [1, 0.65, 0.45, 0.35]
  private static readonly STAGE_OPACITY = [1, 0.6, 0.3, 0]
  private static readonly STAGE_PIXELS_PER_COVER = 180
  // Cover Flow: the strip a side cover shows on the 5" display - (800 px / 2 - 300 px / 2) / 3 covers - and the least on a wider one
  private static readonly COVERFLOW_STRIP = (800 / 2 - 300 / 2) / 3
  // Cover Flow with a short list (not enough covers to fill a side): with one cover on a side it shows whole, COVERFLOW_GAP px (as the viewer
  // sees it) from the cover in the middle; the more covers there are on the side, the closer they move together, until a full side looks as
  // it always did (the strips of COVERFLOW_STRIP and more).
  private static readonly COVERFLOW_GAP = 50
  // (measured on a photo of a real Cover Flow: the top edge of a side cover runs down towards the middle at about 22 degrees - a 300 px
  // cover seen in perspective of 1000 px and 100 px back does that when it is turned by 71.5 degrees, 65 gave 16)
  private static readonly COVERFLOW_ANGLE = 71.5
  private static readonly COVERFLOW_ANGLE_PLAIN = 65 // (without "Coverflow Endlosschleife")
  private static readonly COVERFLOW_DEPTH = 100
  private static readonly COVERFLOW_PERSPECTIVE = 1000
  /**
   * The strip a side cover shows (the distance of its outer edge to the one of the cover before) in a short list, when `onSide` covers stand on
   * the side (1 or more, fractional while the list moves) and `sides` fill it: the room (from the edge of the cover in the middle to the edge of
   * the screen) divided by `sides` is the strip of a full side, a single cover is shown whole with COVERFLOW_GAP between it and the middle one,
   * and in between the strip goes from the one to the other in even steps - never more than the room shared by the covers there are.
   */
  public static coverflowFewStep(room: number, onSide: number, sides: number, coverWidth: number, angle: number = SwiperComponent.COVERFLOW_ANGLE): number {
    const radians = (angle * Math.PI) / 180
    const p = SwiperComponent.COVERFLOW_PERSPECTIVE
    const lift = (coverWidth / 2) * Math.sin(radians)
    const reach = (coverWidth / 2) * Math.cos(radians)
    // (seen in perspective about the middle of the screen: the outer edge is nearer and larger, the inner one further away and smaller)
    const outerScale = p / (p - (-SwiperComponent.COVERFLOW_DEPTH + lift))
    const innerScale = p / (p + SwiperComponent.COVERFLOW_DEPTH + lift)
    const centre = (coverWidth / 2 + SwiperComponent.COVERFLOW_GAP) / innerScale + reach // where the middle of the cover must be for its inner edge to stand there
    const single = (centre + reach) * outerScale - coverWidth / 2 // and then its outer edge, as a strip
    const full = room / Math.max(sides, 1)
    const n = Math.max(onSide, 1)
    const eased = sides > 1 ? single + ((full - single) * Math.min(n - 1, sides - 1)) / (sides - 1) : single
    return Math.min(eased, room / n)
  }
  /** How many covers show on each side of the middle for a row of this width (two on 800 px and below). */
  public static stageSides(width: number): number {
    const half = (Number.isFinite(width) ? width : 0) / 2
    // (a cover shows when its centre is a little more than half a (small) cover inside the edge)
    return Math.max(2, Math.floor((half - SwiperComponent.STAGE_OFFSET[2] - 30) / SwiperComponent.STAGE_STEP) + 2)
  }
  protected readonly stageItems = computed(() => {
    const data = this.shownData()
    // while dragging the position lies between two covers: every cover is where it would be at that position
    // (a cover coming to the middle grows on the way), so the stage follows the finger
    const last = data.length - 1
    const position = Math.max(-0.4, Math.min(this.stageClamp(this.stageIndex(), data.length) - this.stageDragDx() / SwiperComponent.STAGE_PIXELS_PER_COVER, last + 0.4))
    const sides = SwiperComponent.stageSides(this.rowWidth())
    const reach = sides + 1 // the covers this far from the middle are drawn (the last one fades in and out)
    const o = SwiperComponent.STAGE_OFFSET
    const between = (table: number[], a: number): number => {
      const i = Math.min(Math.floor(a), 2)
      return table[i] + (table[i + 1] - table[i]) * Math.min(a - i, 1)
    }
    // (up to the third cover as before; further out: the same step, the size of the third cover, the clearness of the second one)
    const offsetOf = (a: number): number => (a <= 3 ? between(o, a) : o[3] + (a - 3) * SwiperComponent.STAGE_STEP)
    const scaleOf = (a: number): number => (a <= 3 ? between(SwiperComponent.STAGE_SCALE, a) : SwiperComponent.STAGE_SCALE[3])
    const opacityOf = (a: number): number => {
      const clear = SwiperComponent.STAGE_OPACITY[2]
      if (a <= 2) return between(SwiperComponent.STAGE_OPACITY, a)
      return a <= sides ? clear : clear * Math.max(0, sides + 1 - a)
    }
    const items: { index: number; data: SwiperData<T>; transform: string; opacity: number; z: number }[] = []
    for (let i = Math.max(0, Math.floor(position) - reach); i <= Math.min(last, Math.ceil(position) + reach); i++) {
      const off = i - position
      const a = Math.min(Math.abs(off), reach)
      items.push({
        index: i,
        data: data[i],
        transform: `translateX(${Math.sign(off) * offsetOf(a)}px) scale(${scaleOf(a)})`,
        opacity: opacityOf(a),
        z: 10 - Math.round(a * 2),
      })
    }
    return items
  })
  protected readonly stageCurrent = computed(() => {
    const data = this.shownData()
    return data.length > 0 ? data[this.stageClamp(this.stageIndex(), data.length)] : undefined
  })
  // position of the scrollbar's thumb as parts of the track (w: its width, x: where it starts): the whole list, not only
  // what is rendered yet; at least 24 px of the 200 px track, or 60 px of the long one
  protected readonly stageBar = computed(() => {
    const total = this.data()?.length ?? 0
    if (total < 2 || this.shownData().length === 0) return undefined
    const w = Math.max(this.fullScrollbar() ? 0.08 : 0.12, 1 / total)
    const c = this.stageClamp(this.stageIndex(), total)
    return { w, x: (c / (total - 1)) * (1 - w) }
  })
  // the stage's bar can be dragged (the short one of "Standard" and the long one): the stage follows, the name is read
  // (when switched on) where it stops
  private stageBarFrom: number | undefined

  // Since we reset the swiper container when the page is entered / left, we need to
  // manually cache / restore the swiper position.
  private cachedSwiperPosition = 0
  // Set when the page is shown again with a remembered position; cleared once the swiper went there.
  private pendingRestore = false
  // positionKey of the list currently shown (to notice a folder level change within the page)
  private shownKey: string | undefined

  // The Cover Flow look belongs to the "coverflow" theme (Mupi-conf > MuPiBox settings > Theme);
  // with any other theme the lists look like they always did. The scrollbar can be hidden
  // for every theme. Both come from the MuPiBox config, which is loaded once.
  protected configLoaded: WritableSignal<boolean> = signal(false)
  protected coverflow: WritableSignal<boolean> = signal(false)
  /** Width of one cover in the Cover Flow, measured on first use (0 = not yet). */
  private coverflowCoverWidth = 0
  protected hideScrollbar: WritableSignal<boolean> = signal(false)
  // the scrollbar across the width and thicker (app > Aussehen > Ansicht: "Durchgehend"), in every theme
  protected readonly fullScrollbar = signal(false)
  // Coverflow theme only: shows currentData.name (album name, falling back to the folder name -
  // the same value the non-Coverflow list already shows under each cover) below the cover.
  protected coverflowShowNames: WritableSignal<boolean> = signal(false)
  // "Coverflow Endlosschleife" (app > Aussehen > Ansicht), off by default: on, the lists are an endless ring and the covers are larger, with a
  // steeper tilt; off, the Cover Flow is the plain row of covers with the scrollbar
  protected readonly coverflowLoop = signal(false)
  private coverflowAngle(): number {
    return this.coverflowLoop() ? SwiperComponent.COVERFLOW_ANGLE : SwiperComponent.COVERFLOW_ANGLE_PLAIN
  }

  public constructor(
    private playerService: PlayerService,
    private coverFlip: CoverFlipService,
    http: HttpClient,
  ) {
    addIcons({ checkmark, folder, link, play })
    // (by the width the row really has - the list need not fill the window - as it changes: a turned or resized display)
    let rowObserver: ResizeObserver | undefined
    effect(() => {
      const row = (this.swiperContainer() ?? this.stageRow() ?? this.ringRow())?.nativeElement as HTMLElement | undefined
      untracked(() => {
        rowObserver?.disconnect()
        if (!row || typeof ResizeObserver === 'undefined') return
        rowObserver = new ResizeObserver(() => {
          if (row.clientWidth <= 0 || row.clientWidth === this.rowWidth()) return
          this.rowWidth.set(row.clientWidth)
          // (the Cover Flow places its covers by hand: again for the new width, once Swiper has measured it)
          setTimeout(() => this.applyCoverflow(), 0)
        })
        rowObserver.observe(row)
      })
    })
    inject(DestroyRef).onDestroy(() => rowObserver?.disconnect())
    // the row is laid out in another width now (or again in the old one): Swiper measures it anew
    effect(() => {
      this.compactActive()
      untracked(() => {
        setTimeout(() => {
          ;(this.swiperContainer()?.nativeElement?.swiper as Swiper | undefined)?.update()
          this.coverflowCoverWidth = 0
          this.applyCoverflow()
        }, 60)
      })
    })
    http.get<MupiboxConfig>(`${environment.backend.apiUrl}/config`).subscribe({
      next: (config) => {
        this.coverflow.set(config?.mupibox?.theme === 'coverflow')
        this.hideScrollbar.set(config?.mupibox?.hideScrollbar === true)
        this.fullScrollbar.set(config?.mupibox?.scrollbarStyle === 'full')
        this.coverflowShowNames.set(config?.mupibox?.coverflowShowNames === true)
        this.coverflowLoop.set(config?.mupibox?.coverflowLoop === true)
        this.configLoaded.set(true)
      },
      error: () => this.configLoaded.set(true),
    })

    this.shownData = computed(() => {
      if (!this.pageIsShown()) return []
      // Progressive render for very long lists (276 albums for a prolific
      // artist like Benjamin Blümchen). Rendering all slides at once meant
      // ~1400 DOM nodes (276 × ion-card/grid/row/col/img) plus 276
      // simultaneous Spotify-CDN image fetches — Chromium needed several
      // seconds before the first paint. Cap the initial render at a
      // viewport-sized slice; the effect below incrementally grows it
      // until the full list is in the DOM. structuredClone is 5-10×
      // faster than lodash.cloneDeep on plain-object arrays; Observables
      // on SwiperData.imgSrc aren't cloneable so keep them by reference.
      const src = this.data() ?? [] // the list can still be undefined while a tab (e.g. NAS) is loading
      const limit = Math.min(this.renderableLimit(), src.length)
      const keys = SwiperComponent.entryKeys(src)
      // (all fields of the entry - isNew, progress, done of a podcast's episodes were lost here)
      const cloned = src.slice(0, limit).map((d, i) => ({ ...d, data: structuredClone(d.data), trackKey: keys[i] }))
      return cloned
    })

    // The list was loaded again while it is shown (or while the page is away, e.g. in the player) because the library
    // changed: it stays on the cover it stood on - found by its name, not by its number. An entry added or removed
    // before it moved the list to another cover, and that looked like the covers jumping on their own.
    effect(() => {
      const data = this.data() ?? []
      const key = this.positionKey()
      untracked(() => this.keepPlaceOnNewList(data, key))
    })

    // Restore cached scroll position when page becomes visible. Tracks
    // pageIsShown only — must not track shownData (would re-fire on every
    // render-chunk and snap to the cached index mid-swipe).
    effect(() => {
      if (!this.pageIsShown()) return
      this.stageIndex.set(this.cachedSwiperPosition)
      this.pendingRestore = this.cachedSwiperPosition > 0
    })

    // The restore itself waits until the slides of this visit are really in the DOM: right after
    // the page is shown the list is still empty (it is only rendered while the page is visible),
    // so an immediate slideTo went nowhere and the list opened at the start.
    effect(() => {
      const count = this.shownData().length
      if (!this.pendingRestore || count === 0) return
      setTimeout(() => {
        const sw = this.swiper()
        const len = (sw as unknown as { slides?: HTMLElement[] } | undefined)?.slides?.length ?? 0
        if (!this.pendingRestore || !sw || len === 0) return
        if (len > this.cachedSwiperPosition || len >= this.data().length) {
          ;(sw as unknown as { update?: () => void }).update?.()
          sw.slideTo(Math.min(this.cachedSwiperPosition, len - 1), 0)
          this.pendingRestore = false
        }
      }, 0)
    })

    // A folder level opened inside the album list (NAS / local subfolder, or back up a level) is the same page with
    // new data: the list kept the scroll position of the level before - TKKG, far down the alphabet in
    // "Hörspiele", opened at its own end. On a level change the old level's position is remembered and the new
    // one starts where it was left (a new level: at the start).
    effect(() => {
      const key = this.positionKey()
      if (!untracked(() => this.pageIsShown())) {
        this.shownKey = key
        return
      }
      if (key === this.shownKey) return
      untracked(() => {
        if (this.shownKey) {
          SwiperComponent.positions.set(this.shownKey, this.currentPosition())
        }
        this.shownKey = key
        const target = (key ? SwiperComponent.positions.get(key) : undefined) ?? 0
        this.cachedSwiperPosition = target
        this.stageIndex.set(target)
        this.renderableLimit.set(Math.max(SwiperComponent.RENDER_INITIAL, target + 12))
        this.swiper()?.slideTo(0, 0)
        this.pendingRestore = target > 0
        if (this.ring()) {
          this.pendingRestore = false
          this.ringGoto(target, 0)
        }
      })
    })

    // The ring (Cover Flow without an end): once there is a list to go round in and the page is shown, the cover that was
    // in the middle when the page was left (the first one on a first visit) goes to the middle again
    effect(() => {
      if (!this.ring() || !this.pageIsShown()) return
      this.data()
      untracked(() => {
        this.pendingRestore = false
        this.ringGoto(this.cachedSwiperPosition, 0)
      })
    })

    // The ring's new covers (a move brought another window of the list) are put in place as soon as they are in the DOM
    effect(() => {
      this.ringItems()
      untracked(() => setTimeout(() => this.layoutRing(), 0))
    })
    // ... and on a slow display the covers can reach the DOM after any timer: every cover that is added is placed at once
    // (before it is painted - the covers start invisible, so a missed one would be missing on the right of the first cover)
    let ringObserver: MutationObserver | undefined
    effect(() => {
      const row = this.ringRow()?.nativeElement as HTMLElement | undefined
      untracked(() => {
        ringObserver?.disconnect()
        ringObserver = undefined
        if (!row || typeof MutationObserver === 'undefined') return
        ringObserver = new MutationObserver(() => this.layoutRing())
        ringObserver.observe(row, { childList: true })
        this.layoutRing()
      })
    })
    inject(DestroyRef).onDestroy(() => ringObserver?.disconnect())

    // New slides need their tilt as soon as they are rendered.
    effect(() => {
      this.shownData()
      setTimeout(() => this.applyCoverflow(), 0)
      // The swiper's scrollbar only exists a moment later.
      setTimeout(() => this.applyCoverflow(), 400)
    })

    // Drive progressive expansion. Tracks pageIsShown + data().length.
    // When the input data grows (typical: empty array → full array once
    // the parent's HTTP fetch resolves), kick off the chunked render
    // loop. Without this, the first ionViewDidEnter saw data().length=0,
    // bailed immediately, and never restarted when the real data arrived
    // — user saw only the initial 15 slides for the rest of the visit.
    effect(() => {
      if (!this.pageIsShown()) {
        if (this.renderTimer !== undefined) {
          clearTimeout(this.renderTimer)
          this.renderTimer = undefined
        }
        return
      }
      const target = this.data()?.length ?? 0
      const cur = untracked(() => this.renderableLimit())
      if (target > cur && this.renderTimer === undefined) {
        this.maybeGrow()
      }
    })
  }

  /**
   * Tracks the user's current scroll position so progressive-render
   * expansions don't lose it. Wired up via the (slidechange) event in
   * the template. Without this, the cachedSwiperPosition stays at 0
   * for the entire page visit and any unintended slideTo would jump
   * back to the start.
   *
   * Also pre-fetches the next few cover URLs into the browser's image
   * cache, so by the time the user actually swipes there the <img>
   * tag finds the response already buffered instead of waiting for a
   * Spotify-CDN round-trip. The lazy-loading attribute on <img> means
   * the browser otherwise wouldn't kick off those requests until the
   * slide enters the viewport.
   */
  protected onSlideChange(event: Event): void {
    const swiper = (event.target as unknown as { swiper?: Swiper })?.swiper
    if (!swiper || typeof swiper.activeIndex !== 'number') return
    this.cachedSwiperPosition = swiper.activeIndex
    this.preloadCoversNear(swiper.activeIndex)
    this.maybeGrow()
  }

  private preloadCoversNear(activeIndex: number): void {
    const data = this.shownData()
    if (!data || data.length === 0) return
    // Window covers a few back-slides too: a fast leftward swipe past
    // the start triggers no slidechange-event for individual back-
    // slides, so the user sees blank tiles when bouncing back. The
    // forward window is wider because forward-swiping is the dominant
    // motion in the kid UI.
    const start = Math.max(0, activeIndex - SwiperComponent.PRELOAD_LOOKBEHIND)
    const end = Math.min(activeIndex + 3 + SwiperComponent.PRELOAD_LOOKAHEAD, data.length)
    for (let i = start; i < end; i++) {
      const item = data[i]
      if (!item?.imgSrc) continue
      // imgSrc is `of(url)` — a single-emit completing observable, so
      // the subscription self-cleans. No takeUntilDestroyed needed.
      item.imgSrc.subscribe((url) => {
        if (!url || this.preloadedSrcs.has(url)) return
        this.preloadedSrcs.add(url)
        const img = new Image()
        img.src = url
      })
    }
  }

  // The page starts to come in: the list is rendered now (it is emptied while the page is away, see shownData), so the
  // covers are loaded by the time the page is visible - at the end of the page change (ionViewDidEnter) they came a
  // moment too late.
  public ionViewWillEnter(): void {
    this.enter()
  }

  // (done at ionViewWillEnter already: a second time here set renderableLimit back while the list was growing, and it
  // stayed cut until the next swipe - in Cover Flow with many albums the covers far on the right were missing)
  public ionViewDidEnter(): void {
    if (this.pageIsShown()) return
    this.enter()
  }

  private enter(): void {
    const key = this.positionKey()
    if (key && this.cachedSwiperPosition === 0) {
      this.cachedSwiperPosition = SwiperComponent.positions.get(key) ?? 0
    }
    this.pageIsShown.set(true)
    // Render at least up to the remembered position (plus a few slides around it), so coming
    // back from an album list lands on the artist you left instead of the end of the first chunk.
    this.renderableLimit.set(Math.max(SwiperComponent.RENDER_INITIAL, this.cachedSwiperPosition + 12))
    // Don't kick the render timer here — the effect tracking pageIsShown +
    // data().length will start it as soon as data has arrived.
    // Eager preload of the initial window so the first few swipes
    // don't catch the user with blank tiles. preloadCoversNear is
    // safe with empty data (early-returns).
    Promise.resolve().then(() => this.preloadCoversNear(0))
  }

  private scheduleNextChunk(): void {
    // Single in-flight timer guard. The effect calls this whenever
    // data grows; we only want one chunked loop running at a time.
    if (this.renderTimer !== undefined) return
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = undefined
      if (!this.pageIsShown()) return
      const cur = this.renderableLimit()
      const target = this.data()?.length ?? 0
      if (cur >= target) return
      this.renderableLimit.set(Math.min(cur + SwiperComponent.RENDER_CHUNK_SIZE, target))
      // Tell the swiper element about its new slides — without an
      // explicit update() call the element's internal Swiper instance
      // can keep counting only the slides it saw at first init, which
      // means navigating past the original visible range silently
      // refuses to advance. Defer one tick so Angular has actually
      // committed the @for changes to the DOM.
      Promise.resolve().then(() => {
        const swiper = this.swiper()
        if (swiper && typeof (swiper as unknown as { update?: () => void }).update === 'function') {
          ;(swiper as unknown as { update: () => void }).update()
        }
      })
      this.maybeGrow()
    }, SwiperComponent.RENDER_CHUNK_DELAY_MS) as unknown as number
  }

  // Starts the next chunk if the list is not complete yet and the user is within RENDER_AHEAD
  // slides of its rendered end. Cover Flow keeps growing eagerly (it positions all slides itself).
  private maybeGrow(): void {
    // (the ring draws only the covers around the middle, from the whole list)
    if (!this.pageIsShown() || this.renderTimer !== undefined || this.ring()) return
    const cur = this.renderableLimit()
    if (cur >= (this.data()?.length ?? 0)) return
    if (this.coverflow() || this.cachedSwiperPosition + SwiperComponent.RENDER_AHEAD >= cur) {
      this.scheduleNextChunk()
    }
  }

  public ionViewWillLeave(): void {
    this.cachedSwiperPosition = this.currentPosition()
    const key = this.positionKey()
    if (key) {
      SwiperComponent.positions.set(key, this.cachedSwiperPosition)
    }
    this.pageIsShown.set(false)
    if (this.renderTimer !== undefined) {
      clearTimeout(this.renderTimer)
      this.renderTimer = undefined
    }
  }

  // A key per entry that stays the same when entries are added or removed elsewhere in the list: its name, and how
  // often that name came before (two tiles can have the same name - a NAS folder next to the one on the SD card).
  private static entryKeys<D>(list: SwiperData<D>[]): string[] {
    const seen = new Map<string, number>()
    return list.map((entry) => {
      const n = seen.get(entry.name) ?? 0
      seen.set(entry.name, n + 1)
      return `${entry.name}#${n}`
    })
  }

  // the list the remembered position belongs to, and its positionKey (a folder level change is not a new list of the
  // same level: the positionKey effect above handles it)
  private placeList: SwiperData<T>[] = []
  private placeListKey: string | undefined

  private keepPlaceOnNewList(data: SwiperData<T>[], key: string | undefined): void {
    const before = this.placeList
    const sameLevel = key === this.placeListKey
    this.placeList = data
    this.placeListKey = key
    if (!sameLevel || before.length === 0 || data.length === 0 || before === data) return
    const shown = this.pageIsShown()
    // (a restore that has not happened yet still goes to the remembered number: that one is moved instead)
    const position = shown && !this.pendingRestore ? this.currentPosition() : this.cachedSwiperPosition
    const oldKeys = SwiperComponent.entryKeys(before)
    const newKeys = SwiperComponent.entryKeys(data)
    // (at the very start it stays at the start: while a list comes in parts - a slow part follows after a few seconds -
    // a part arriving in front must show at the start, not push the list to the cover that happened to come first)
    const found = position > 0 && position < oldKeys.length ? newKeys.indexOf(oldKeys[position]) : -1
    const target = found >= 0 ? found : Math.min(position, data.length - 1)
    this.cachedSwiperPosition = target
    if (key) SwiperComponent.positions.set(key, target)
    this.stageIndex.set(target)
    if (this.ring()) {
      this.pendingRestore = false
      if (shown) this.ringGoto(target, 0)
      return
    }
    if (!shown || this.pendingRestore) return
    this.renderableLimit.set(Math.max(this.renderableLimit(), target + 12))
    // once the new slides are in the DOM: the swiper counts them again and stands where it stood, without gliding
    setTimeout(() => {
      const sw = this.swiper()
      if (!sw || !this.pageIsShown()) return
      ;(sw as unknown as { update?: () => void }).update?.()
      if (!this.kmStage() && sw.activeIndex !== target) sw.slideTo(target, 0)
      this.applyCoverflow()
    }, 0)
  }

  public resetSwiperPosition(): void {
    // (another tab: its list starts at the first cover, it does not look for the cover of the list before)
    this.placeList = []
    this.swiper()?.slideTo(0, 0)
    this.cachedSwiperPosition = 0
    this.pendingRestore = false
    const key = this.positionKey()
    if (key) {
      SwiperComponent.positions.delete(key)
    }
    this.stageIndex.set(0)
    if (this.ring()) this.ringGoto(0, 0)
    this.applyCoverflow()
  }

  // Cover Flow: the centered cover faces front; every other cover is tilted by the same
  // angle towards the center, packed closely, with a gap around the centered one.
  // (Swiper's built-in coverflow effect rotates further the further away a slide is.)
  public applyCoverflow(): void {
    if (!this.coverflow()) {
      return
    }
    if (this.ring()) {
      this.layoutRing()
      return
    }
    const swiper = this.swiperContainer()?.nativeElement?.swiper as Swiper | undefined
    if (!swiper?.slides) {
      return
    }
    this.watchCoverSources(this.swiperContainer()?.nativeElement as HTMLElement)
    // Three covers on each side of the centered one on the 5" display (800 px). The space between the edge of the centered cover and the
    // edge of the screen is divided into three equal steps (each side cover shows a strip of one step), and
    // all side covers have the same tilt. With three covers or fewer there are less than three on a side: the space
    // is divided among those that are there, so the outermost one reaches the edge of the screen all the same.
    // On a wider display there are more covers on a side, each still showing a strip of about the same step.
    const maxAngle = this.coverflowAngle()
    const depth = SwiperComponent.COVERFLOW_DEPTH
    const perspective = SwiperComponent.COVERFLOW_PERSPECTIVE
    const slides = Array.from(swiper.slides) as (HTMLElement & { progress: number })[]
    const first = slides[0]
    if (!first) {
      return
    }
    // Measured once: this runs twice per frame while dragging, and reading offsetWidth between the transform
    // writes forced a style recalculation every time. The cover size is fixed by the stylesheet.
    if (!this.coverflowCoverWidth) this.coverflowCoverWidth = first.offsetWidth
    const coverWidth = this.coverflowCoverWidth || 300
    const unit = coverWidth + (Number(swiper.params.spaceBetween) || 0) // distance of two neighbouring covers in the row
    const screenHalf = swiper.width / 2
    const room = screenHalf - coverWidth / 2 // from the edge of the centered cover to the edge of the screen
    const visibleSides = Math.max(3, Math.floor(room / SwiperComponent.COVERFLOW_STRIP))
    this.loadNearCovers(swiper, visibleSides + 6)
    const total = (this.shownData() ?? []).length
    // Where the list stands (the index of the cover in the middle, fractional while it moves): slide 0 has it as its progress.
    const position = slides[0].progress ?? 0
    // How many covers there are on the side of the screen `side` points to (-1 left, +1 right), at least 1 and at most
    // 3 - kept steady while the list moves, so the covers glide instead of jumping when another one reaches the middle.
    const coversOnSide = (side: number): number =>
      total > visibleSides ? visibleSides : Math.min(visibleSides, Math.max(1, side > 0 ? total - 1 - position : position))
    for (const slide of slides) {
      const progress = slide.progress ?? 0
      const t = Math.abs(progress)
      // Covers beyond the third one are out of sight anyway. Long lists (a podcast can have
      // hundreds of episodes) would otherwise be restyled completely on every frame of a drag.
      if (t > visibleSides + 1) {
        if (slide.dataset['far'] !== '1') {
          slide.dataset['far'] = '1'
          slide.style.visibility = 'hidden'
          slide.style.transform = 'none'
        }
        continue
      }
      if (slide.dataset['far'] === '1') {
        slide.dataset['far'] = ''
        slide.style.visibility = ''
      }
      // progress > 0: the cover is on the left of the centered one (as before), progress < 0: on the right.
      const side = -Math.sign(progress) // -1 left, +1 right on the screen
      // (which side of the middle the cover is on: the badge of a folder sits at the outer corner, the free one of an overlapped cover)
      const place = t < 0.5 ? 'c' : side < 0 ? 'l' : 'r'
      if (slide.dataset['place'] !== place) slide.dataset['place'] = place
      const angle = maxAngle * Math.min(t, 1) // all side covers are tilted by the same angle (the first one turns in while it moves away from the center)
      const radians = (angle * Math.PI) / 180
      const z = -depth * Math.min(t, 1)
      // The outer edge of the cover is turned towards the viewer: it is nearer, so it appears larger.
      const outerZ = z + (coverWidth / 2) * Math.sin(radians)
      const scale = perspective / (perspective - outerZ)
      // Move the outer edge of the cover to its place: one step further out for every cover.
      if (total <= visibleSides) {
        // A short list: the covers are seen in perspective about the middle of the screen (the origin of the transformation is the middle of the
        // screen, seen from the cover), the cover is turned about its own middle, put in its place and then seen in perspective - so that a
        // cover shows as it really looks from the viewer, whole when there is room for it.
        const reach = (coverWidth / 2) * Math.cos(radians)
        const strip = SwiperComponent.coverflowFewStep(room, coversOnSide(side), visibleSides, coverWidth, maxAngle)
        const centre = (coverWidth / 2 + t * strip) / scale - reach
        const offset = -progress * unit // where the layout puts the middle of the cover, from the middle of the screen
        slide.style.transformOrigin = `${coverWidth / 2 - offset}px 50%`
        slide.style.transform = `perspective(${perspective}px) translateX(${side * centre}px) translateZ(${z}px) rotateY(${-side * angle}deg) scale(${this.coverflowSideScale(t)}) translateX(${-offset}px)`
        slide.style.zIndex = String(1000 - Math.round(t * 10))
        continue
      }
      if (slide.style.transformOrigin) slide.style.transformOrigin = ''
      const step = room / coversOnSide(side)
      const shift = side * (((coverWidth / 2) + t * (step - unit)) / scale - (coverWidth / 2) * Math.cos(radians))
      slide.style.transform = `perspective(${perspective}px) translateX(${shift}px) translateZ(${z}px) rotateY(${-side * angle}deg) scale(${this.coverflowSideScale(t)})`
      // Covers nearer to the center are drawn on top of the further ones.
      slide.style.zIndex = String(1000 - Math.round(t * 10))
    }
  }

  // --- Cover Flow as a ring ----------------------------------------------------------------------------------
  // The list goes round without an end: the first entry is in the middle at first, the last one on its left. The covers of a
  // side are as many as there are (3 entries: one on each side, 4: two on the left and one on the right, 5: two and two ...)
  // up to what the display has room for (see applyCoverflow). Swiper cannot do that - its row has an end - so the covers
  // are put by hand, as in the stage: the position is one number (an entry, with a fraction while it moves) and every cover
  // is drawn at its distance from it. Only the covers around the middle are in the DOM, however long the list is.
  // Always a ring, with or without the scrollbar setting (the ring has no scrollbar: it has no start and no end to show).
  protected readonly ring = computed(() => this.coverflow() && this.coverflowLoop() && this.loop() && (this.data()?.length ?? 0) >= 3)
  // how many covers show on each side: `max` is what the display has room for, `left` and `right` what the list has
  protected readonly ringShape = computed(() => {
    const n = this.data()?.length ?? 0
    const room = this.rowWidth() / 2 - SwiperComponent.COVERFLOW_COVER / 2
    const max = Math.max(3, Math.floor(room / SwiperComponent.COVERFLOW_STRIP))
    const others = Math.max(n - 1, 0)
    // (the one over, with an even number, goes to the left - the cover that came last)
    return others <= 2 * max ? { max, left: Math.ceil(others / 2), right: Math.floor(others / 2) } : { max, left: max, right: max }
  })
  // The entry that is nearest to the middle, as a whole number counted on without end (-1 is the last entry, n the first
  // one again): the covers drawn are those around it. A change of it draws the covers anew; the moving is done by
  // layoutRing without Angular.
  protected readonly ringBase = signal(0)
  private readonly ringKeys = computed(() => SwiperComponent.entryKeys(this.data() ?? []))
  protected readonly ringItems = computed(() => {
    if (!this.ring()) return []
    const data = this.data()
    const keys = this.ringKeys()
    const n = data.length
    const { left, right } = this.ringShape()
    const base = this.ringBase()
    const items: { i: number; key: string; data: SwiperData<T> }[] = []
    // (one more than shows on each side, and one for the half step of a move)
    for (let i = base - left - 2; i <= base + right + 2; i++) {
      const index = ((i % n) + n) % n
      // (the same entry can be there twice in a short list - on the left and on the right while it moves round: the key tells them apart)
      items.push({ i, key: `${keys[index]}@${Math.floor(i / n)}`, data: data[index] })
    }
    return items
  })
  private ringPos = 0
  private ringAnimation: number | undefined
  // (a list left while the covers still glide: the animation ends with it)
  private readonly ringStopOnDestroy = inject(DestroyRef).onDestroy(() => {
    if (this.ringAnimation !== undefined) cancelAnimationFrame(this.ringAnimation)
    this.ringAnimation = undefined
  })
  private ringDrag: { x: number; pos: number; moved: boolean; samples: { x: number; t: number }[] } | undefined
  private ringIgnoreClick = false
  private static readonly RING_PIXELS_PER_COVER = 120

  /** The entry in the middle (0 to n - 1). */
  private ringIndex(): number {
    const n = this.data()?.length ?? 0
    return n > 0 ? (((Math.round(this.ringPos) % n) + n) % n) : 0
  }

  private setRingPos(pos: number): void {
    this.ringPos = pos
    const base = Math.round(pos)
    if (base !== this.ringBase()) this.ringBase.set(base)
    this.layoutRing()
  }

  /** Puts entry `index` in the middle (by the shortest way round, in `ms` ms; 0: at once). */
  private ringGoto(index: number, ms: number): void {
    const n = this.data()?.length ?? 0
    if (n === 0) return
    const target = ((index % n) + n) % n
    // the nearest place of that entry on the number line
    let to = Math.round(this.ringPos) + (target - this.ringIndex())
    if (to - this.ringPos > n / 2) to -= n
    else if (this.ringPos - to > n / 2) to += n
    this.ringMove(to, ms)
  }

  private ringMove(to: number, ms: number): void {
    if (this.ringAnimation !== undefined) cancelAnimationFrame(this.ringAnimation)
    this.ringAnimation = undefined
    if (ms <= 0 || to === this.ringPos) {
      this.setRingPos(to)
      this.ringSettled()
      // (the covers of a new window are in the DOM a moment later)
      setTimeout(() => this.layoutRing(), 0)
      setTimeout(() => this.layoutRing(), 400)
      return
    }
    const from = this.ringPos
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms)
      this.setRingPos(from + (to - from) * (1 - (1 - k) ** 3))
      if (k < 1) {
        this.ringAnimation = requestAnimationFrame(step)
      } else {
        this.ringAnimation = undefined
        this.ringSettled()
      }
    }
    this.ringAnimation = requestAnimationFrame(step)
  }

  // The cover has stopped in the middle: remembered for the way back to the list, and the covers ahead fetched
  private ringSettled(): void {
    const data = this.data() ?? []
    const n = data.length
    if (n === 0) return
    const index = this.ringIndex()
    this.cachedSwiperPosition = index
    const { left, right } = this.ringShape()
    for (let d = -left - 4; d <= right + SwiperComponent.PRELOAD_LOOKAHEAD; d++) {
      const url$ = data[(((index + d) % n) + n) % n]?.imgSrc
      url$?.subscribe((url) => {
        if (!url || this.preloadedSrcs.has(url)) return
        this.preloadedSrcs.add(url)
        const img = new Image()
        img.src = url
      })
    }
  }

  // Puts every cover where it belongs for the position: the same tilt for all, the nearest one flat, as in the row
  // (applyCoverflow) - but every cover lies in the middle of the screen and is moved out from there. A cover that moves
  // past the last place of its side fades out, and on the other side of the ring another one fades in.
  private layoutRing(): void {
    const row = this.ringRow()?.nativeElement as HTMLElement | undefined
    if (!row || !this.ring()) return
    const slides = Array.from(row.querySelectorAll<HTMLElement>('.cf-slide'))
    if (slides.length === 0) return
    const coverWidth = SwiperComponent.COVERFLOW_COVER
    const room = (row.clientWidth || this.rowWidth()) / 2 - coverWidth / 2
    const { max, left, right } = this.ringShape()
    const maxAngle = this.coverflowAngle()
    const depth = SwiperComponent.COVERFLOW_DEPTH
    const perspective = SwiperComponent.COVERFLOW_PERSPECTIVE
    for (const slide of slides) {
      const offset = Number(slide.dataset['i']) - this.ringPos // + : on the right of the middle
      if (offset <= -left - 1 || offset >= right + 1) {
        if (slide.style.visibility !== 'hidden') slide.style.visibility = 'hidden'
        continue
      }
      if (slide.style.visibility) slide.style.visibility = ''
      const side = offset < 0 ? -1 : 1
      const t = Math.abs(offset)
      const angle = maxAngle * Math.min(t, 1)
      const radians = (angle * Math.PI) / 180
      const z = -depth * Math.min(t, 1)
      const scale = perspective / (perspective - (z + (coverWidth / 2) * Math.sin(radians)))
      const reach = (coverWidth / 2) * Math.cos(radians)
      const strip = SwiperComponent.coverflowFewStep(room, side < 0 ? left : right, max, coverWidth, maxAngle)
      const centre = (coverWidth / 2 + t * strip) / scale - reach
      slide.style.transform = `perspective(${perspective}px) translateX(${side * centre}px) translateZ(${z}px) rotateY(${-side * angle}deg) scale(${this.coverflowSideScale(t)})`
      slide.style.opacity = String(offset < -left ? offset + left + 1 : offset > right ? right + 1 - offset : 1)
      slide.style.zIndex = String(1000 - Math.round(t * 10))
      const place = t < 0.5 ? 'c' : side < 0 ? 'l' : 'r'
      if (slide.dataset['place'] !== place) slide.dataset['place'] = place
    }
  }

  protected ringDown(event: PointerEvent): void {
    // (a second finger belongs to the two-finger swipe of the whole display, not to the covers)
    if (!event.isPrimary) return
    if (this.ringAnimation !== undefined) {
      cancelAnimationFrame(this.ringAnimation)
      this.ringAnimation = undefined
    }
    this.ringDrag = { x: event.clientX, pos: this.ringPos, moved: false, samples: [{ x: event.clientX, t: performance.now() }] }
  }

  protected ringMoved(event: PointerEvent): void {
    const drag = this.ringDrag
    if (!drag || !event.isPrimary) return
    const dx = event.clientX - drag.x
    if (!drag.moved && Math.abs(dx) > 8) {
      drag.moved = true
      // (the finger stays with the cover whatever it moves over)
      ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
    }
    if (!drag.moved) return
    drag.samples.push({ x: event.clientX, t: performance.now() })
    if (drag.samples.length > 6) drag.samples.shift()
    this.setRingPos(drag.pos - dx / SwiperComponent.RING_PIXELS_PER_COVER)
  }

  protected ringUp(): void {
    const drag = this.ringDrag
    this.ringDrag = undefined
    if (!drag) return
    if (!drag.moved) {
      // (a tap that stopped the gliding covers between two: the nearer one comes to the middle - a tap on a cover moves on from there)
      if (this.ringPos !== Math.round(this.ringPos)) this.ringMove(Math.round(this.ringPos), 200)
      return
    }
    // (the click that follows the release is not a tap)
    this.ringIgnoreClick = true
    setTimeout(() => (this.ringIgnoreClick = false), 0)
    // the speed of the last moments carries it on a little: a quick flick goes on by a cover or two
    const first = drag.samples[0]
    const last = drag.samples[drag.samples.length - 1]
    const seconds = Math.max((last.t - first.t) / 1000, 0.016)
    const speed = -(last.x - first.x) / seconds / SwiperComponent.RING_PIXELS_PER_COVER // covers per second
    const target = Math.round(this.ringPos + Math.max(-4, Math.min(4, speed * 0.2)))
    this.ringMove(target, Math.min(700, 250 + 110 * Math.abs(target - this.ringPos)))
  }

  // A tap: a side cover comes to the middle, the one in the middle opens. Found by place, not by the browser's target - the
  // tilted covers overlap and the browser hands the tap to the wrong one (as in the row).
  protected ringClicked(event: MouseEvent): void {
    if (this.ringIgnoreClick) return
    const row = this.ringRow()?.nativeElement as HTMLElement | undefined
    if (!row) return
    const hits = (Array.from(row.querySelectorAll<HTMLElement>('.cf-slide')) as HTMLElement[])
      .filter((slide) => slide.style.visibility !== 'hidden' && Number(slide.style.opacity) > 0.3)
      .map((slide) => ({ slide, i: Number(slide.dataset['i']) }))
      .sort((a, b) => Math.abs(a.i - this.ringPos) - Math.abs(b.i - this.ringPos))
    for (const { slide, i } of hits) {
      const rect = slide.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) continue
      if (Math.abs(i - this.ringPos) > 0.3) {
        this.ringMove(i, 300)
        return
      }
      const n = this.data().length
      const item = this.data()[((i % n) + n) % n]
      if (item) {
        this.coverFlip.capture(slide)
        this.elementClicked.emit(item)
      }
      return
    }
  }

  // The pictures are only fetched for covers that are (nearly) in view. A podcast has hundreds
  // of episodes, and requesting all of their pictures at once would take minutes.
  private coverObserver: MutationObserver | undefined
  private observedContainer: HTMLElement | undefined

  private watchCoverSources(container: HTMLElement | undefined): void {
    if (!container || this.observedContainer === container) {
      return
    }
    this.coverObserver?.disconnect()
    this.observedContainer = container
    // The picture addresses arrive a moment after the slides exist.
    this.coverObserver = new MutationObserver(() => this.applyCoverflow())
    this.coverObserver.observe(container, { subtree: true, attributes: true, attributeFilter: ['data-src'] })
  }

  private loadNearCovers(swiper: Swiper, radius: number | undefined): void {
    const slides = Array.from(swiper.slides) as (HTMLElement & { progress: number })[]
    const measured = slides.filter((slide) => typeof slide.progress === 'number')
    const wanted = radius === undefined ? slides : measured.filter((slide) => Math.abs(slide.progress) <= radius)
    // The cover in the middle first, then outwards - that is the order the browser asks for them.
    if (radius !== undefined) {
      wanted.sort((a, b) => Math.abs(a.progress) - Math.abs(b.progress))
    }
    for (const slide of wanted) {
      const img = slide.querySelector('img')
      const source = img?.dataset['src']
      if (img && source && !img.getAttribute('src')) {
        img.setAttribute('src', source)
      }
    }
    if (radius !== undefined) {
      // Pictures the user has scrolled far away from and that are still loading are not needed
      // any more: giving up on them frees the connection (and the server) for the new position.
      for (const slide of measured) {
        if (Math.abs(slide.progress) > radius + 4) {
          const img = slide.querySelector('img')
          if (img?.getAttribute('src') && !img.complete) {
            img.removeAttribute('src')
          }
        }
      }
    }
  }

  // Index of the entry the list stands on (remembered when the page is left or the folder level changes).
  private currentPosition(): number {
    if (this.kmStage()) return this.stageIndex()
    if (this.ring()) return this.ringIndex()
    return this.swiper()?.activeIndex ?? 0
  }

  // --- km "Bühne" ---------------------------------------------------------------------------------------------
  private stageClamp(index: number, count: number): number {
    return Math.max(0, Math.min(index, count - 1))
  }

  // Brings entry i to the middle (reads its name aloud if that is switched on) and renders further ahead if needed.
  private stageGo(index: number): void {
    const data = this.shownData()
    if (data.length === 0) return
    const before = this.stageClamp(this.stageIndex(), data.length)
    const c = this.stageClamp(index, data.length)
    this.stageIndex.set(c)
    this.cachedSwiperPosition = c
    this.preloadCoversNear(c)
    this.maybeGrow()
    if (c !== before && this.kmTheme.stageAutoRead()) {
      this.readText(data[c].name)
    }
  }

  // Dragging: the whole stage follows the finger; on release it moves by one cover per 180 px.
  protected stageDown(event: PointerEvent): void {
    this.stagePointerX = event.clientX
    this.stageDragged = false
  }

  protected stageMove(event: PointerEvent): void {
    if (this.stagePointerX === undefined) return
    const dx = event.clientX - this.stagePointerX
    if (Math.abs(dx) > 8) this.stageDragged = true
    if (this.stageDragged) this.stageDragDx.set(dx)
  }

  protected stageUp(): void {
    if (this.stagePointerX === undefined) return
    this.stagePointerX = undefined
    const dx = this.stageDragDx()
    this.stageDragDx.set(0)
    if (this.stageDragged) {
      this.stageGo(this.stageIndex() - Math.round(dx / SwiperComponent.STAGE_PIXELS_PER_COVER))
      // the click that follows the release is not a tap
      setTimeout(() => (this.stageDragged = false), 0)
    }
  }

  protected stageBarDown(event: PointerEvent): void {
    this.stageBarFrom = this.stageIndex()
    ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
    this.stageBarAt(event)
  }

  protected stageBarMove(event: PointerEvent): void {
    if (this.stageBarFrom !== undefined) this.stageBarAt(event)
  }

  protected stageBarUp(): void {
    if (this.stageBarFrom === undefined) return
    const to = this.stageIndex()
    // (back to where it started for a moment: stageGo then reads the name of the new one, as after a swipe)
    this.stageIndex.set(this.stageBarFrom)
    this.stageBarFrom = undefined
    this.stageGo(to)
  }

  private stageBarAt(event: PointerEvent): void {
    const el = event.currentTarget as HTMLElement | null
    const bar = this.stageBar()
    const total = this.data()?.length ?? 0
    if (!el || !bar || total < 2) return
    const r = el.getBoundingClientRect()
    const f = ((event.clientX - r.left) / Math.max(1, r.width) - bar.w / 2) / Math.max(0.01, 1 - bar.w)
    const target = Math.round(Math.max(0, Math.min(1, f)) * (total - 1))
    // (a long list is rendered bit by bit: a place beyond the rendered part has it rendered up to there first - else
    // the end of a list of 300 stood at the 45th entry)
    if (target >= this.shownData().length) this.renderableLimit.set(Math.min(total, Math.max(this.renderableLimit(), target + 12)))
    const c = this.stageClamp(target, this.shownData().length)
    this.stageIndex.set(c)
    this.cachedSwiperPosition = c
    this.preloadCoversNear(c)
    this.maybeGrow()
  }

  // The cover in the middle opens, a side cover comes to the middle.
  protected kmStageTap(index: number, item: SwiperData<T>): void {
    if (this.stageDragged) return
    if (index === this.stageClamp(this.stageIndex(), this.shownData().length)) {
      this.elementClicked.emit(item)
    } else {
      this.stageGo(index)
    }
  }

  protected readText(text: string): void {
    this.playerService.sayText(text)
    // km themes: the name bar lights up while it is read (the box gives no end signal: about as long as a name takes)
    this.speakingName.set(text)
    clearTimeout(this.speakingTimer)
    this.speakingTimer = setTimeout(() => this.speakingName.set(undefined), 1800)
  }

  // A cover that does not load counts as missing (km themes: their mascot, the other themes: the card with the name)
  protected onCoverError(src: string | null | undefined): void {
    if (src) this.missingCovers.update((set) => new Set(set).add(src))
  }

  // The other themes show a card with the folder's name in its colour when there is no picture - the default
  // picture ("nocover") or one that does not load. (The picture's address arrives at once; null: not known yet.)
  // (the colours of the card: one per folder name, see no-cover.ts)
  protected readonly noCoverStyle = noCoverStyle

  protected noCover(src: string | null | undefined): boolean {
    if (this.km()) return false
    return typeof src === 'string' && (src === '' || src.includes('nocover') || this.missingCovers().has(src))
  }

  protected coverMissing(src: string | null | undefined): boolean {
    return !src || src.includes('nocover') || this.missingCovers().has(src)
  }

  // Tapping a tilted side cover brings it to the center; only the centered one opens.
  // The browser hands taps on the overlapping, strongly tilted covers to the wrong
  // element, so the tapped slide is found by position instead: covers nearer to the
  // center are on top of the further ones, so they are checked first.
  protected slideClicked(event: MouseEvent): void {
    const swiper = this.swiperContainer()?.nativeElement?.swiper as Swiper | undefined
    if (!swiper) {
      return
    }
    const current = swiper.activeIndex
    const byDistance = (Array.from(swiper.slides) as HTMLElement[])
      .map((slide, index) => ({ slide, index }))
      .sort((a, b) => Math.abs(a.index - current) - Math.abs(b.index - current))
    for (const { slide, index } of byDistance) {
      const rect = slide.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
        continue
      }
      if (index !== current) {
        swiper.slideTo(index, 300)
        return
      }
      const item = (this.shownData() ?? [])[index]
      if (item) {
        this.coverFlip.capture(slide)
        this.elementClicked.emit(item)
      }
      return
    }
  }
}
