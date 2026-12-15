/**
 * dev-server.mjs - zero-dependency static server for local preview.
 *
 * `npx serve` can't be launched from a path containing a space on this box,
 * and there's no python on it either, so this stands in: plain node, no
 * install step. It mirrors the vercel.json behaviours that actually affect
 * how the page behaves locally - real files win, anything else falls back to
 * index.html so the hash router still boots on a deep link, and the catch-all
 * security headers (the Content-Security-Policy above all) are sent here too.
 *
 * Sending the CSP locally is the point: a rule that breaks the page breaks it
 * on this server first, where the console is already open, instead of on the
 * deploy. Everything else in `headers` is cache configuration and is left to
 * Vercel.
 */
import http from 'http'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const botImageProxy = require('../api/bot-proxy.js')

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PORT) || 4321

const SECURITY_HEADERS = (() => {
  try {
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'))
    const catchAll = (vercel.headers ?? []).find((h) => h.source === '/(.*)')
    return Object.fromEntries(
      (catchAll?.headers ?? [])
        .filter((h) => /^(content-security-policy|cross-origin-opener-policy)$/i.test(h.key))
        .map((h) => [h.key, h.value]),
    )
  } catch {
    return {}
  }
})()

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
}

http.createServer((req, res) => {
  const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  if (requestUrl.pathname.startsWith('/bot-proxy/')) {
    const query = new URLSearchParams(requestUrl.searchParams)
    query.set('path', requestUrl.pathname.slice('/bot-proxy'.length))
    req.url = `/api/bot-proxy?${query.toString()}`
    void botImageProxy(req, res)
    return
  }

  const url = decodeURIComponent(requestUrl.pathname)
// Resolve inside ROOT only - a request for /../.env must not escape.
  const target = path.join(ROOT, path.normalize(url).replace(/^(\.\.[/\\])+/, ''))
  const file = target.startsWith(ROOT) && fs.existsSync(target) && fs.statSync(target).isFile()
    ? target
    : path.join(ROOT, 'index.html')

  const body = fs.readFileSync(file)
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  })
  res.end(body)
  console.log(`${res.statusCode} ${url}${file.endsWith('index.html') && !url.endsWith('.html') && url !== '/' ? '  (fallback)' : ''}`)
}).listen(PORT, '0.0.0.0', () => console.log(`serving ${ROOT} on http://localhost:${PORT}`))
