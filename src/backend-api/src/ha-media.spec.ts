import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { describe, it } from 'node:test'
import { ClassicHAMedia, savedMedia } from './ha/ha-media'

describe('Classic secure media catalog', () => {
  it('only exposes opaque current entries and rechecks deleted/symlinked local targets', async () => {
    const dir=await mkdtemp(path.join(os.tmpdir(),'classic-ha-media-'))
    try {
      const root=path.join(dir,'media'), active=path.join(dir,'data.json')
      await mkdir(path.join(root,'audiobook','Artist','Album'),{recursive:true})
      await writeFile(path.join(root,'audiobook','Artist','Album','track.mp3'),'')
      await mkdir(path.join(dir,'outside')); await writeFile(path.join(dir,'outside','secret.mp3'),'')
      await symlink(path.join(dir,'outside'),path.join(root,'audiobook','outside'))
      await writeFile(active,JSON.stringify([{type:'spotify',id:'1234567890abcdefghij',artist:'Singer',title:'Saved',category:'music'},{type:'spotify',artistid:'artist',artist:'Only artist',title:'Browse only'},{type:'tidal',id:'123',artist:'T',title:'Disabled',tidalKind:'album'}]))
      const media=new ClassicHAMedia(root,active,()=>({tidal:{enabled:false},spotify:{refreshToken:'private-refresh-token'}}))
      const page=await media.browse('root',0);assert.ok(page);assert.equal(page.items.length,2)
      assert.ok(page.items.every(i=>/^[a-f0-9]{64}$/.test(i.id)))
      const json=JSON.stringify(page);assert.ok(!json.includes('track.mp3')&&!json.includes('secret.mp3')&&!json.includes('1234567890abcdefghij')&&!json.includes('command'))
      const album=page.items.find(i=>i.provider==='local-library')!, saved=page.items.find(i=>i.provider==='spotify')!
      assert.match((await media.playTarget('root',album.id))!, /tile=lib%3Aaudiobook%2FArtist%2FAlbum/)
      assert.match((await media.playTarget('root',saved.id))!, /tile=artist%3Amusic%3ASinger/)
      await writeFile(active,'[]'); assert.equal(await media.playTarget('root',saved.id),null)
      await rm(path.join(root,'audiobook','Artist','Album'),{recursive:true});await symlink(path.join(dir,'outside'),path.join(root,'audiobook','Artist','Album'))
      assert.equal(await media.playTarget('root',album.id),null)
      assert.equal(await media.playTarget('root','../etc'),null)
      const status=await media.providerStatus();assert.equal(status.spotify.state,'configured');assert.equal(status.tidal.state,'disabled');assert.ok(!JSON.stringify(status).includes('private-refresh-token'))
    } finally { await rm(dir,{recursive:true,force:true}) }
  })
  it('paginates without disclosing paths or arbitrary provider commands', async()=>{
    const dir=await mkdtemp(path.join(os.tmpdir(),'classic-ha-media-page-'))
    try {
      const active=path.join(dir,'data.json')
      await writeFile(active,JSON.stringify(Array.from({length:51},(_,i)=>({type:'spotify',id:`1234567890${String(i).padStart(3,'0')}`,artist:'A',title:`Album ${i}`,category:'music'}))))
      const media=new ClassicHAMedia(path.join(dir,'none'),active,()=>({}))
      const first=await media.browse('root',0), next=await media.browse('root',50)
      assert.equal(first?.items.length,50);assert.equal(first?.next_offset,50);assert.equal(next?.items.length,1);assert.equal(next?.next_offset,null)
      assert.equal(savedMedia({type:'spotify',id:'../../evil',artist:'A',title:'X'},{}),null)
      assert.equal(savedMedia({type:'radio',id:'http://localhost:5005',artist:'A',title:'X'},{}),null)
      assert.equal(savedMedia({type:'tidal',id:'123',artist:'A',title:'X',tidalKind:'artist'},{tidal:{enabled:true}}),null)
    } finally {await rm(dir,{recursive:true,force:true})}
  })
})
