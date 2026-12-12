import ExcelJS from 'exceljs'
import { z } from 'zod'
import { email } from './security.js'

const labels = { open: 'Open', in_progress: 'In progress', done: 'Done' }
const columns = [
  { header: 'Team member', key: 'name', width: 26 },
  { header: 'Email', key: 'email', width: 34 },
  { header: 'Total tasks', key: 'total', width: 14 },
  { header: 'Open', key: 'open', width: 12 },
  { header: 'In progress', key: 'in_progress', width: 14 },
  { header: 'Done', key: 'done', width: 12 },
  { header: 'Overdue', key: 'overdue', width: 12 },
]

const emptyCounts = () => ({ total: 0, open: 0, in_progress: 0, done: 0, overdue: 0 })
const today = () => new Date().toISOString().slice(0, 10)

async function countsFor(tasks, date = today()) {
  const counts = emptyCounts()
  for await (const task of tasks) {
    counts.total++
    if (Object.hasOwn(labels, task.status)) counts[task.status]++
    if (task.status !== 'done' && task.dueDate && task.dueDate < date) counts.overdue++
  }
  return counts
}

export function registerReports(admin, { db, id }) {
  admin.get('/reports', async (req, res) => {
    const { cursor, search, status } = z.object({
      cursor: id.optional(),
      search: z.string().trim().toLowerCase().max(100).optional(),
      status: z.enum(['open', 'in_progress', 'done', 'overdue']).optional(),
    }).parse(req.query)
    const size = 10
    const items = []
    const date = today()
    for await (const user of db.scanUsers(cursor)) {
      if (search && !user.name.toLowerCase().includes(search) && !user.email.includes(search)) continue
      const counts = await countsFor(db.scanTaskCounts(user._id), date)
      if (status && !counts[status]) continue
      if (items.length === size) return res.json({ items, nextCursor: items.at(-1)._id })
      const { _id, name, email } = user
      items.push({ _id, name, email, ...counts })
    }
    res.json({ items, nextCursor: null })
  })

  admin.get('/reports/overview', async (req, res) => {
    res.json(await countsFor(db.scanTaskCounts()))
  })

  admin.post('/reports/chat', async (req, res) => {
    const input = z.object({ email, question: z.enum(['summary', 'overdue', 'done']) }).parse(req.body)
    const user = await db.findUserByEmail(input.email)
    if (user?.role !== 'user') return res.status(404).json({ error: 'No team member has that email address.' })
    const row = { name: user.name, ...await countsFor(db.scanTaskCounts(user._id)) }
    const replies = {
      summary: `${row.name} has ${row.total} tasks. Open: ${row.open}. In progress: ${row.in_progress}. Done: ${row.done}. Overdue: ${row.overdue}.`,
      overdue: `${row.name} has ${row.overdue} overdue tasks out of ${row.open + row.in_progress} unfinished tasks.`,
      done: `${row.name} has completed ${row.done} of ${row.total} tasks.`,
    }
    res.json({ answer: replies[input.question] })
  })

  admin.get('/reports.xlsx', async (req, res, next) => {
    try {
      res.attachment('talkisam-task-report.xlsx')
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true })
      const summary = workbook.addWorksheet('User summary')
      summary.columns = columns
      summary.getRow(1).font = { bold: true }
      const date = today()
      for await (const user of db.scanUsers()) {
        if (res.destroyed) return
        const counts = await countsFor(db.scanTaskCounts(user._id), date)
        summary.addRow({ name: user.name, email: user.email, ...counts }).commit()
      }
      summary.commit()

      const sheet = workbook.addWorksheet('Tasks')
      sheet.columns = [
        ...columns.slice(0, 2),
        { header: 'Task', key: 'title', width: 42 },
        { header: 'Description', key: 'description', width: 55 },
        { header: 'Status', key: 'status', width: 16 },
        { header: 'Due date', key: 'dueDate', width: 16 },
      ]
      sheet.getRow(1).font = { bold: true }
      for await (const user of db.scanUsers()) {
        for await (const task of db.scanTasks(user._id)) {
          if (res.destroyed) return
          sheet.addRow({ ...task, name: user.name, email: user.email, status: labels[task.status] ?? task.status }).commit()
        }
      }
      sheet.commit()
      await workbook.commit()
    } catch (error) {
      if (!res.destroyed) {
        if (!res.headersSent) res.removeHeader('Content-Disposition')
        next(error)
      }
    }
  })
}
