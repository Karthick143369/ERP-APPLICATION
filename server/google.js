import { OAuth2Client, CodeChallengeMethod } from 'google-auth-library'
import { parseCookie } from 'cookie'
import { email, newToken } from './security.js'

const flowCookie = 'talkisam_google_flow'

export function registerGoogle(api, { db, cookieOptions, signIn }) {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env
  const enabled = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_REDIRECT_URI)
  const client = enabled ? new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI) : null
  const cookie = { ...cookieOptions, path: '/api/auth/google/callback' }

  api.get('/auth/options', (req, res) => res.json({ google: enabled }))

  api.get('/auth/google', async (req, res) => {
    if (!client) return res.redirect('/login/user?google=unavailable')
    const state = newToken()
    const nonce = newToken()
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync()
    res.cookie(flowCookie, JSON.stringify({ state, nonce, codeVerifier, at: Date.now() }), { ...cookie, maxAge: 600_000 })
    res.redirect(client.generateAuthUrl({
      scope: ['openid', 'email'], prompt: 'select_account', state, nonce,
      code_challenge: codeChallenge, code_challenge_method: CodeChallengeMethod.S256,
    }))
  })

  api.get('/auth/google/callback', async (req, res) => {
    res.clearCookie(flowCookie, cookie)
    if (!client) return res.redirect('/login/user?google=unavailable')
    try {
      const flow = JSON.parse(parseCookie(req.headers.cookie ?? '')[flowCookie] ?? 'null')
      if (!flow?.state || flow.state !== req.query.state || Date.now() - flow.at > 600_000 ||
        typeof req.query.code !== 'string') return res.redirect('/login/user?google=failed')

      const { tokens } = await client.getToken({ code: req.query.code, codeVerifier: flow.codeVerifier })
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: GOOGLE_CLIENT_ID })
      const identity = ticket.getPayload()
      const address = email.safeParse(identity?.email)
      if (!address.success || !identity.sub || identity.nonce !== flow.nonce || !identity.email_verified ||
        !(address.data.endsWith('@gmail.com') || identity.hd)) return res.redirect('/login/user?google=ineligible')

      // Link a verified Google identity only to an existing team member with the same email.
      const account = await db.linkGoogle(address.data, identity.sub)
      if (!account) return res.redirect('/login/user?google=ineligible')
      await signIn(req, res, account._id)
      return res.redirect('/')
    } catch {
      return res.redirect('/login/user?google=failed')
    }
  })
}
