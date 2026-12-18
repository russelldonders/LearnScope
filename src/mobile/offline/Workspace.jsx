import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LEVEL_LABELS, KNOWLEDGE_LEVEL_LABELS } from '../../lib/levels'
import { getManagerTeamSkillDetail } from '../../lib/managerTeams'
import { listCourseResources } from '../../lib/courseContent'
import EvidenceFields from '../../components/EvidenceFields'
import PageContent from '../../components/PageContent'
import { download, eligible, verify, version } from './data'
import { enqueue } from './queue'
import { lifetime, openVault } from './vault'

function Capture({ state, run, sync, busy, offline }) {
  const [kind, setKind] = useState('activity')
  const [goalId, setGoalId] = useState('')
  const goals = state.snapshot.goals.filter(g => ['activities','practice_time','duration','number','count','pace'].includes(g.measure_kind))
  const goal = kind === 'goal' ? goals.find(g => g.id === goalId) : null
  const [files, setFiles] = useState([])
  const [showFiles, setShowFiles] = useState(false)
  const [url, setUrl] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    if (busy || saving) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const target = fields.get('target')
    const person = kind === 'observation' ? state.people.find(p => p.member + '/' + p.skill === target) : null
    const skill = state.snapshot.skills.find(s => s.id === (goal?.skill_id || target))
    if (!person && !skill) return
    const title = kind === 'activity' ? fields.get('title').trim() : goal?.title || person?.label || skill.name
    if (!title) return
    setSaving(true)
    const ok = await run(vault => enqueue(vault, {
      kind, title, skill: person?.skill || skill.id,
      review: fields.has('review'),
      goal, reading: goal ? { value: fields.get('value'), distance: fields.get('distance'),
        durationSeconds: Number(fields.get('seconds')) } : null, member: person?.member, version: person?.version,
      level: Number(fields.get('level')), comments: fields.get('notes').trim() || null,
      evidenceUrl: url.trim() || null,
    }, files), 'Saved on this phone. Check Pending for delivery.')
    if (ok) {
      form.reset()
      setKind('activity')
      setGoalId('')
      setFiles([])
      setUrl('')
      setShowFiles(false)
      if (!offline) sync()
    }
    setSaving(false)
  }

  return <form onSubmit={save} className="space-y-3">
    <label>Record
      <select value={kind} onChange={event => setKind(event.target.value)}>
        <option value="activity">Skill activity</option>
        {goals.length > 0 && <option value="goal">Goal progress</option>}
        <option value="practical">Practical self-assessment</option>
        {state.people.length > 0 && <option value="observation">Manager observation</option>}
      </select>
    </label>
    {kind === 'goal' ? <>
      <label>Goal<select value={goalId} required onChange={e => setGoalId(e.target.value)}>
        <option value="" disabled>Choose…</option>
        {goals.map(g => <option key={g.id} value={g.id}>{g.skills.name} · {g.title}</option>)}
      </select></label>
      {goal && ['count','number'].includes(goal.measure_kind) && <label>Value ({goal.unit})
        <input required type="number" step={goal.measure_kind === 'count' ? 1 : 'any'} min="0" name="value" /></label>}
      {goal?.measure_kind === 'pace' && <label>Distance ({goal.unit})
        <input required type="number" step="any" min="0.001" name="distance" /></label>}
      {goal && ['duration','practice_time','pace'].includes(goal.measure_kind) && <label>Duration in seconds
        <input required type="number" min="1" name="seconds" /></label>}
    </> : <label>{kind === 'observation' ? 'Learner and skill' : 'Skill'}
      <select name="target" required key={kind} defaultValue="">
        <option value="" disabled>Choose…</option>
        {kind === 'observation' ? state.people.map(p =>
          <option key={p.member + p.skill} value={p.member + '/' + p.skill}>{p.label}</option>) :
          state.snapshot.skills.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>}
    {kind !== 'goal' && (kind === 'activity' ? <label>What did you do?
      <input name="title" required maxLength={250} pattern=".*\S.*" />
    </label> : <label>Observed level
      <select name="level" required defaultValue="">
        <option value="" disabled>Choose level…</option>
        {Object.entries(LEVEL_LABELS).map(([n, label]) => <option key={n} value={n}>{label}</option>)}
      </select>
    </label>)}
    <label>Notes<textarea name="notes" maxLength={2000} rows={3} placeholder="Describe the task and outcome" /></label>
    {showFiles ? <EvidenceFields files={files} onFilesChange={setFiles} evidenceUrl={url}
      onEvidenceUrlChange={setUrl} /> : <button type="button" onClick={() => setShowFiles(true)}>+ Add evidence</button>}
    {kind !== 'observation' && <label className="py-2">
      <input type="checkbox" name="review" /> Remind me to request validation after sync. I’ll choose who gets access online.
    </label>}
    <p className="text-sm">Saves with the current time. Delivery starts automatically when connected. Confirm the learner, skill and consent first.</p>
    <button type="submit" disabled={saving || busy} className="w-full bg-moss text-paper">Save for sync</button>
  </form>
}

function Media({ uid, media, title }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    let disposed = false
    let source
    openVault(uid).then(v => v.file(media)).then(file => {
      if (!disposed) {
        source = URL.createObjectURL(file)
        setUrl(source)
      }
    }).catch(() => { if (!disposed) setUrl('') })
    return () => { disposed = true; if (source) URL.revokeObjectURL(source) }
  }, [uid, media])
  if (!url) return <p>{url === null ? 'Loading…' : 'Download this file again.'}</p>
  if (media.type.startsWith('video/')) return <video playsInline controls src={url} className="w-full" />
  if (media.type === 'application/pdf') return <iframe sandbox="" title={title} className="w-full h-96" src={url} />
  return <img src={url} alt={title} />
}

function Learning({ uid, state, busy, offline, run, sync }) {
  const [options, setOptions] = useState(null)
  const [reading, setReading] = useState(null)
  const lesson = state.lessons.find(l => l.course + l.id === reading)
  if (lesson) return <section className="space-y-3">
    <button onClick={() => setReading(null)}>‹ All downloads</button>
    <h3 className="font-display text-xl">{lesson.title}</h3>
    {lesson.page ? <PageContent document={lesson.page} /> : <Media uid={uid} media={lesson.media} title={lesson.title} />}
    {state.tasks.some(t => t.resource === lesson.id) ? <p>Completion pending</p> :
      <button disabled={busy} onClick={async () => {
        const ok = await run(v => enqueue(v, { kind: 'lesson', title: lesson.title, resource: lesson.id,
          course: lesson.course, hash: lesson.hash }), 'Lesson completion saved for sync.')
        if (ok && !offline) sync()
      }}>Mark lesson complete</button>}
    <button disabled={busy} onClick={() => run(async v => {
      v.state.lessons = v.state.lessons.filter(l => l.course + l.id !== reading)
    }, 'Download removed.')}>Remove download</button>
  </section>
  return <div className="space-y-3">
    <h3>On this phone</h3>
    {state.lessons.length === 0 && <p>No lessons downloaded.</p>}
    {state.lessons.map(l => <button key={l.course + l.id} onClick={() => setReading(l.course + l.id)}>{l.title}</button>)}
    <h3>Choose a course</h3>
    <p>Download individual lessons online. Practice answers stay in the current session. Graded tests require a connection. Media limit 25 MB.</p>
    {state.snapshot.courses.map(course => <div key={course.id}>
      <button disabled={offline || busy || !course.catalogue_course_id} onClick={() => run(async () => {
        await verify(uid)
        const items = (await listCourseResources(course.catalogue_course_id)).filter(eligible)
        setOptions({ course, items })
      })}>{course.name}</button>
      {options?.course.id === course.id && <div className="pl-3">
        {!options.items.length && <p>No eligible downloads.</p>}
        {options.items.map(item => <button key={item.id} disabled={offline || busy}
          onClick={() => run(async v => {
            await verify(uid)
            await download(v, course, item)
          }, 'Downloaded.')}>↓ {item.title}</button>)}
      </div>}
    </div>)}
  </div>
}

function Pending({ state, busy, offline, sync, run, onClose }) {
  return <>
    <button disabled={offline || busy || !state.tasks.length} onClick={() => sync(true)}>Retry sync</button>
    {!state.tasks.length && <p>No uploads pending.</p>}
    {state.reviews?.map(r => <article key={r.skill} className="space-y-2">
      <h3>Ready to review · {r.title}</h3>
      {!offline && <Link className="block py-2 text-moss underline" to={'/skills/' + r.skill + '?action=request-validation'}
        onClick={onClose}>Review skill and request validation</Link>}
      <p className="text-sm">Requires a current skill target and an eligible validator. Nothing is shared until you send the request.</p>
      <button disabled={busy} onClick={() => run(async v => {
        v.state.reviews = v.state.reviews.filter(item => item.skill !== r.skill)
      })}>Clear reminder</button>
    </article>)}
    {state.tasks.map(t => <article className="border-t border-hairline py-3" key={t.id}>
      <h3>{t.title}</h3>
      <p>{t.kind} · {new Date(t.created).toLocaleString()} · {t.files.length} files</p>
      <p>{t.comments}</p>
      {!t.attempts && !t.uncertain && t.kind !== 'lesson' && <details>
        <summary className="py-3 underline">Edit pending notes</summary>
        <form onSubmit={async event => {
          event.preventDefault()
          const notes = new FormData(event.currentTarget).get('notes').trim()
          await run(async v => {
            const job = v.state.tasks.find(job => job.id === t.id)
            if (!job || job.attempts || job.uncertain) throw Error()
            job.comments = notes || null
          }, 'Updated on this phone.')
        }}>
          <label>Notes<textarea name="notes" defaultValue={t.comments} maxLength={2000} /></label>
          <button disabled={busy}>Save changes</button>
        </form>
      </details>}
      {t.level > 0 && <p>{LEVEL_LABELS[t.level]}</p>}
      <p>{t.uncertain ? 'Rating not confirmed. Check online history before taking further action. Auto-retry paused.' :
        t.attempts ? 'Delivery incomplete. Check access, changes and connectivity.' : 'Waiting to sync'}</p>
      <button disabled={busy} onClick={() => {
        if (!window.confirm('Discard this local entry and files? Any server records will remain.')) return
        run(async v => { v.state.tasks = v.state.tasks.filter(job => job.id !== t.id) }, 'Local entry removed.')
      }}>Discard local entry</button>
    </article>)}
  </>
}

export default function Workspace(props) {
  const { uid, state, pin, onPinned, run, offline, onErase, busy } = props
  const [section, setSection] = useState('Capture')
  const s = state.snapshot
  return <>
    <p className="text-sm">{s.name} · Access until {new Date(s.verified + lifetime).toLocaleString()}</p>
    {pin && <button disabled={offline || busy} onClick={async () => {
      const saved = await run(async v => {
        await verify(uid)
        const detail = await getManagerTeamSkillDetail(pin.member, pin.skill)
        v.state.people = v.state.people.filter(p => p.member !== pin.member || p.skill !== pin.skill)
          .concat({ ...pin, version: version(detail) })
      }, 'Ready. Choose Manager observation under Capture.')
      if (saved) onPinned()
    }}>Save {pin.label} for offline observation</button>}
    <div className="grid grid-cols-2 gap-1">
      {['Capture', 'Pending', 'My records', 'Learning'].map(name => <button key={name}
        aria-pressed={section === name} onClick={() => setSection(name)}>
        {name}{name === 'Pending' ? ' · ' + (state.tasks.length + (state.reviews?.length || 0)) : ''}
      </button>)}
    </div>
    <div hidden={section !== 'Capture'}><Capture {...props} /></div>
    {section === 'Pending' && <Pending {...props} />}
    {section === 'Learning' && <Learning {...props} />}
    {section === 'My records' && <>
      <p>Snapshot from {new Date(s.verified).toLocaleString()}. Reopen online to refresh.</p>
      <h3>Reminders</h3>
      <button disabled={busy || offline} onClick={() => run(async v => {
        await verify(uid)
        const { loadNotifications } = await import('../../lib/notifications')
        const { items } = await loadNotifications(uid)
        await verify(uid)
        v.state.snapshot.reminders = items.filter(i => i.source === 'Personal').slice(0, 30)
          .map(({ id, title, detail }) => ({ id, title, detail }))
      }, 'Personal reminders saved until the next refresh.')}>Save current personal reminders</button>
      {s.reminders?.map(r => <p key={r.id}><strong>{r.title}</strong> · {r.detail}</p>)}
      <h3>Skills</h3>
      {s.skills.map(skill => <p key={skill.id}>{skill.name} · Practical {LEVEL_LABELS[skill.level] || '—'} · Knowledge {KNOWLEDGE_LEVEL_LABELS[skill.knowledge_level] || '—'}
        {skill.next_checkin_date && ' · Review ' + skill.next_checkin_date}</p>)}
      <h3>Active goals</h3>
      {s.goals.map(goal => <p key={goal.id}>{goal.skills.name} · {goal.title} {goal.target_value} {goal.unit} {goal.target_date}</p>)}
      <h3>Experience</h3>
      {s.timeline.map(row => <p key={row.id}>{row.title} · {row.start_date} – {row.end_date || 'Present'}</p>)}
      <h3>Recent activity</h3>
      {s.recent.map(row => <p key={row.id}>{row.title} · {row.date?.slice(0,10)}</p>)}
      <button disabled={busy || state.tasks.length > 0} onClick={onErase}>Remove offline copy</button>
    </>}
  </>
}
