const UPSTREAM_ORIGIN = 'https://astral-bot-production-afb0.up.railway.app'
const MAX_IMAGE_BYTES = 12 * 1024 * 1024
const REDIRECT_LIMIT = 4

function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1'
    || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (/^(?:fc|fd|fe80:|::ffff:)/i.test(host)) return true
  const octets = host.split('.').map(Number)
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b] = octets
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127)
}

function resolveUpstreamOrigin(candidate) {
  if (!candidate) return UPSTREAM_ORIGIN
  try {
    const parsed = new URL(String(candidate))
    if (parsed.protocol !== 'https:' || isPrivateHost(parsed.hostname)
      || parsed.username || parsed.password) return UPSTREAM_ORIGIN
    return parsed.origin
  } catch {
    return UPSTREAM_ORIGIN
  }
}

function isAllowedImagePath(pathname) {
  return /^\/(?:assets|uploads)\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/.test(pathname)
    || /^\/api\/images\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/.test(pathname)
    || /^\/api\/guilds\/[A-Za-z0-9._~-]+\/image$/.test(pathname)
}

function sendError(res, status, message) {
  res.statusCode = status
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(message)
}

module.exports = async function botImageProxy(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return sendError(res, 405, 'Method not allowed')
  }

  let incoming
  try {
    incoming = new URL(req.url || '/', 'https://site.invalid')
  } catch {
    return sendError(res, 400, 'Invalid image request')
  }

  let pathname
  try {
    const capturedPath = decodeURIComponent(incoming.searchParams.get('path') || '').trim()
    // Vercel rewrite captures omit the slash after `/bot-proxy/`, while local
    // dev requests retain it. Normalize both forms before validating.
    pathname = capturedPath.startsWith('/') ? capturedPath : `/${capturedPath}`
  } catch {
    return sendError(res, 400, 'Invalid image path')
  }
  if (pathname === '/' || pathname.includes('..') || pathname.includes('\\')
    || pathname.includes('\0') || !isAllowedImagePath(pathname)) {
    return sendError(res, 400, 'Unsupported image path')
  }

  const upstreamOrigin = resolveUpstreamOrigin(incoming.searchParams.get('botBase'))
  const upstreamUrl = new URL(pathname, upstreamOrigin)
  for (const [key, value] of incoming.searchParams.entries()) {
    if (key !== 'path' && key !== 'botBase') upstreamUrl.searchParams.append(key, value)
  }

  try {
    let response
    let target = upstreamUrl
    for (let redirects = 0; redirects <= REDIRECT_LIMIT; redirects += 1) {
      response = await fetch(target, {
        method: req.method,
        redirect: 'manual',
        headers: { Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
        signal: AbortSignal.timeout(12_000),
      })
      if (![301, 302, 303, 307, 308].includes(response.status)) break
      const location = response.headers.get('location')
      if (!location || redirects === REDIRECT_LIMIT) return sendError(res, 502, 'Image host redirect failed')
      const next = new URL(location, target)
      if (next.protocol !== 'https:' || isPrivateHost(next.hostname)) {
        return sendError(res, 502, 'Image host redirect rejected')
      }
      target = next
    }

    if (!response || !response.ok) return sendError(res, response?.status || 502, 'Player image unavailable')
    const contentType = response.headers.get('content-type') || ''
    if (!/^image\//i.test(contentType) && !/application\/octet-stream/i.test(contentType)) {
      return sendError(res, 502, 'Image host returned a non-image response')
    }

    const declaredSize = Number(response.headers.get('content-length') || 0)
    if (declaredSize > MAX_IMAGE_BYTES) return sendError(res, 413, 'Image is too large')
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > MAX_IMAGE_BYTES) return sendError(res, 413, 'Image is too large')

    res.statusCode = 200
    res.setHeader('Content-Type', contentType)
    res.setHeader('Content-Length', String(bytes.length))
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.method === 'HEAD') return res.end()
    return res.end(bytes)
  } catch {
    return sendError(res, 502, 'Unable to load player image')
  }
}
