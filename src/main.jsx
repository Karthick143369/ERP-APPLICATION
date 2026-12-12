import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, ArrowRight, ClipboardList, Download, LayoutGrid, LockKeyhole, LogOut, Mail, MapPin, MessageCircle, Plus, Search, UsersRound, X } from 'lucide-react'
import { api } from './api.js'
import './style.css'

const statuses = { open: 'Open', in_progress: 'In progress', done: 'Done' }

function Brand() {
  return <div className="brand"><span className="mark"><LayoutGrid size={19} /></span><div>TALKISAM<small>USER MANAGEMENT SYSTEM</small></div></div>
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return { busy, error, async run(action) {
    setBusy(true)
    setError('')
    try { await action() } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  } }
}

function Footer() {
  return <footer className="site-footer">
    <div className="footer-inner">
      <div className="footer-heading"><Brand /></div>
      <div className="footer-contact">
        <section aria-labelledby="footer-office">
          <h2 id="footer-office"><MapPin size={17} aria-hidden="true" /> Registered office</h2>
          <address>Building No. 24/1701, Suite No. 514<br />
            2nd Floor, KC Arcade, Near TV Centre<br />Ernakulam, Kerala 682037</address>
        </section>
        <section aria-labelledby="footer-email">
          <h2 id="footer-email"><Mail size={17} aria-hidden="true" /> Company email</h2>
          <p>*****al@gm***.com</p>
        </section>
      </div>
      <section className="footer-industry" aria-labelledby="footer-industry">
        <h2 id="footer-industry">Registered industry</h2>
        <dl className="industry-list">
          <dt>62</dt><dd>Computer programming, consultancy and related activities</dd>
          <dt>62013</dt><dd>Software support and maintenance for clients</dd>
          <dt>46512</dt><dd>Wholesale of software</dd>
          <dt>47413</dt><dd>Retail sale of non-customized software</dd>
        </dl>
      </section>
      <div className="footer-bottom">© {new Date().getFullYear()} Talkisam</div>
    </div>
  </footer>
}

const googleErrors = {
  unavailable: 'Google sign-in is not configured.',
  ineligible: 'Use the Gmail or Google Workspace address on your team-member account.',
  failed: 'Google sign-in could not be completed. Try again.',
}

function LoginPanel({ role, onLogin, google }) {
  const action = useAction()
  const member = role === 'user'
  const googleError = member && googleErrors[new URLSearchParams(window.location.search).get('google')]
  return <form className="login-panel" onSubmit={event => {
    event.preventDefault()
    const body = { ...Object.fromEntries(new FormData(event.currentTarget)), role }
    action.run(async () => onLogin(await api('/auth/login', { method: 'POST', body })))
  }}>
    <h2>{member ? 'Team member sign-in' : 'Admin sign-in'}</h2>
    <label>Email address<input name="email" type="email" required autoComplete="username" /></label>
    <label>Password<input name="password" type="password" required maxLength={128} autoComplete="current-password" /></label>
    {action.error && <p className="error" role="alert">{action.error}</p>}
    <button className="primary" disabled={action.busy}>{action.busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} /></button>
    {google && member && <a className="secondary google-button" href="/api/auth/google">Continue with Google</a>}
    {typeof googleError === 'string' && <p className="error" role="alert">{googleError}</p>}
  </form>
}

function Login({ onLogin }) {
  const admin = window.location.pathname.replace(/\/$/, '') === '/login/admin'
  const [google, setGoogle] = useState(false)
  useEffect(() => {
    if (window.location.pathname === '/') window.history.replaceState(null, '', '/login/user' + window.location.search)
    if (admin) return
    const controller = new AbortController()
    api('/auth/options', { signal: controller.signal }).then(options => setGoogle(options.google)).catch(() => {})
    return () => controller.abort()
  }, [admin])

  return <>
    <main className="login">
      <section className="login-cover"><Brand /><div>
        <div className="cover-icon"><ClipboardList size={38} /></div>
        <h1>{admin ? 'Manage your team.' : 'See your assignments.'}</h1>
        <p>{admin ? 'Create accounts, assign tasks, and review team progress.' : 'View assigned tasks and update your progress.'}</p>
      </div><span className="cover-footer"><LockKeyhole size={15} /> Talkisam workspace</span></section>
      <section className="signin" aria-label="Sign in">
        <div className="signin-stack">
          <LoginPanel role={admin ? 'admin' : 'user'} onLogin={onLogin} google={google} />
          <a className="switch-login" href={admin ? '/login/user' : '/login/admin'}>
            {admin ? 'Go to team member sign-in' : 'Go to admin sign-in'} <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
      </section>
    </main>
    <Footer />
  </>
}

function usePage(path, request) {
  const [data, setData] = useState({ path: null, items: [], nextCursor: null })
  const [revision, reload] = useState(0)
  const action = useAction()
  const load = (cursor, signal) => action.run(async () => {
    const separator = path.includes('?') ? '&' : '?'
    const result = await request(path + (cursor ? separator + 'cursor=' + cursor : ''), { signal }).catch(error => {
      if (!signal?.aborted) throw error
    })
    if (result) setData(previous => ({
      ...result, path, items: cursor && previous.path === path ? [...previous.items, ...result.items] : result.items,
    }))
  })
  useEffect(() => {
    const controller = new AbortController()
    if (path) load(null, controller.signal)
    return () => controller.abort()
  }, [path, revision])
  const current = data.path === path
  return { ...action, items: current ? data.items : [], next: current && data.nextCursor,
    more: () => load(data.nextCursor), refresh: () => reload(value => value + 1) }
}

function Modal({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => { ref.current.showModal() }, [])
  return <dialog ref={ref} onCancel={close} aria-labelledby="dialog-title">
    <div className="dialog-head"><h2 id="dialog-title">{title}</h2>
      <button className="icon" onClick={close} aria-label="Close dialog"><X size={21} /></button></div>
    {children}
  </dialog>
}

function CreateForm({ mode, user, task, close, request, onDone }) {
  const action = useAction()
  const creatingUser = mode === 'user'
  const editing = mode === 'edit'
  const title = creatingUser ? 'Create user' : editing ? 'Edit task' : 'Assign task'
  return <Modal title={title} close={close}>
    <form className="dialog-form" onSubmit={event => {
      event.preventDefault()
      const input = Object.fromEntries(new FormData(event.currentTarget))
      const body = creatingUser ? input : { ...input, dueDate: input.dueDate || null }
      if (mode === 'task') body.assigneeId = user._id
      const path = creatingUser ? '/admin/users' : editing ? '/admin/tasks/' + task._id : '/admin/tasks'
      action.run(async () => onDone(await request(path, { method: editing ? 'PATCH' : 'POST', body })))
    }}>
      {creatingUser ? <>
        <label>Full name<input name="name" required minLength={2} maxLength={80} autoComplete="off" /></label>
        <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="off" /></label>
        <label>Initial password<input name="password" type="password" required minLength={8} maxLength={64} autoComplete="new-password" /><small>Use 8–64 characters.</small></label>
      </> : <>
        <p className="muted">Assigned to <strong>{user.name}</strong></p>
        <label>Task title<input name="title" required minLength={2} maxLength={120} defaultValue={task?.title} /></label>
        <label>Description<textarea name="description" rows={4} maxLength={2000} defaultValue={task?.description} /></label>
        <label>Due date<input name="dueDate" type="date" defaultValue={task?.dueDate ?? ''} /></label>
        {editing && <label>Status<select name="status" defaultValue={task.status}>
          {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>}
      </>}
      {action.error && <p className="error" role="alert">{action.error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
      <button className="primary" disabled={action.busy}>{action.busy ? 'Saving…' : editing ? 'Save changes' : title}</button></div>
    </form>
  </Modal>
}

function DeleteTask({ task, close, request, onDone }) {
  const action = useAction()
  return <Modal title="Delete task" close={close}>
    <div className="dialog-form">
      <p>Delete <strong>{task.title}</strong>? This permanently removes it from the assignee’s list.</p>
      {action.error && <p className="error" role="alert">{action.error}</p>}
      <div className="dialog-actions"><button autoFocus className="secondary" onClick={close}>Cancel</button>
        <button className="danger" disabled={action.busy} onClick={() => action.run(async () => {
          await request('/admin/tasks/' + task._id, { method: 'DELETE' })
          onDone()
        })}>{action.busy ? 'Deleting…' : 'Delete task'}</button></div>
    </div>
  </Modal>
}

function TaskRow({ task, request, onEdit, onDelete }) {
  const action = useAction()
  const [status, setStatus] = useState(task.status)
  return <li className="task"><div className="task-heading"><h3>{task.title}</h3>
    {request ? <select aria-label={'Status for ' + task.title} value={status} disabled={action.busy} onChange={event => {
      const value = event.target.value
      action.run(async () => {
        await request('/tasks/' + task._id, { method: 'PATCH', body: { status: value } })
        setStatus(value)
      })
    }}>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      : <span className={'badge ' + status}>{statuses[status]}</span>}</div>
    {task.description && <p>{task.description}</p>}
    {task.dueDate && <small>Due {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(task.dueDate))}</small>}
    {onEdit && <div className="task-actions">
      <button className="secondary" onClick={() => onEdit(task)} aria-label={'Edit ' + task.title}>Edit</button>
      <button className="secondary delete-action" onClick={() => onDelete(task)} aria-label={'Delete ' + task.title}>Delete</button>
    </div>}
    {action.error && <p className="error" role="alert">{action.error}</p>}
  </li>
}

function Feedback({ page, empty }) {
  return <>
    {page.error && <p className="error" role="alert">{page.error} <button className="text-button" onClick={page.refresh}>Retry</button></p>}
    {page.busy && <p className="muted" role="status">Loading…</p>}
    {!page.busy && !page.error && page.items.length === 0 && <p className="empty">{empty}</p>}
    {page.next && <button className="secondary more" disabled={page.busy} onClick={page.more}>Load more</button>}
  </>
}

function TaskList({ page, editable, request, onEdit, onDelete }) {
  return <><ul className="tasks">{page.items.map(task => <TaskRow key={task._id} task={task} request={editable ? request : null} onEdit={onEdit} onDelete={onDelete} />)}</ul>
    <Feedback page={page} empty="No tasks assigned yet." /></>
}

function Admin({ request }) {
  const people = usePage('/admin/users', request)
  const [selected, select] = useState(null)
  const [mode, setMode] = useState(null)
  const [activeTask, setActiveTask] = useState(null)
  const [notice, setNotice] = useState('')
  const tasks = usePage(selected && '/admin/users/' + selected._id + '/tasks', request)
  return <>
    <header className="page-heading"><div><h1>Team & tasks</h1><p>Create team accounts and assign work.</p></div>
      <button className="primary" onClick={() => setMode('user')}><Plus size={18} /> Create user</button></header>
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="workspace">
      <section className="panel"><div className="panel-heading"><UsersRound size={19} /><h2>Team members</h2></div>
        <ul className="people">{people.items.map(user => <li key={user._id}>
          <button className={selected?._id === user._id ? 'person active' : 'person'} aria-pressed={selected?._id === user._id} onClick={() => select(user)}>
            <span className="avatar">{user.name.slice(0, 2).toUpperCase()}</span><span><strong>{user.name}</strong><small>{user.email}</small></span><ArrowRight size={16} />
          </button>
        </li>)}</ul><Feedback page={people} empty="Create a user to start assigning tasks." />
      </section>
      <section className="panel">
        <div className="panel-heading"><ClipboardList size={19} /><h2>{selected ? selected.name + ' · Tasks' : 'Assigned tasks'}</h2>
          {selected && <button className="secondary" onClick={() => setMode('task')}><Plus size={16} /> Assign task</button>}</div>
        {selected ? <TaskList key={selected._id} page={tasks}
          onEdit={task => { setActiveTask(task); setMode('edit') }}
          onDelete={task => { setActiveTask(task); setMode('delete') }} /> : <p className="empty">Select a team member to view or assign tasks.</p>}
      </section>
    </div>
    {mode === 'delete' && <DeleteTask task={activeTask} close={() => setMode(null)} request={request} onDone={() => {
      setMode(null)
      tasks.refresh()
      setNotice('Task deleted.')
    }} />}
    {mode && mode !== 'delete' && <CreateForm mode={mode} user={selected} task={mode === 'edit' ? activeTask : null} close={() => setMode(null)} request={request} onDone={item => {
      setMode(null)
      if (mode === 'user') {
        people.refresh()
        select(item)
        setNotice(item.name + ' was added to the team.')
      } else {
        tasks.refresh()
        setNotice(mode === 'edit' ? 'Task updated.' : 'Task assigned to ' + selected.name + '.')
      }
    }} />}
  </>
}

const reportQuestions = {
  summary: 'What is this user’s task status?',
  overdue: 'How many tasks are overdue?',
  done: 'How many tasks are done?',
}

function StatusChat({ request, email, open, close }) {
  const action = useAction()
  const [messages, setMessages] = useState([])
  const emailField = useRef(null)
  useEffect(() => {
    if (open) emailField.current?.focus()
  }, [open])
  return <section className="panel report-chat" id="report-chat" aria-labelledby="chat-heading" hidden={!open}>
    <div className="panel-heading"><MessageCircle size={19} /><h2 id="chat-heading">Task status chat</h2>
      <button className="icon" aria-label="Close task status chat" onClick={close}><X size={18} /></button>
    </div>
    <div className="chat-body">
      <form onSubmit={event => {
        event.preventDefault()
        const body = Object.fromEntries(new FormData(event.currentTarget))
        action.run(async () => {
          const { answer } = await request('/admin/reports/chat', { method: 'POST', body })
          setMessages(previous => [...previous.slice(-9), { answer, ...body }])
        })
      }}>
        <label>Team member email<input ref={emailField} name="email" type="email" required defaultValue={email} /></label>
        <label>Question<select name="question">
          {Object.entries(reportQuestions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <button className="primary" disabled={action.busy}>{action.busy ? 'Checking…' : 'Ask'}</button>
        {action.error && <p className="error" role="alert">{action.error}</p>}
      </form>
      <div className="chat-log" role="log" aria-label="Task status answers">
        {messages.map((message, index) => <div className="chat-turn" key={index}>
          <p className="chat-question"><strong>{message.email}</strong><br />{reportQuestions[message.question]}</p>
          <p>{message.answer}</p>
        </div>)}
      </div>
    </div>
  </section>
}

const reportStatuses = { ...statuses, overdue: 'Overdue' }

function StatusChart({ request }) {
  const [counts, setCounts] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    request('/admin/reports/overview', { signal: controller.signal })
      .then(setCounts)
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [])

  return <section className="panel status-chart" aria-labelledby="status-chart-title">
    <div className="chart-heading"><h2 id="status-chart-title">Tasks by status</h2>
      {counts && <p>{counts.total} total across the team</p>}</div>
    {error && <p className="error" role="alert">{error}</p>}
    {!counts && !error && <p className="muted" role="status">Loading task counts…</p>}
    {counts && <><div className="chart-grid">
      {Object.entries(reportStatuses).map(([key, label]) => <div key={key} className={'chart-metric metric-' + key}>
        <span>{label}</span><strong>{counts[key]}</strong>
        <progress aria-label={label + ' tasks'} value={counts[key]} max={counts.total || 1} />
      </div>)}
    </div>{counts.overdue > 0 && <p className="chart-note">Overdue tasks also count as open or in progress.</p>}</>}
  </section>
}

function Reports({ request }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [cursors, setCursors] = useState([''])
  const [chatEmail, setChatEmail] = useState('')
  const [chatOpen, setChatOpen] = useState(false)
  const launcher = useRef(null)
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  if (status) params.set('status', status)
  if (cursors.at(-1)) params.set('cursor', cursors.at(-1))
  const reportPath = '/admin/reports' + (params.size ? '?' + params : '')
  const page = usePage(reportPath, request)
  const closeChat = () => {
    setChatOpen(false)
    launcher.current?.focus()
  }
  useEffect(() => {
    if (!chatOpen) return
    const closeOnEscape = event => { if (event.key === 'Escape') closeChat() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [chatOpen])
  return <>
    <StatusChart request={request} />
    <section className="panel report-panel" aria-labelledby="report-title">
      <header className="report-heading"><div><h1 id="report-title">Team task report</h1><p>Task counts for each team member</p></div>
        <a className="secondary" href="/api/admin/reports.xlsx" download><Download size={17} /> Export all · XLSX</a>
      </header>
      <div className="report-toolbar">
        <div className="report-filters" role="group" aria-label="Filter by task status">
          {Object.entries({ '': 'All members', ...reportStatuses }).map(([key, label]) =>
            <button key={key} type="button" aria-pressed={status === key} onClick={() => {
              setStatus(key)
              setCursors([''])
            }}>{label}</button>
          )}
        </div>
        <form className="report-search" role="search" onSubmit={event => {
          event.preventDefault()
          setSearch(new FormData(event.currentTarget).get('search').trim())
          setCursors([''])
        }}>
          <label><Search size={17} aria-hidden="true" /><input name="search" type="search" aria-label="Search members by name or email" placeholder="Name or email" maxLength={100} /></label>
          <button className="secondary">Search</button>
        </form>
      </div>
      {page.items.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label="Team task counts"><table className="report-table">
        <thead><tr>{['Team member', 'Total', 'Open', 'In progress', 'Done', 'Overdue'].map(label => <th key={label} scope="col">{label}</th>)}
          <th scope="col">Chat</th></tr></thead>
        <tbody>{page.items.map(row => <tr key={row._id}>
          <th scope="row"><div className="report-member"><span className="report-avatar" aria-hidden="true">{row.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}</span>
            <div>{row.name}<small>{row.email}</small></div></div></th>
          <td className="report-total">{row.total}</td>
          {Object.keys(reportStatuses).map(key => <td key={key}><span className={'report-count metric-' + key}>{row[key]}</span></td>)}
          <td><button className="icon" type="button" aria-label={'Ask about ' + row.name} onClick={() => {
            setChatEmail(row.email)
            setChatOpen(true)
          }}><MessageCircle size={16} /></button></td>
        </tr>)}</tbody>
      </table></div>}
      <Feedback page={{ ...page, next: false }} empty="No matching team members." />
      {(page.items.length > 0 || cursors.length > 1) && <div className="report-pagination">
        <span>Page {cursors.length}</span>
        <div>
          <button className="secondary" disabled={page.busy || cursors.length === 1} onClick={() => setCursors(previous => previous.slice(0, -1))}><ArrowLeft size={15} /> Previous</button>
          <button className="secondary" disabled={page.busy || !page.next} onClick={() => setCursors(previous => [...previous, page.next])}>Next <ArrowRight size={15} /></button>
        </div>
      </div>}
    </section>
    <StatusChat key={chatEmail} email={chatEmail} request={request} open={chatOpen} close={closeChat} />
    <button ref={launcher} className="chat-launcher" aria-expanded={chatOpen} aria-controls="report-chat" onClick={() => setChatOpen(value => !value)}>
      {chatOpen ? <X size={21} /> : <MessageCircle size={23} />}{chatOpen ? 'Close chat' : 'Ask Talkisam'}
    </button>
  </>
}

function MyTasks({ request }) {
  const page = usePage('/tasks', request)
  return <><header className="page-heading"><div><h1>My tasks</h1><p>View your assignments and update their status.</p></div></header>
    <section className="panel"><div className="panel-heading"><ClipboardList size={19} /><h2>Assignments</h2></div><TaskList page={page} editable request={request} /></section></>
}

function App() {
  const [account, setAccount] = useState(undefined)
  const [adminView, setAdminView] = useState('team')
  const bootstrap = useAction()
  const logout = useAction()
  const restoreSession = () => bootstrap.run(async () => {
    try { setAccount(await api('/auth/me')) }
    catch (error) {
      if (error.status === 401) setAccount(null)
      else throw error
    }
  })
  useEffect(() => { restoreSession() }, [])
  const request = async (...args) => {
    try { return await api(...args) } catch (error) {
      if (error.status === 401) setAccount(null)
      throw error
    }
  }
  if (account === undefined) return <main className="loading"><Brand />
    {bootstrap.error ? <><p role="alert">{bootstrap.error}</p><button className="primary" onClick={restoreSession}>Retry</button></> : <p role="status">Checking your session…</p>}</main>
  if (!account) return <Login onLogin={user => {
    window.history.replaceState(null, '', '/')
    setAccount(user)
  }} />
  return <><nav className="topbar"><Brand /><div className="account"><span><strong>{account.name}</strong><small>{account.role === 'admin' ? 'Administrator' : 'Team member'}</small></span>
    <button className="signout" disabled={logout.busy} onClick={() => logout.run(async () => {
      await request('/auth/logout', { method: 'POST' })
      setAccount(null)
      setAdminView('team')
    })}><LogOut size={16} /> Sign out</button></div></nav>
    <main className="dashboard">{account.role === 'admin' && <nav className="admin-nav" aria-label="Admin sections">
      <button className="secondary" aria-pressed={adminView === 'team'} onClick={() => setAdminView('team')}>Team & tasks</button>
      <button className="secondary" aria-pressed={adminView === 'reports'} onClick={() => setAdminView('reports')}>Reports & chat</button>
    </nav>}
    {logout.error && <p className="error" role="alert">{logout.error}</p>}
      {account.role === 'admin' ? (adminView === 'reports' ? <Reports request={request} /> : <Admin request={request} />) : <MyTasks request={request} />}
    </main><Footer /></>
}

createRoot(document.getElementById('root')).render(<App />)
