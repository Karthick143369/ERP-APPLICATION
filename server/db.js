import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { digest, newToken } from './security.js'

const makeId = () => Date.now().toString(16).padStart(12, '0') + newToken().slice(0, 20)
const account = ({ _id, name, email, role }) => ({ _id, name, email, role })

function page(query, cursor, limit = 25) {
  const ordered = query.orderBy('sortKey', 'desc')
  return (cursor ? ordered.startAfter(cursor) : ordered).limit(limit + 1).get().then(({ docs }) => ({
    items: docs.slice(0, limit).map(doc => doc.data()),
    nextCursor: docs.length > limit ? docs[limit - 1].id : null,
  }))
}

async function* streamPages(query, cursor) {
  do {
    const result = await page(query, cursor, 100)
    yield* result.items
    cursor = result.nextCursor
  } while (cursor)
}

export async function connect() {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST
  const projectId = process.env.FIREBASE_PROJECT_ID
  const key = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  if (emulator && !projectId) throw new Error('Set FIREBASE_PROJECT_ID for the Firestore emulator.')
  if (!getApps().length) initializeApp(emulator ? { projectId } : {
    projectId,
    credential: key ? cert(JSON.parse(key)) : applicationDefault(),
  })
  const db = getFirestore()
  await db.collection('system').doc('health').get()
  const users = db.collection('users')
  const emails = db.collection('userEmails')
  const googleLinks = db.collection('googleLinks')
  const tasks = db.collection('tasks')
  const sessions = db.collection('sessions')
  const members = users.where('role', '==', 'user')
  const tasksFor = id => tasks.where('assigneeId', '==', id)
  const data = async ref => (await ref.get()).data()
  const byEmail = async email => {
    const link = await data(emails.doc(digest(email)))
    return link ? data(users.doc(link.userId)) : undefined
  }

  return {
    close: () => db.terminate(),
    getUser: id => data(users.doc(id)).then(user => user && account(user)),
    findUserByEmail: byEmail,
    listUsers: cursor => page(members, cursor).then(result => ({ ...result, items: result.items.map(account) })),
    scanUsers: cursor => streamPages(members.select("_id", "name", "email"), cursor),
    scanTasks: id => streamPages(id ? tasksFor(id) : tasks),
    scanTaskCounts: id => streamPages((id ? tasksFor(id) : tasks).select("status", "dueDate")),
    listTasks: (id, cursor) => page(tasksFor(id), cursor),
    async createUser(input) {
      const id = makeId()
      const user = { ...input, _id: id, sortKey: id, createdAt: new Date().toISOString() }
      const emailRef = emails.doc(digest(user.email))
      await db.runTransaction(async transaction => {
        if ((await transaction.get(emailRef)).exists)
          throw Object.assign(new Error('Duplicate email.'), { code: 'DUPLICATE_EMAIL' })
        transaction.create(emailRef, { userId: id })
        transaction.create(users.doc(id), user)
      })
      return account(user)
    },
    async linkGoogle(email, subject) {
      return db.runTransaction(async transaction => {
        const emailLink = (await transaction.get(emails.doc(digest(email)))).data()
        if (!emailLink) return null
        const ref = users.doc(emailLink.userId)
        const googleRef = googleLinks.doc(digest(subject))
        const [userDoc, googleDoc] = await transaction.getAll(ref, googleRef)
        const user = userDoc.data()
        const linked = googleDoc.data()
        if (!user || user.role !== 'user' || user.email !== email ||
            (user.googleSub && user.googleSub !== subject) || (linked && linked.userId !== user._id)) return null
        if (!linked) transaction.create(googleRef, { userId: user._id })
        if (!user.googleSub) transaction.update(ref, { googleSub: subject })
        return account(user)
      })
    },
    async createTask(input) {
      const id = makeId()
      const task = { ...input, _id: id, sortKey: id }
      await tasks.doc(id).create(task)
      return task
    },
    async updateTask(id, changes, assigneeId) {
      return db.runTransaction(async transaction => {
        const ref = tasks.doc(id)
        const task = (await transaction.get(ref)).data()
        if (!task || (assigneeId && task.assigneeId !== assigneeId)) return false
        transaction.update(ref, changes)
        return true
      })
    },
    async deleteTask(id) {
      return db.runTransaction(async transaction => {
        const ref = tasks.doc(id)
        if (!(await transaction.get(ref)).exists) return false
        transaction.delete(ref)
        return true
      })
    },
    async getSession(hash) {
      const stored = await data(sessions.doc(hash))
      return stored?.expiresAt?.toMillis() > Date.now() ? stored : null
    },
    async createSession(hash, record, previousHash) {
      const batch = db.batch()
      if (previousHash) batch.delete(sessions.doc(previousHash))
      batch.create(sessions.doc(hash), record)
      await batch.commit()
    },
    deleteSession: hash => sessions.doc(hash).delete(),
  }
}
