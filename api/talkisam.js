import { createApp } from '../server/app.js'
import { connect } from '../server/db.js'

let appPromise

function getApp() {
  appPromise ??= connect().then(db => {
    const app = createApp(db)
    if (process.env.VERCEL === '1') app.set('trust proxy', 1)
    return app
  }).catch(error => {
    appPromise = undefined
    throw error
  })
  return appPromise
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const rewritten = url.pathname === '/api/talkisam' || url.pathname === '/api/talkisam.js'
  if (rewritten) {
    const route = url.searchParams.get('__talkisam_route')
    if (!route || !/^[a-z\d_.-]+(?:\/[a-z\d_.-]+)*$/i.test(route) ||
        route.split('/').some(segment => segment === '.' || segment === '..')) {
      res.statusCode = 404
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify({ error: 'Endpoint not found.' }))
    }
    url.pathname = '/api/' + route
  }
  url.searchParams.delete('__talkisam_route')
  req.url = url.pathname + url.search
  let app
  try {
    app = await getApp()
  } catch (error) {
    console.error('Database connection failed:', error.name)
    res.statusCode = 503
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    return res.end(JSON.stringify({ error: 'Database unavailable. Try again.' }))
  }
  return app(req, res)
}
