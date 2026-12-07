import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { OPEN_QUICKLOG_EVENT } from './QuickLogWidget'

type Epic = { id: string; name: string }
type Activity = { id: string; title: string; epic_id: string | null }
type Task = { id: string; title: string; status: 'todo' | 'doing' | 'done'; activity_id: string | null; planned_hours: number | null }
type Snapshot = { epics: Epic[]; activities: Activity[]; tasks: Task[] }
const empty: Snapshot = { epics: [], activities: [], tasks: [] }
const panel = 'rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]'
const taskStatus = (status: Task['status']) => status === 'done' ? 'Hecho' : status === 'doing' ? 'En curso' : 'Por hacer'

export default function ConnectedWorkView({ activePracticeId }: { activePracticeId: string | null }) {
  const [data, setData] = useState<Snapshot>(empty)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setError('')
      setData(empty)
      if (!activePracticeId) {
        setLoading(false)
        return
      }
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser()
        if (authError || !auth.user) throw new Error('No se pudo verificar la sesión.')
        const query = (table: 'epics' | 'activities' | 'tasks') =>
          supabase.from(table).select('*').eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
        const [epics, activities, tasks] = await Promise.all([
          query('epics'), query('activities'), query('tasks').is('deleted_at', null),
        ])
        if (epics.error) throw epics.error
        if (activities.error) throw activities.error
        if (tasks.error) throw tasks.error
        if (!cancelled) setData({
          epics: (epics.data ?? []) as Epic[],
          activities: (activities.data ?? []) as Activity[],
          tasks: (tasks.data ?? []) as Task[],
        })
      } catch (failure) {
        if (!cancelled) setError(failure instanceof Error ? failure.message : 'No se pudo consultar el trabajo.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [activePracticeId, refresh])

  const matching = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('es')
    if (!term) return data.tasks
    return data.tasks.filter(task => {
      const activity = data.activities.find(item => item.id === task.activity_id)
      const epic = data.epics.find(item => item.id === activity?.epic_id)
      return [task.title, activity?.title, epic?.name].some(value =>
        value?.toLocaleLowerCase('es').includes(term))
    })
  }, [data, search])
  const activityTasks = (id: string) => matching.filter(task => task.activity_id === id)
  const orphanActivities = data.activities.filter(activity =>
    !activity.epic_id || !data.epics.some(epic => epic.id === activity.epic_id))
  const orphanTasks = matching.filter(task =>
    !task.activity_id || !data.activities.some(activity => activity.id === task.activity_id))

  const taskRow = (task: Task) => (
    <div key={task.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-soft)] py-2.5 text-sm">
      <span className="min-w-0 flex-1 break-words text-[var(--text-primary)]">{task.title}</span>
      <span className="text-xs text-[var(--text-secondary)]">{taskStatus(task.status)}</span>
      <Link className="text-xs font-medium text-[var(--color-brand-500)] underline" to={'/tareas?tarea=' + encodeURIComponent(task.id)}>Abrir</Link>
      <button type="button" className="btn-ghost text-xs" onClick={() =>
        window.dispatchEvent(new CustomEvent(OPEN_QUICKLOG_EVENT, { detail: { description: task.title, taskId: task.id } }))}>
        Registrar horas
      </button>
    </div>
  )
  const activityBlock = (activity: Activity) => (
    <div key={activity.id} className="mt-3 rounded-lg border border-[var(--border-soft)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-[var(--text-primary)]">{activity.title}</p>
        <Link className="text-xs text-[var(--color-brand-500)] underline" to={'/tareas?actividad=' + encodeURIComponent(activity.id)}>Ver actividad</Link>
      </div>
      {activityTasks(activity.id).map(taskRow)}
      {!activityTasks(activity.id).length && <p className="mt-2 text-xs text-[var(--text-secondary)]">Sin tareas que coincidan con la búsqueda.</p>}
    </div>
  )
  const ungroupedCount = data.tasks.filter(task =>
    !task.activity_id || !data.activities.some(activity => activity.id === task.activity_id)).length

  return <section className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Trabajo organizado</h2>
        <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">
          Tus épicas, actividades y tareas están disponibles aquí aunque todavía no hayas registrado horas.
          Registrar una tarea no equivale a realizarla.
        </p>
      </div>
      <button type="button" className="btn-ghost border border-[var(--border-soft)]" onClick={() => setRefresh(value => value + 1)}>Actualizar</button>
    </div>
    {error && <p role="alert" className="rounded-lg border border-red-500/30 p-3 text-sm text-red-500">{error}</p>}
    {loading ? <p className="p-5 text-sm text-[var(--text-secondary)]">Cargando información de Tareas…</p> : <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([['Épicas',data.epics.length],['Actividades',data.activities.length],['Tareas',data.tasks.length],['Sin actividad',ungroupedCount]] as const).map(([label,value]) =>
          <div key={label} className={panel + ' p-3'}>
            <p className="text-xs text-[var(--text-secondary)]">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-[var(--text-primary)]">{value}</p>
          </div>)}
      </div>
      <p className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-subtle)] p-3 text-sm text-[var(--text-secondary)]">
        Relaciones pendientes de organizar: {orphanActivities.length} actividades sin épica y {ungroupedCount} tareas sin actividad.
        Se conservan sin reasignarlas ni duplicarlas.
      </p>
      <label className="block">
        <span className="sr-only">Buscar trabajo</span>
        <input className="input-base w-full" type="search" value={search} onChange={event => setSearch(event.target.value)}
          placeholder="Buscar tareas, actividades o épicas…" />
      </label>
      <div className="max-h-[600px] space-y-4 overflow-y-auto">
        {data.epics.map(epic => <div key={epic.id} className={panel + ' p-3'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{epic.name}</h3>
            <Link className="text-xs text-[var(--color-brand-500)] underline" to={'/tareas?epica=' + encodeURIComponent(epic.id)}>Abrir épica</Link>
          </div>
          {data.activities.filter(activity => activity.epic_id === epic.id).map(activityBlock)}
        </div>)}
        {orphanActivities.length > 0 && <div className={panel + ' p-3'}>
          <h3 className="font-semibold text-[var(--text-primary)]">Actividades sin épica</h3>
          {orphanActivities.map(activityBlock)}
        </div>}
        {orphanTasks.length > 0 && <div className={panel + ' p-3'}>
          <h3 className="font-semibold text-[var(--text-primary)]">Tareas sin actividad</h3>
          {orphanTasks.map(taskRow)}
        </div>}
        {!data.epics.length && !data.activities.length && !data.tasks.length &&
          <p className="p-5 text-sm text-[var(--text-secondary)]">Todavía no hay tareas ni actividades en esta práctica.</p>}
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        Los registros históricos de horas se mantienen en Bitácora. No se generan fechas ni horas a partir de tareas planificadas.
      </p>
    </>}
  </section>
}
