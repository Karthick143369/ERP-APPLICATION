import "dotenv/config"
import { z } from 'zod'
import { connect } from './db.js'
import { email, name, password, hashPassword } from './security.js'

const admin = z.object({ name, email, password }).parse({
  name: process.env.ADMIN_NAME || 'Workspace Admin',
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
})
const db = await connect()
try {
  const account = await db.createUser({
    name: admin.name, email: admin.email, passwordHash: await hashPassword(admin.password),
    role: 'admin',
  })
  console.log('Admin created:', account._id)
} catch (error) {
  if (error.code !== 'DUPLICATE_EMAIL') throw error
  console.error('That email already exists. No account was changed.')
  process.exitCode = 1
} finally {
  await db.close()
}
