import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { tileKeyOfRow, tileParam, heardParam } from '../app-api/tile-key'
import { heardKeyOf } from '../heard'
import { spotifyLoginAge } from '../app-api/spotify-auth-age'
import { jellyfinSettings, signedIn as jellyfinSignedIn } from '../jellyfin/settings'
import { audibleSettings, signedIn as audibleSignedIn } from '../audible/settings'

export const HA_PROVIDER_NAMES = ['spotify', 'tidal', 'jellyfin', 'audible'] as const
const CATEGORIES = ['audiobook', 'music', 'other']
const AUDIO = /\.(mp3|flac|wav|wma|ogg|m4a)$/i
const safePart = (s: string) => !!s && !s.startsWith('.') && !/[:%?#\\/\r\n\x00]/.test(s)
export const validMediaId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)
const idOf = (...parts: string[]) => createHash('sha256').update(parts.join('\0')).digest('hex')
const str = (v: unknown) => typeof v === 'string' ? v : ''
const enc = encodeURIComponent

export interface HAMediaItem { id: string; title: string; provider: string; kind: 'album' | 'track' | 'directory'; can_play: boolean; can_expand: boolean }
type Entry = HAMediaItem & { command: string; local?: string }
interface ProviderStatus { state: 'connected' | 'configured' | 'disabled' | 'not_configured' | 'unavailable'; enabled?: boolean; configured?: boolean; connected?: boolean; active?: boolean }
const state = (enabled: boolean, configured: boolean, connected?: boolean): ProviderStatus => ({enabled, configured, ...(connected === undefined ? {} : {connected}), state: !enabled ? 'disabled' : connected === true ? 'connected' : configured ? 'configured' : 'not_configured'})

// Only directly playable entries that the active profile actually contains.
// The client never supplies provider URLs, paths, account credentials or tile keys.
export function savedMedia(row: Record<string, unknown>, cfg: Record<string, unknown>): Entry | null {
  if (row.isResume === true || row.category === 'resume') return null
  const type = str(row.type), id = str(row.id), title = str(row.title) || str(row.artist)
  const tile = tileKeyOfRow(row)
  if (!title || title.length > 1024 || !tile) return null
  let command = '', identity = '', kind: HAMediaItem['kind'] = 'album'
  if (type === 'spotify') {
    const pair = row.playlistid ? ['playlist', str(row.playlistid)] : row.id ? ['album', id] : row.showid ? ['episode', str(row.showid)] : row.audiobookid ? ['show', str(row.audiobookid)] : []
    if (!pair.length || !/^[A-Za-z0-9]{10,40}$/.test(pair[1])) return null
    identity = pair.join(':'); kind = pair[0] === 'episode' ? 'track' : 'album'
    command = `spotify/now/spotify:${identity}:0:0`
  } else if (type === 'tidal') {
    if ((cfg.tidal as {enabled?: unknown} | undefined)?.enabled !== true || row.tidalKind === 'artist' || !/^[A-Za-z0-9-]{1,64}$/.test(id)) return null
    const k = row.tidalKind === 'playlist' ? 'playlist' : 'album'
    if (k === 'album' && !/^\d{1,15}$/.test(id)) return null
    identity = `${k}:${id}`; command = `musicsearch/tidal/${identity}`
  } else if (type === 'jellyfin') {
    const s = jellyfinSettings(cfg), k = str(row.jellyfinKind) || 'album'
    if (!s.enabled || !jellyfinSignedIn(s) || !['album','playlist','book'].includes(k) || !/^[0-9a-f]{32}$/i.test(id)) return null
    identity = `${k}:${id}`; command = `musicsearch/jellyfin/${identity}`
  } else if (type === 'audible') {
    const s = audibleSettings(cfg)
    if (!s.enabled || !audibleSignedIn(s) || row.audibleKind === 'series' || !/^[A-Z0-9]{10}$/.test(id)) return null
    identity = `book:${id}`; command = `musicsearch/audible/${identity}`
  } else return null
  // Distinguish the same media in different tiles, preserving the box's own tile accounting.
  return {id:idOf('saved',type,identity,tile),title,provider:type,kind,can_play:true,can_expand:false,command:`${command}?origin=ha${tileParam(tile)}${heardParam(heardKeyOf(row))}`}
}

export class ClassicHAMedia {
  private localCache?: { at: number; items: Entry[] }
  private scan?: Promise<Entry[]>
  private statusCache?: { at: number; data: Record<string,ProviderStatus> }
  private statusRequest?: Promise<Record<string,ProviderStatus>>
  constructor(private readonly root: string, private readonly activeData: string, private readonly config: () => Record<string,unknown> | undefined) {}

  private async scanLocal(): Promise<Entry[]> {
    const items: Entry[] = []
    let visited = 0
    const visit = async (relative: string, depth: number): Promise<void> => {
      if (++visited > 10000 || depth > 16) throw new Error('Local catalog exceeds scan boundary')
      const absolute = path.join(this.root, relative)
      const stat = await fs.lstat(absolute).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e })
      if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) return
      const list = await fs.readdir(absolute, {withFileTypes:true})
      const parts = relative.split('/')
      if (parts.length >= 2 && relative.length <= 390 && !list.some((f)=>f.isSymbolicLink()&&AUDIO.test(f.name)) && list.some((f) => f.isFile() && safePart(f.name) && AUDIO.test(f.name))) {
        const tile = `lib:${relative}`
        items.push({id:idOf('local',relative), title:parts.slice(1).join(' / '), provider:'local-library',kind:'album',can_play:true,can_expand:false,local:relative,command:`musicsearch/library/album/${parts.map(enc).join(':')}?origin=ha${tileParam(tile)}${heardParam(tile)}`})
      }
      for (const entry of list) if (entry.isDirectory() && safePart(entry.name)) await visit(`${relative}/${entry.name}`,depth+1)
    }
    for (const category of CATEGORIES) await visit(category,0)
    return items
  }
  private async local(): Promise<Entry[]> {
    if (this.localCache && Date.now()-this.localCache.at < 30000) return this.localCache.items
    this.scan ??= this.scanLocal().then((items) => { this.localCache={at:Date.now(),items}; return items }).finally(() => { this.scan=undefined })
    return this.scan
  }
  async refreshLocal(): Promise<void> {
    if (this.scan) await this.scan.catch(() => undefined)
    this.localCache = undefined
    await this.local()
  }
  private async catalog(): Promise<Entry[]> {
    const cfg=this.config(); if (!cfg) throw new Error('Configuration unavailable')
    const local=await this.local()
    let data: unknown=[]
    try {
      const st=await fs.stat(this.activeData); if (st.size>8*1024*1024) throw new Error('Active catalog too large')
      data=JSON.parse(await fs.readFile(this.activeData,'utf8'))
    } catch (e) { if ((e as NodeJS.ErrnoException).code!=='ENOENT') throw e }
    if (!Array.isArray(data)) throw new Error('Invalid active catalog')
    const result=new Map(local.map((item)=>[item.id,item]))
    for (const row of data) if (row && typeof row==='object' && !Array.isArray(row)) { const item=savedMedia(row,cfg); if (item) result.set(item.id,item) }
    return [...result.values()].sort((a,b)=>a.provider.localeCompare(b.provider)||a.title.localeCompare(b.title,undefined,{numeric:true,sensitivity:'base'})||a.id.localeCompare(b.id))
  }
  async browse(parent: string, offset: number): Promise<{items: HAMediaItem[]; next_offset: number | null} | null> {
    if (parent!=='root') return null
    const all=await this.catalog(), end=Math.min(offset+50,all.length)
    return {items:all.slice(offset,end).map(({command: _command,local: _local,...item})=>item),next_offset:end<all.length?end:null}
  }
  async playTarget(parent: string,id: string): Promise<string | null> {
    if (parent!=='root') return null
    // Always resolve against the active profile again; no stale remote targets.
    const item=(await this.catalog()).find((x)=>x.id===id)
    if (!item) return null
    if (item.local) {
      // Do not follow symlinks or play a stale/deleted album after a browse.
      let absolute=this.root
      for (const part of item.local.split('/')) {
        if (!safePart(part)) return null
        absolute=path.join(absolute,part)
        const st=await fs.lstat(absolute).catch(()=>null)
        if (!st?.isDirectory() || st.isSymbolicLink()) return null
      }
      const files=await fs.readdir(absolute,{withFileTypes:true})
      if (files.some((f)=>f.isSymbolicLink()&&AUDIO.test(f.name)) || !files.some((f)=>f.isFile()&&safePart(f.name)&&AUDIO.test(f.name))) return null
    }
    return item.command
  }
  async providerStatus(): Promise<Record<string,ProviderStatus>> {
    if (this.statusCache && Date.now()-this.statusCache.at<30000) return this.statusCache.data
    this.statusRequest ??= this.readStatus().then((data)=>{this.statusCache={at:Date.now(),data};return data}).finally(()=>{this.statusRequest=undefined})
    return this.statusRequest
  }
  private async readStatus(): Promise<Record<string,ProviderStatus>> {
    const cfg=this.config(); if (!cfg) throw new Error('Configuration unavailable')
    const sp=(cfg.spotify??{}) as Record<string,unknown>, configured=!!str(sp.refreshToken)
    const age=await spotifyLoginAge(cfg).catch(()=>null)
    const spotify=state(true,configured)
    if (configured && age?.invalid) spotify.state='unavailable'
    const jf=jellyfinSettings(cfg), au=audibleSettings(cfg)
    const tidalEnabled=(cfg.tidal as {enabled?:unknown}|undefined)?.enabled===true
    let tidal=state(tidalEnabled,false)
    if (tidalEnabled) {
      try {
        const r=await fetch('http://127.0.0.1:5011/status',{signal:AbortSignal.timeout(3000),redirect:'error'})
        if (!r.ok) throw new Error('unavailable')
        const raw=await r.json() as {logged_in?:unknown}
        if (typeof raw.logged_in!=='boolean') throw new Error('invalid status')
        tidal=state(true,raw.logged_in,raw.logged_in)
      } catch { tidal={enabled:true,state:'unavailable'} }
    }
    // Configuration is not proof of connectivity. Do not invent a connected state.
    return {spotify,tidal,jellyfin:state(jf.enabled,jellyfinSignedIn(jf)),audible:state(au.enabled,audibleSignedIn(au))}
  }
}
