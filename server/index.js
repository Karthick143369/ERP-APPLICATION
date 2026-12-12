import "dotenv/config"
import { fileURLToPath } from 'node:url'
import { connect } from './db.js'
import { createApp } from './app.js'

const db = await connect()
const port = Number(process.env.PORT || 4000)
const server = createApp(db, fileURLToPath(new URL('../dist', import.meta.url))).listen(port, () => {
  console.log('Talkisam listening on port', port)
})
server.on('error', async error => {
  console.error(error.message)
  await db.close()
  process.exitCode = 1
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.close()))
}
