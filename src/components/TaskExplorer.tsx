import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Link } from 'react-router-dom'
import {
  CalendarDays, Check, ChevronDown, ChevronRight, Clock, Folder,
  FolderOpen, Inbox, ListTodo, Network, Pencil, Plus, Search, Trash2,
} from 'lucide-react'

export type WorkTask = {
  id: string
  title: string
  status: 'todo' | 'doing' | 'done'
  due_date: string | null
  planned_hours: number | null
  activity_id?: string | null
  created_at?: string
  category?: string | null
  is_in_person?: boolean
  log_id?: string | null
}
export type WorkEpic = { id: string; name: string; category?: string | null; description?: string | null }
export type WorkActivity = { id: string; title: string; epic_id: string | null; sprint_id: string | null; activity_date?: string | null }
export type WorkSprint = { id: string; name: string; status: 'open' | 'closed'; start_date: string; end_date: string; description?: string | null }
export type WorkData = { tasks: WorkTask[]; epics: WorkEpic[]; activities: WorkActivity[]; sprints: WorkSprint[] }

export const dateCL = (value?: string | null) =>
  value ? value.slice(0, 10).split('-').reverse().join('/') : 'Sin fecha'
export const todayKey = () => {
  const date = new Date()
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}
export const overdue = (task: WorkTask) =>
  !!task.due_date && task.due_date.slice(0, 10) < todayKey() && task.status !== 'done'
export const statusText = (task: WorkTask) =>
  overdue(task) ? 'Vencida' : ({ todo: 'Por hacer', doing: 'En curso', done: 'Hecho' } as const)[task.status]
export const statusColor = (task: WorkTask) =>
  overdue(task) ? '#ef4444' : ({ todo: '#94a3b8', doing: '#eab308', done: '#22c55e' } as const)[task.status]

function TaskWorkHours({ taskId, activePracticeId }: { taskId: string; activePracticeId?: string | null }) {
  const [logs, setLogs] = useState<{ id: string; date: string; hours_worked: number }[]>([])
  useEffect(() => {
    let alive = true
    const fetchLogs = async () => {
      setLogs([])
      if (!activePracticeId) return
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user || !alive) return
      const { data, error } = await supabase.from('work_logs')
        .select('id,date,hours_worked').eq('task_id', taskId)
        .eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
        .order('date', { ascending: false })
      if (!error && alive) setLogs((data ?? []) as { id: string; date: string; hours_worked: number }[])
    }
    void fetchLogs()
    window.addEventListener('worklogs:changed', fetchLogs)
    return () => { alive = false; window.removeEventListener('worklogs:changed', fetchLogs) }
  }, [taskId, activePracticeId])
  const sum = logs.reduce((acc, log) => acc + Number(log.hours_worked), 0)
  return <div className="rounded-lg border border-[var(--border-soft)] p-3">
    <p className="text-sm font-semibold">Horas reales asociadas: {sum.toFixed(2)} h</p>
    <p className="mt-1 text-xs text-[var(--text-secondary)]">{logs.length} registros de Bitácora · las horas estimadas se muestran por separado</p>
    {logs.slice(0, 5).map(log => <p key={log.id} className="mt-1 text-xs text-[var(--text-secondary)]">{dateCL(log.date)} · {log.hours_worked} h</p>)}
  </div>
}

type GroupKind = 'epic' | 'activity' | 'sprint'
type Props = {
  data: WorkData
  activePracticeId?: string | null
  selectedId: string | null
  onSelect: (id: string | null) => void
  onGroup: (kind: GroupKind, id?: string) => void
  onGraph: () => void
  onStatus: (task: WorkTask, status: WorkTask['status']) => void
  onAssign: (taskId: string, activityId: string | null) => void
  onDelete: (task: WorkTask) => void
  onEdit: (task: WorkTask) => void
  onNewTask: (activityId?: string | null) => void
  onNewActivity: (epicId: string | null) => void
}

const surface = 'rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]'
const muted = 'text-[var(--text-secondary)]'
const action = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border-soft)] px-3 text-sm font-medium transition-colors hover:bg-[var(--bg-subtle)]'
const selectedStyle = 'bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'

export default function TaskExplorer({
  data, activePracticeId, selectedId, onSelect, onGroup, onGraph, onStatus, onAssign,
  onDelete, onEdit, onNewTask, onNewActivity,
}: Props) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | WorkTask['status']>('all')
  const [scope, setScope] = useState<'tree' | 'backlog' | 'sprints'>('tree')
  const [expanded, setExpanded] = useState<string[]>(['unassigned'])

  const activityMap = useMemo(() => new Map(data.activities.map(activity => [activity.id, activity])), [data.activities])
  const epicMap = useMemo(() => new Map(data.epics.map(epic => [epic.id, epic])), [data.epics])
  const keyword = search.trim().toLocaleLowerCase('es')
  const visible = useMemo(() => data.tasks.filter(task => {
    if (statusFilter !== 'all' && task.status !== statusFilter) return false
    if (!keyword) return true
    const activity = task.activity_id ? activityMap.get(task.activity_id) : undefined
    const epic = activity?.epic_id ? epicMap.get(activity.epic_id) : undefined
    return [task.title, activity?.title, epic?.name].some(value =>
      value?.toLocaleLowerCase('es').includes(keyword))
  }), [data.tasks, statusFilter, keyword, activityMap, epicMap])

  const selectedTask = data.tasks.find(task => selectedId === task.id || selectedId === 'task:' + task.id)
  const selectedEpic = selectedId?.startsWith('epic:') ? data.epics.find(epic => epic.id === selectedId.slice(5)) : undefined
  const selectedActivity = selectedId?.startsWith('activity:') ? data.activities.find(activity => activity.id === selectedId.slice(9)) : undefined
  const selectedSprint = selectedId?.startsWith('sprint:') ? data.sprints.find(sprint => sprint.id === selectedId.slice(7)) : undefined

  const orphanActivities = data.activities.filter(activity =>
    !activity.epic_id || !epicMap.has(activity.epic_id))
  const unassignedTasks = visible.filter(task =>
    !task.activity_id || !activityMap.has(task.activity_id))
  const backlogTasks = visible.filter(task =>
    !task.activity_id || !activityMap.get(task.activity_id)?.sprint_id)
  const finished = data.tasks.filter(task => task.status === 'done').length
  const percent = Math.round(100 * finished / Math.max(1, data.tasks.length))

  const toggle = (id: string) => setExpanded(current =>
    current.includes(id) ? current.filter(value => value !== id) : [...current, id])
  const isExpanded = (id: string) => expanded.includes(id) || keyword.length > 0
  const tasksForActivity = (id: string) => visible.filter(task => task.activity_id === id)
  const tasksForEpic = (id: string) => visible.filter(task =>
    task.activity_id && activityMap.get(task.activity_id)?.epic_id === id)
  const tasksForSprint = (id: string) => visible.filter(task =>
    task.activity_id && activityMap.get(task.activity_id)?.sprint_id === id)

  const taskRow = (task: WorkTask) => (
    <button
      key={task.id} type="button" onClick={() => onSelect(task.id)}
      className={'flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm transition-colors hover:bg-[var(--bg-subtle)] ' +
        (selectedTask?.id === task.id ? selectedStyle : '')}
    >
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: statusColor(task) }} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{task.title}</span>
      {overdue(task) && <span className="text-xs font-medium text-red-500">!</span>}
    </button>
  )

  const activityRow = (activity: WorkActivity) => {
    const id = 'activity:' + activity.id
    const children = tasksForActivity(activity.id)
    const activityMatches = activity.title.toLocaleLowerCase('es').includes(keyword)
    if (keyword && !activityMatches && children.length === 0) return null
    return (
      <div key={activity.id} className="min-w-0">
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" aria-label={(isExpanded(id) ? 'Contraer ' : 'Expandir ') + activity.title}
            aria-expanded={isExpanded(id)} onClick={() => toggle(id)}
            className="flex h-10 w-9 shrink-0 items-center justify-center rounded-md hover:bg-[var(--bg-subtle)]">
            {isExpanded(id) ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
          <button type="button" onClick={() => onSelect(id)}
            className={'flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-[var(--bg-subtle)] ' +
              (selectedId === id ? selectedStyle : '')}>
            <FolderOpen size={16} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{activity.title}</span>
            <span className={'text-xs ' + muted}>{children.length}</span>
          </button>
        </div>
        {isExpanded(id) && (
          <div className="ml-5 border-l border-[var(--border-soft)] pl-2">
            {children.length ? children.map(taskRow) :
              <p className={'px-3 py-2 text-xs ' + muted}>Sin tareas</p>}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Explorador de trabajo</h2>
          <p className={'mt-1 text-sm ' + muted}>Abre una épica, selecciona una actividad y organiza sus tareas.</p>
        </div>
        <button type="button" onClick={onGraph} className={action}>
          <Network size={16} aria-hidden="true" /> Ver PractiGraph
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['Total', data.tasks.length],
          ['Por hacer', data.tasks.filter(task => task.status === 'todo').length],
          ['En curso', data.tasks.filter(task => task.status === 'doing').length],
          ['Hechas', finished],
        ].map(([label, count]) => (
          <div key={label} className={surface + ' p-3'}>
            <p className={'text-xs ' + muted}>{label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{count}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Secciones del explorador">
        {([
          ['tree', 'Carpetas'],
          ['backlog', 'Backlog sin sprint'],
          ['sprints', 'Sprints'],
        ] as const).map(([value, label]) => (
          <button key={value} type="button" onClick={() => { setScope(value); onSelect(null) }}
            className={'min-h-10 rounded-lg px-3 text-sm transition-colors hover:bg-[var(--bg-subtle)] ' +
              (scope === value ? selectedStyle : muted)}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(260px,2fr)_minmax(320px,3fr)]">
        <section aria-label="Navegador de trabajo" className={surface + ' flex min-h-0 flex-col overflow-hidden'}>
          <div className="space-y-3 border-b border-[var(--border-soft)] p-3">
            <label className="relative block">
              <span className="sr-only">Buscar tareas, épicas o actividades</span>
              <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input className="input-base w-full pl-10" placeholder="Buscar en el proyecto…" value={search}
                onChange={event => setSearch(event.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-xs">
              <span className={muted}>Estado</span>
              <select className="input-base min-w-0 flex-1 text-sm" value={statusFilter}
                onChange={event => setStatusFilter(event.target.value as typeof statusFilter)}>
                <option value="all">Todos</option>
                <option value="todo">Por hacer</option>
                <option value="doing">En curso</option>
                <option value="done">Hecho</option>
              </select>
            </label>
          </div>
          <div className="max-h-[360px] flex-1 space-y-1 overflow-y-auto p-2 lg:max-h-[560px] lg:min-h-[360px]">
            {scope === 'tree' && (
              <>
                {[...data.epics].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })).map(epic => {
                  const id = 'epic:' + epic.id
                  const children = data.activities.filter(activity => activity.epic_id === epic.id)
                  const count = tasksForEpic(epic.id).length
                  if (keyword && !epic.name.toLocaleLowerCase('es').includes(keyword) &&
                    !children.some(activity => activity.title.toLocaleLowerCase('es').includes(keyword)) && count === 0) return null
                  return (
                    <div key={epic.id}>
                      <div className="flex min-w-0 items-center gap-1">
                        <button type="button" onClick={() => toggle(id)} aria-expanded={isExpanded(id)}
                          aria-label={(isExpanded(id) ? 'Contraer ' : 'Expandir ') + epic.name}
                          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-md hover:bg-[var(--bg-subtle)]">
                          {isExpanded(id) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                        <button type="button" onClick={() => onSelect(id)}
                          className={'flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-[var(--bg-subtle)] ' +
                            (selectedId === id ? selectedStyle : 'font-medium')}>
                          {isExpanded(id) ? <FolderOpen size={17} className="shrink-0 text-[var(--color-brand-500)]" /> :
                            <Folder size={17} className="shrink-0 text-[var(--color-brand-500)]" />}
                          <span className="min-w-0 flex-1 truncate">{epic.name}</span>
                          <span className={'text-xs font-normal ' + muted}>{count}</span>
                        </button>
                      </div>
                      {isExpanded(id) && (
                        <div className="ml-5 border-l border-[var(--border-soft)] pl-2">
                          {children.length ? children.map(activityRow) :
                            <p className={'px-3 py-3 text-xs ' + muted}>Sin actividades</p>}
                        </div>
                      )}
                    </div>
                  )
                })}
                {orphanActivities.length > 0 && (
                  <div>
                    <button type="button" onClick={() => toggle('orphan-activities')}
                      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-[var(--bg-subtle)]">
                      {isExpanded('orphan-activities') ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      <Folder size={17} className={muted} />
                      <span className="flex-1 font-medium">Actividades sin épica</span>
                      <span className={'text-xs ' + muted}>{orphanActivities.length}</span>
                    </button>
                    {isExpanded('orphan-activities') && (
                      <div className="ml-5 border-l border-[var(--border-soft)] pl-2">
                        {orphanActivities.map(activityRow)}
                      </div>
                    )}
                  </div>
                )}
                <div className="border-t border-[var(--border-soft)] pt-2">
                  <button type="button" onClick={() => { toggle('unassigned'); onSelect('unassigned') }}
                    className={'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-[var(--bg-subtle)] ' +
                      (selectedId === 'unassigned' ? selectedStyle : '')}>
                    {isExpanded('unassigned') ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <Inbox size={17} className={muted} />
                    <span className="flex-1">Tareas sin actividad</span>
                    <span className={'text-xs ' + muted}>{unassignedTasks.length}</span>
                  </button>
                  {isExpanded('unassigned') && unassignedTasks.map(taskRow)}
                </div>
                {!data.epics.length && !orphanActivities.length && !unassignedTasks.length &&
                  <p className={'p-4 text-sm ' + muted}>Todavía no hay trabajo organizado. Crea una épica o una tarea para comenzar.</p>}
              </>
            )}
            {scope === 'backlog' && (
              <div className="space-y-1">
                <button type="button" onClick={() => onSelect('backlog')}
                  className={'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm ' +
                    (selectedId === 'backlog' ? selectedStyle : '')}>
                  <ListTodo size={17} /> Tareas sin sprint ({backlogTasks.length})
                </button>
                {backlogTasks.length ? backlogTasks.map(taskRow) :
                  <p className={'p-3 text-sm ' + muted}>No hay tareas fuera de un sprint.</p>}
              </div>
            )}
            {scope === 'sprints' && (
              <div className="space-y-2">
                {data.sprints.length === 0 && <p className={'p-3 text-sm ' + muted}>Todavía no hay sprints.</p>}
                {[...data.sprints].sort((a, b) => a.start_date.localeCompare(b.start_date)).map(sprint => {
                  const id = 'sprint:' + sprint.id
                  const related = tasksForSprint(sprint.id)
                  return (
                    <div key={sprint.id}>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => toggle(id)} aria-expanded={isExpanded(id)}
                          aria-label={(isExpanded(id) ? 'Contraer ' : 'Expandir ') + sprint.name}
                          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]">
                          {isExpanded(id) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                        <button type="button" onClick={() => onSelect(id)}
                          className={'flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-[var(--bg-subtle)] ' +
                            (selectedId === id ? selectedStyle : '')}>
                          <CalendarDays size={17} className={muted} />
                          <span className="min-w-0 flex-1 truncate">{sprint.name}</span>
                          <span className={'text-xs ' + muted}>{related.length}</span>
                        </button>
                      </div>
                      {isExpanded(id) && (
                        <div className="ml-5 border-l border-[var(--border-soft)] pl-2">
                          {related.length ? related.map(taskRow) :
                            <p className={'p-2 text-xs ' + muted}>Sin tareas</p>}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-[var(--border-soft)] p-3">
            <button type="button" className={action} onClick={() => onGroup('epic')}>
              <Plus size={15} /> Épica
            </button>
            <button type="button" className={action} onClick={() => onNewActivity(null)}>
              <Plus size={15} /> Actividad
            </button>
          </div>
        </section>

        <section aria-label="Detalles de la selección" className={surface + ' min-h-[320px] space-y-4 p-4 sm:p-5'}>
          {selectedTask ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className={'text-xs ' + muted}>Tarea seleccionada</p>
                  <h3 className="mt-1 break-words text-xl font-semibold">{selectedTask.title}</h3>
                </div>
                <button type="button" onClick={() => onSelect(null)} className={action}>Cerrar</button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div><p className={'text-xs ' + muted}>Estado</p><p className="mt-1 font-medium">{statusText(selectedTask)}</p></div>
                <div><p className={'text-xs ' + muted}>Vencimiento</p><p className="mt-1">{dateCL(selectedTask.due_date)}</p></div>
                <div><p className={'text-xs ' + muted}>Horas estimadas</p><p className="mt-1">{selectedTask.planned_hours ?? '—'}</p></div>
              </div>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Ubicación de la tarea</span>
                <select className="input-base w-full" value={selectedTask.activity_id ?? ''}
                  onChange={event => onAssign(selectedTask.id, event.target.value || null)}>
                  <option value="">Sin actividad</option>
                  {data.activities.map(activity => (
                    <option value={activity.id} key={activity.id}>
                      {(activity.epic_id ? epicMap.get(activity.epic_id)?.name : undefined) ?? 'Sin épica'} / {activity.title}
                    </option>
                  ))}
                </select>
              </label>
              <p className={'text-xs ' + muted}>
                Sprint: {data.sprints.find(sprint => sprint.id === activityMap.get(selectedTask.activity_id ?? '')?.sprint_id)?.name ?? 'Sin sprint'}
              </p>
              <div>
                <p className="mb-2 text-sm font-medium">Cambiar estado</p>
                <div className="flex flex-wrap gap-2">
                  {(['todo', 'doing', 'done'] as const).map(status => (
                    <button type="button" key={status} disabled={selectedTask.status === status}
                      onClick={() => onStatus(selectedTask, status)}
                      className={action + ' disabled:cursor-default disabled:opacity-50'}>
                      {status === 'done' && <Check size={16} />}
                      {({ todo: 'Por hacer', doing: 'En curso', done: 'Hecho' } as const)[status]}
                    </button>
                  ))}
                </div>
              </div>
              <TaskWorkHours taskId={selectedTask.id} activePracticeId={activePracticeId} />
              <div className="flex flex-wrap justify-between gap-2 border-t border-[var(--border-soft)] pt-4">
                <Link to="/datos" className={action}>Consultar Bitácora en Datos</Link>
                <button type="button" className={action} onClick={() => window.dispatchEvent(new CustomEvent('quicklog:open', { detail: { description: selectedTask.title, taskId: selectedTask.id } }))}>Registrar horas de esta tarea</button>
                <button type="button" onClick={() => onEdit(selectedTask)} className={action}><Pencil size={15} /> Editar tarea</button>
                <button type="button" onClick={() => onDelete(selectedTask)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-red-600 hover:bg-red-500/10">
                  <Trash2 size={15} /> Papelera
                </button>
              </div>
            </>
          ) : selectedEpic ? (
            <>
              <div>
                <p className={'text-xs ' + muted}>Épica · {selectedEpic.category || 'Proyecto'}</p>
                <h3 className="mt-1 break-words text-xl font-semibold">{selectedEpic.name}</h3>
                {selectedEpic.description && <p className={'mt-2 text-sm ' + muted}>{selectedEpic.description}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={action} onClick={() => onNewActivity(selectedEpic.id)}><Plus size={15} /> Nueva actividad aquí</button>
                <button type="button" className={action} onClick={() => onGroup('epic', selectedEpic.id)}><Pencil size={15} /> Editar épica</button>
              </div>
              <p className={'text-sm ' + muted}>Actividades de esta épica</p>
              {data.activities.filter(activity => activity.epic_id === selectedEpic.id).map(activity => (
                <button key={activity.id} type="button" onClick={() => { onSelect('activity:' + activity.id); setExpanded(current => current.includes('epic:' + selectedEpic.id) ? current : [...current, 'epic:' + selectedEpic.id]) }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] px-3 text-left text-sm hover:bg-[var(--bg-subtle)]">
                  <span className="min-w-0 truncate">{activity.title}</span>
                  <span className={muted}>{tasksForActivity(activity.id).length} tareas</span>
                </button>
              ))}
              {!data.activities.some(activity => activity.epic_id === selectedEpic.id) &&
                <p className={'rounded-lg bg-[var(--bg-subtle)] p-4 text-sm ' + muted}>Esta épica aún no tiene actividades.</p>}
            </>
          ) : selectedActivity ? (
            <>
              <div>
                <p className={'text-xs ' + muted}>Actividad · {epicMap.get(selectedActivity.epic_id ?? '')?.name ?? 'Sin épica'}</p>
                <h3 className="mt-1 break-words text-xl font-semibold">{selectedActivity.title}</h3>
                <p className={'mt-1 text-xs ' + muted}>Fecha de actividad: {dateCL(selectedActivity.activity_date)}</p>
                <p className={'mt-2 text-xs ' + muted}>
                  Sprint: {data.sprints.find(sprint => sprint.id === selectedActivity.sprint_id)?.name ?? 'Sin sprint'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={action} onClick={() => onNewTask(selectedActivity.id)}><Plus size={15} /> Nueva tarea aquí</button>
                <button type="button" className={action} onClick={() => onGroup('activity', selectedActivity.id)}><Pencil size={15} /> Editar actividad</button>
              </div>
              <p className={'text-sm ' + muted}>Tareas de esta actividad</p>
              {data.tasks.filter(task => task.activity_id === selectedActivity.id).map(taskRow)}
              {!data.tasks.some(task => task.activity_id === selectedActivity.id) &&
                <p className={'rounded-lg bg-[var(--bg-subtle)] p-4 text-sm ' + muted}>No hay tareas todavía. Puedes crear una directamente aquí.</p>}
            </>
          ) : selectedSprint ? (
            <>
              <div>
                <p className={'text-xs ' + muted}>Sprint · {selectedSprint.status === 'open' ? 'Abierto' : 'Cerrado'}</p>
                <h3 className="mt-1 text-xl font-semibold">{selectedSprint.name}</h3>
                <p className={'mt-2 text-sm ' + muted}>
                  {dateCL(selectedSprint.start_date)} – {dateCL(selectedSprint.end_date)}
                </p>
              </div>
              <button type="button" className={action} onClick={() => onGroup('sprint', selectedSprint.id)}>
                <Pencil size={15} /> Editar sprint
              </button>
              <p className={'text-sm ' + muted}>Tareas del sprint</p>
              {tasksForSprint(selectedSprint.id).map(taskRow)}
              {!tasksForSprint(selectedSprint.id).length && <p className={'text-sm ' + muted}>Sin tareas asignadas.</p>}
            </>
          ) : selectedId === 'unassigned' || selectedId === 'backlog' ? (
            <>
              <div className="flex items-center gap-2"><Inbox size={20} /><h3 className="text-lg font-semibold">{selectedId === 'unassigned' ? 'Tareas sin actividad' : 'Backlog sin sprint'}</h3></div>
              <p className={'text-sm ' + muted}>Selecciona una tarea para asignarla a una actividad existente.</p>
              {(selectedId === 'unassigned' ? unassignedTasks : backlogTasks).map(taskRow)}
              <button type="button" className={action} onClick={() => onNewTask(null)}><Plus size={15} /> Nueva tarea</button>
            </>
          ) : (
            <div className="flex min-h-[270px] flex-col justify-center gap-4">
              <div className="flex items-center gap-2"><FolderOpen size={23} className="text-[var(--color-brand-500)]" /><h3 className="text-lg font-semibold">Tu espacio de trabajo</h3></div>
              <p className={'max-w-md text-sm ' + muted}>
                Selecciona una carpeta para ver sus actividades, o abre una tarea para consultar sus detalles y cambiar su estado.
              </p>
              <div>
                <div className="flex items-baseline justify-between gap-2 text-sm"><span>Progreso de las tareas</span><strong>{percent}%</strong></div>
                <div role="progressbar" aria-label="Tareas completadas" aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={percent} className="mt-2 h-2.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div className="h-full rounded-full bg-[var(--color-brand-500)]" style={{ width: String(percent) + '%' }} />
                </div>
                <p className={'mt-2 text-xs ' + muted}>{finished} de {data.tasks.length} tareas terminadas.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={action} onClick={() => onGroup('epic')}><Plus size={15} /> Crear épica</button>
                <button type="button" className={action} onClick={() => onNewTask(null)}><Plus size={15} /> Crear tarea</button>
              </div>
              {data.tasks.length === 0 && <p className={'text-sm ' + muted}>Todavía no has registrado tareas en esta práctica.</p>}
            </div>
          )}
        </section>
      </div>
      <p className={'text-xs ' + muted}><Clock size={13} className="mr-1 inline" aria-hidden="true" /> Las horas reales se registran en Bitácora; aquí se muestran horas estimadas.</p>
    </div>
  )
}
