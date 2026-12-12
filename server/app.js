import express from 'express'
import helmet from 'helmet'
import { parseCookie } from 'cookie'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { digest, email, hashPassword, name, newToken, password, verifyPassword } from './security.js'
import { registerGoogle } from './google.js'
import { registerReports } from './reports.js'

const id = z.string().regex(/^[a-f\d]{32}$/)
const taskStatus = z.enum(['open', 'in_progress', 'done'])
const taskDetails = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000),
  dueDate: z.iso.date().nullable(),
})
const cookieName = 'talkisam_session'
const sessionAge = 8 * 60 * 60 * 1000
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' }
const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128)

export function createApp(db, staticDir) {
  const app = express()
  if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS))
  app.disable('x-powered-by')
  app.use(helmet({ strictTransportSecurity: cookieOptions.secure ? undefined : false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: cookieOptions.secure ? [] : null } } }))
  app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').json({ status: 'ok' }))
  const api = express.Router()
  app.use('/api', api)
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (['GET', 'HEAD'].includes(req.method)) return next()
    // A custom header blocks cross-origin browser writes because the API never grants CORS.
    if (req.get('X-Talkisam-Request') !== '1') return res.status(403).json({ error: 'Request rejected.' })
    next()
  })
  api.use(express.json({ limit: '16kb' }))

  async function signIn(req, res, userId) {
    const previous = parseCookie(req.headers.cookie ?? '')[cookieName]
    const token = newToken()
    await db.createSession(digest(token), { userId, expiresAt: new Date(Date.now() + sessionAge) }, previous && digest(previous))
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionAge })
  }

  registerGoogle(api, { db, cookieOptions, signIn })

  api.post('/auth/login', rateLimit({ windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true,
    message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } }), async (req, res) => {
    const input = z.object({ email, password: z.string().min(1).max(128), role: z.enum(['admin', 'user']) }).parse(req.body)
    const stored = await db.findUserByEmail(input.email)
    const user = stored?.role === input.role ? stored : null
    const valid = await verifyPassword(input.password, user?.passwordHash ?? dummyHash)
    if (!user || !valid) return res.status(401).json({ error: 'Email or password is incorrect.' })
    await signIn(req, res, user._id)
    res.json({ _id: user._id, name: user.name, email: user.email, role: user.role })
  })

  api.post('/auth/logout', async (req, res) => {
    const value = parseCookie(req.headers.cookie ?? '')[cookieName]
    if (value) await db.deleteSession(digest(value))
    res.clearCookie(cookieName, cookieOptions).sendStatus(204)
  })

  api.use(async (req, res, next) => {
    const value = parseCookie(req.headers.cookie ?? '')[cookieName]
    const session = value && await db.getSession(digest(value))
    const account = session && await db.getUser(session.userId)
    if (!account) return res.status(401).json({ error: 'Please sign in.' })
    req.account = account
    next()
  })
  api.get('/auth/me', (req, res) => res.json(req.account))

  const admin = express.Router()
  api.use('/admin', admin)
  admin.use((req, res, next) => {
    if (req.account.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' })
    next()
  })
  registerReports(admin, { db, id })
  admin.get('/users', async (req, res) => res.json(await db.listUsers(id.optional().parse(req.query.cursor))))
  admin.post('/users', async (req, res) => {
    const input = z.object({ name, email, password }).parse(req.body)
    const account = { name: input.name, email: input.email, role: 'user' }
    res.status(201).json(await db.createUser({ ...account, passwordHash: await hashPassword(input.password) }))
  })
  admin.get('/users/:id/tasks', async (req, res) => {
    res.json(await db.listTasks(id.parse(req.params.id), id.optional().parse(req.query.cursor)))
  })
  admin.post('/tasks', async (req, res) => {
    const input = taskDetails.extend({
      assigneeId: id,
      description: taskDetails.shape.description.default(''),
      dueDate: taskDetails.shape.dueDate.default(null),
    }).parse(req.body)
    const assignee = await db.getUser(input.assigneeId)
    if (assignee?.role !== 'user') return res.status(404).json({ error: 'User not found.' })
    const task = { ...input, status: 'open', createdAt: new Date().toISOString(), createdBy: req.account._id }
    res.status(201).json(await db.createTask(task))
  })
  admin.patch('/tasks/:id', async (req, res) => {
    const changes = taskDetails.extend({ status: taskStatus }).partial().strict().parse(req.body)
    if (Object.keys(changes).length === 0) return res.status(400).json({ error: 'Provide at least one task field to update.' })
    const changed = await db.updateTask(id.parse(req.params.id), { ...changes, updatedAt: new Date().toISOString() })
    if (!changed) return res.status(404).json({ error: 'Task not found.' })
    res.sendStatus(204)
  })
  admin.delete('/tasks/:id', async (req, res) => {
    const removed = await db.deleteTask(id.parse(req.params.id))
    if (!removed) return res.status(404).json({ error: 'Task not found.' })
    res.sendStatus(204)
  })

  api.get('/tasks', async (req, res) => {
    res.json(await db.listTasks(req.account._id, id.optional().parse(req.query.cursor)))
  })
  api.patch('/tasks/:id', async (req, res) => {
    const { status } = z.object({ status: taskStatus }).parse(req.body)
    const changed = await db.updateTask(id.parse(req.params.id), { status, updatedAt: new Date().toISOString() }, req.account._id)
    if (!changed) return res.status(404).json({ error: 'Task not found.' })
    res.sendStatus(204)
  })
  api.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }))
  if (staticDir) {
    app.use(express.static(staticDir))
    app.get(['/login/admin', '/login/user'], (req, res) => res.sendFile('index.html', { root: staticDir }))
  }
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0].message })
    if (error.code === 'DUPLICATE_EMAIL') return res.status(409).json({ error: 'That email is already in use.' })
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' })
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' })
    console.error('Request failed:', error.name, error.code ?? '')
    res.status(500).json({ error: 'Something went wrong. Try again.' })
  })
  return app
}
