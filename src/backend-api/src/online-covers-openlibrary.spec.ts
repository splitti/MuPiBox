import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { fetchCoverImage, searchOpenLibrary } from './online-covers'

// Open Library in the cover choice of the app: the search and the download of a picture that lies at the Internet Archive.

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } })
const picture = () => new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } })

describe('searchOpenLibrary', () => {
  it('leaves the disc number out of the term, lists books with a cover once, with a small and a large picture', async () => {
    const asked: string[] = []
    globalThis.fetch = (async (url: string | URL) => {
      asked.push(String(url))
      return json({
        docs: [
          { title: 'Den hemliga koden', author_name: ['Någon', 'En till'], cover_i: 42 },
          { title: 'Den hemliga koden', author_name: ['Någon'], cover_i: 43 }, // (the same book again)
          { title: 'Utan bild', author_name: ['X'] },
          { title: 'Annan bok', cover_i: 7 },
        ],
      })
    }) as typeof fetch
    const found = await searchOpenLibrary('Den hemliga koden CD 1', 10)
    assert.match(asked[0], /^https:\/\/openlibrary\.org\/search\.json\?/)
    assert.equal(new URL(asked[0]).searchParams.get('q'), 'Den hemliga koden')
    assert.deepEqual(
      found.map((c) => [c.source, c.title, c.artist]),
      [
        ['openlibrary', 'Den hemliga koden', 'Någon'],
        ['openlibrary', 'Annan bok', ''],
      ],
    )
    assert.equal(found[0].imageUrl, 'https://covers.openlibrary.org/b/id/42-L.jpg?default=false')
    assert.equal(found[0].thumbUrl, 'https://covers.openlibrary.org/b/id/42-M.jpg?default=false')
  })

  it('asks nothing for a term that is only a disc number; a failing service is an error (the other services still answer)', async () => {
    let calls = 0
    globalThis.fetch = (async () => {
      calls++
      return new Response('', { status: 503 })
    }) as typeof fetch
    assert.deepEqual(await searchOpenLibrary('CD 2'), [])
    assert.equal(calls, 0)
    await assert.rejects(searchOpenLibrary('Pippi'), /Open Library 503/)
  })
})

describe('fetchCoverImage for Open Library', () => {
  it('follows the way of covers.openlibrary.org over archive.org to the picture', async () => {
    const asked: string[] = []
    globalThis.fetch = (async (url: string | URL) => {
      asked.push(String(url))
      const u = String(url)
      if (u.startsWith('https://covers.openlibrary.org/')) return redirect('https://archive.org/download/l_covers_0011/x.zip/0011452342-L.jpg')
      if (u.startsWith('https://archive.org/')) return redirect('https://ia600505.us.archive.org/view_archive.php?file=0011452342-L.jpg')
      return picture()
    }) as typeof fetch
    const bytes = await fetchCoverImage('https://covers.openlibrary.org/b/id/11452342-L.jpg?default=false')
    assert.equal(bytes.length, 7)
    assert.equal(asked.length, 3)
  })

  it('does not follow a redirect to another server, nor too many, nor an address of another host', async () => {
    globalThis.fetch = (async () => redirect('https://evil.example/x.jpg')) as typeof fetch
    await assert.rejects(fetchCoverImage('https://covers.openlibrary.org/b/id/1-L.jpg'), /bad_address/)
    globalThis.fetch = (async () => redirect('https://archive.org/again')) as typeof fetch
    await assert.rejects(fetchCoverImage('https://covers.openlibrary.org/b/id/1-L.jpg'), /bad_address/)
    let called = false
    globalThis.fetch = (async () => {
      called = true
      return picture()
    }) as typeof fetch
    for (const bad of ['http://covers.openlibrary.org/b/id/1-L.jpg', 'https://evil.example/x.jpg', 'https://covers.openlibrary.org.evil.example/x.jpg', 'https://user@archive.org/x']) {
      await assert.rejects(fetchCoverImage(bad), /bad_address/, bad)
    }
    assert.equal(called, false)
  })

  it('still takes a picture of iTunes straight, and a redirect from there to a stranger is refused', async () => {
    globalThis.fetch = (async () => picture()) as typeof fetch
    assert.equal((await fetchCoverImage('https://is1-ssl.mzstatic.com/image/thumb/x/1000x1000bb.jpg')).length, 7)
    globalThis.fetch = (async () => redirect('https://evil.example/x.jpg')) as typeof fetch
    await assert.rejects(fetchCoverImage('https://is1-ssl.mzstatic.com/image/thumb/x/1000x1000bb.jpg'), /bad_address/)
  })
})
