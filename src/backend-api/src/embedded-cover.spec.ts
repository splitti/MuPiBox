import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readEmbeddedPicture } from './embedded-cover'

// A file in memory, read like the server reads it (an inclusive range, short at the end)
const reader = (file: Buffer) => async (start: number, end: number) => file.subarray(start, Math.min(end + 1, file.length))

const u32be = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
const u32le = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}

// the picture block of FLAC
const pictureBlock = (type: number, mime: string, data: Buffer) =>
  Buffer.concat([u32be(type), u32be(mime.length), Buffer.from(mime), u32be(0), Buffer.alloc(16), u32be(data.length), data])

// a comment header of Opus ("OpusTags") or Vorbis, with the comments "KEY=value"
const commentHeader = (kind: 'opus' | 'vorbis', comments: Buffer[]) =>
  Buffer.concat([
    kind === 'opus' ? Buffer.from('OpusTags') : Buffer.concat([Buffer.from([3]), Buffer.from('vorbis')]),
    u32le(5),
    Buffer.from('tests'),
    u32le(comments.length),
    ...comments.map((c) => Buffer.concat([u32le(c.length), c])),
    ...(kind === 'vorbis' ? [Buffer.from([1])] : []),
  ])

const picture = (type: number, mime: string, data: Buffer) => Buffer.from(`METADATA_BLOCK_PICTURE=${pictureBlock(type, mime, data).toString('base64')}`)

// Ogg pages: the packets one after the other, in segments of 255 bytes, at most 255 segments to a page
function ogg(packets: Buffer[]): Buffer {
  const pages: Buffer[] = []
  let segments: number[] = []
  let body: Buffer[] = []
  let sequence = 0
  const flush = () => {
    if (segments.length === 0) return
    const head = Buffer.alloc(27)
    head.write('OggS', 0, 'latin1')
    head.writeUInt32LE(1, 14) // serial
    head.writeUInt32LE(sequence++, 18)
    head[26] = segments.length
    pages.push(head, Buffer.from(segments), ...body)
    segments = []
    body = []
  }
  for (const packet of packets) {
    let at = 0
    for (;;) {
      const length = Math.min(255, packet.length - at)
      if (segments.length === 255) flush()
      segments.push(length)
      body.push(packet.subarray(at, at + length))
      at += length
      if (length < 255) break
    }
    // (the first packet - the header of the stream - stands on a page of its own, as in a real file)
    if (sequence === 0) flush()
  }
  flush()
  return Buffer.concat(pages)
}

const head = Buffer.concat([Buffer.from('OpusHead'), Buffer.from([1, 2, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0])])
const jpeg = (size: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size - 4, 7)])

describe('the picture of an Ogg file (Opus, Vorbis)', () => {
  it('reads a cover that is longer than one page', async () => {
    const cover = jpeg(150_000)
    const file = ogg([head, commentHeader('opus', [Buffer.from('TITLE=Lied'), picture(3, 'image/jpeg', cover)]), Buffer.alloc(300, 1)])
    const found = await readEmbeddedPicture(reader(file))
    assert.ok(found)
    assert.equal(found.mime, 'image/jpeg')
    assert.equal(found.data.length, cover.length)
    assert.ok(found.data.equals(cover))
  })

  it('reads a small cover, a PNG too', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(100, 3)])
    const found = await readEmbeddedPicture(reader(ogg([head, commentHeader('opus', [picture(3, 'image/png', png)]), Buffer.alloc(10)])))
    assert.equal(found?.mime, 'image/png')
    assert.ok(found?.data.equals(png))
  })

  it('takes the front cover before another picture', async () => {
    const back = jpeg(500)
    const front = jpeg(900)
    const file = ogg([head, commentHeader('opus', [picture(4, 'image/jpeg', back), picture(3, 'image/jpeg', front)]), Buffer.alloc(10)])
    assert.equal((await readEmbeddedPicture(reader(file)))?.data.length, 900)
    const only = ogg([head, commentHeader('opus', [picture(0, 'image/jpeg', back)]), Buffer.alloc(10)])
    assert.equal((await readEmbeddedPicture(reader(only)))?.data.length, 500)
  })

  it('reads Ogg Vorbis as well', async () => {
    const vorbisHead = Buffer.concat([Buffer.from([1]), Buffer.from('vorbis'), Buffer.alloc(23)])
    const cover = jpeg(70_000)
    const file = ogg([vorbisHead, commentHeader('vorbis', [picture(3, 'image/jpeg', cover)]), Buffer.alloc(10)])
    assert.ok((await readEmbeddedPicture(reader(file)))?.data.equals(cover))
  })

  it('no picture, no Ogg, damaged: nothing', async () => {
    assert.equal(await readEmbeddedPicture(reader(ogg([head, commentHeader('opus', [Buffer.from('TITLE=Lied')]), Buffer.alloc(10)]))), undefined)
    assert.equal(await readEmbeddedPicture(reader(Buffer.from('not an audio file at all, only some text'))), undefined)
    const whole = ogg([head, commentHeader('opus', [picture(3, 'image/jpeg', jpeg(100_000))]), Buffer.alloc(10)])
    assert.equal(await readEmbeddedPicture(reader(whole.subarray(0, 40_000))), undefined)
    const bad = Buffer.from(commentHeader('opus', [Buffer.from('METADATA_BLOCK_PICTURE=%%%%')]))
    assert.equal(await readEmbeddedPicture(reader(ogg([head, bad, Buffer.alloc(10)]))), undefined)
  })
})
