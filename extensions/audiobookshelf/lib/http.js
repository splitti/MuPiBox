const http = require('node:http')
const https = require('node:https')

const MAX_BODY = 4 * 1024 * 1024

const CERT_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_UNTRUSTED',
  'CERT_REJECTED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'HOSTNAME_MISMATCH',
])

function classify(error) {
  const code = String(error?.code ?? '')
  if (CERT_CODES.has(code) || /certificate/i.test(String(error?.message ?? ''))) return 'cert'
  return 'unreachable'
}

function failure(kind, message, code) {
  const error = new Error(message)
  error.kind = kind
  if (code) error.code = code
  return error
}

/**
 * request(url, { method, headers, body, timeoutMs, allowSelfSigned, maxBytes }) -> { status, headers, text, bytes, json() }
 * `body`: an object is sent as JSON, a string as it is. `bytes`: the answer as it came (a picture, for one).
 */
function request(url, options = {}) {
  let target
  try {
    target = new URL(url)
  } catch {
    return Promise.reject(failure('bad-url', 'not an address'))
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:')
    return Promise.reject(failure('bad-url', 'not an http(s) address'))
  const lib = target.protocol === 'https:' ? https : http
  const headers = { Accept: 'application/json', 'User-Agent': 'MuPiBox-Audiobookshelf', ...(options.headers ?? {}) }
  let payload
  if (options.body !== undefined) {
    payload = typeof options.body === 'string' ? options.body : JSON.stringify(options.body)
    if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type'))
      headers['Content-Type'] = 'application/json'
    headers['Content-Length'] = Buffer.byteLength(payload)
  }
  const timeoutMs = options.timeoutMs ?? 10000
  const maxBytes = options.maxBytes ?? MAX_BODY
  return new Promise((resolve, reject) => {
    const req = lib.request(
      target,
      {
        method: options.method ?? 'GET',
        headers,
        ...(target.protocol === 'https:' ? { rejectUnauthorized: options.allowSelfSigned !== true } : {}),
      },
      (res) => {
        const chunks = []
        let size = 0
        res.on('data', (chunk) => {
          size += chunk.length
          if (size > maxBytes) {
            req.destroy(failure('unreachable', 'answer too large'))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          const bytes = Buffer.concat(chunks)
          const text = bytes.toString('utf8')
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            bytes,
            json: () => {
              try {
                return JSON.parse(text)
              } catch {
                return null
              }
            },
          })
        })
        res.on('error', (error) => reject(failure(classify(error), error.message, error.code)))
      },
    )
    req.setTimeout(timeoutMs, () => req.destroy(failure('unreachable', 'timeout', 'ETIMEDOUT')))
    req.on('error', (error) => reject(error.kind ? error : failure(classify(error), error.message, error.code)))
    if (payload !== undefined) req.write(payload)
    req.end()
  })
}

/**
 * open(url, { headers, timeoutMs, allowSelfSigned }) -> the answer as it streams (http.IncomingMessage), for an audio file passed
 * on as it comes. `timeoutMs`: until the answer starts and between two pieces of it. `abort()` on the answer ends the request.
 */
function open(url, options = {}) {
  let target
  try {
    target = new URL(url)
  } catch {
    return Promise.reject(failure('bad-url', 'not an address'))
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:')
    return Promise.reject(failure('bad-url', 'not an http(s) address'))
  const lib = target.protocol === 'https:' ? https : http
  const headers = { 'User-Agent': 'MuPiBox-Audiobookshelf', ...(options.headers ?? {}) }
  return new Promise((resolve, reject) => {
    const req = lib.request(
      target,
      {
        method: 'GET',
        headers,
        ...(target.protocol === 'https:' ? { rejectUnauthorized: options.allowSelfSigned !== true } : {}),
      },
      (res) => {
        // (no time limit once it streams: a paused player stops reading for as long as it is paused)
        req.setTimeout(0)
        res.abort = () => req.destroy()
        resolve(res)
      },
    )
    req.setTimeout(options.timeoutMs ?? 20000, () => req.destroy(failure('unreachable', 'timeout', 'ETIMEDOUT')))
    req.on('error', (error) => reject(error.kind ? error : failure(classify(error), error.message, error.code)))
    req.end()
  })
}

/** The cookies a response sets, as "name=value" pairs (attributes dropped) - for the OIDC session of the server. */
function cookiesOf(res) {
  const set = res.headers['set-cookie'] ?? []
  return (Array.isArray(set) ? set : [set]).map((c) => String(c).split(';')[0].trim()).filter((c) => c.includes('='))
}

module.exports = { request, open, cookiesOf, classify }
