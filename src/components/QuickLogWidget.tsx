import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Clock3, Plus, Search, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fmt } from '../lib/utils'

export const LOGS_CHANGED_EVENT = 'worklogs:changed'
export const OPEN_QUICKLOG_EVENT = 'quicklog:open'

type TaskOption = { id: string; title: string; status: string }
const HIDDEN_ON = ['/configuracion', '/perfil']

const formatHours = (value: number) => Number(value.toFixed(2)).toLocaleString('es-CL')
const defaultForm = () => ({
  date: fmt(new Date()), start: '09:00', end: '10:00', breakMinutes: 0,
  description: '', category: 'Otro', isInPerson: false,
})

export default function QuickLogWidget({ activePracticeId }: { activePracticeId?: string | null }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(defaultForm)
  const [tasks, setTasks] = useState<TaskOption[]>([])
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [creatingTask, setCreatingTask] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const hidden = HIDDEN_ON.some(path => pathname.startsWith(path))

  const hours = useMemo(() => {
    const toMinutes = (time: string) => {
      const values = time.split(':').map(Number)
      return values.length === 2 && values.every(Number.isFinite) ? values[0] * 60 + values[1] : 0
    }
    return Math.max(0, (toMinutes(form.end) - toMinutes(form.start) - Number(form.breakMinutes || 0)) / 60)
  }, [form.start, form.end, form.breakMinutes])

  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<{ description?: string; taskId?: string }>).detail
      setError('')
      setNotice('')
      if (detail?.description) setForm(current => ({ ...current, description: detail.description || '' }))
      if (detail?.taskId) setSelectedTaskIds([detail.taskId])
      setOpen(true)
    }
    window.addEventListener(OPEN_QUICKLOG_EVENT, receive)
    return () => window.removeEventListener(OPEN_QUICKLOG_EVENT, receive)
  }, [])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  useEffect(() => {
    if (!open || !activePracticeId) return
    let active = true
    void (async () => {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user || !active) return
      const { data, error: loadError } = await supabase.from('tasks')
        .select('id,title,status')
        .eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
        .is('deleted_at', null).order('title')
      if (!active) return
      if (loadError) setError('No se pudieron cargar las tareas: ' + loadError.message)
      else setTasks((data ?? []) as TaskOption[])
    })()
    return () => { active = false }
  }, [open, activePracticeId])

  useEffect(() => {
    setSelectedTaskIds([])
    setTasks([])
  }, [activePracticeId])

  const visibleTasks = tasks.filter(task =>
    task.title.toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))
  )
  const toggleTask = (id: string) => setSelectedTaskIds(previous =>
    previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id]
  )

  const createTask = async () => {
    const title = newTaskTitle.trim()
    if (!title || !activePracticeId) return
    setError('')
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es')
    const existing = tasks.find(task => normalize(task.title) === normalize(title))
    if (existing) {
      setSelectedTaskIds(ids => ids.includes(existing.id) ? ids : [...ids, existing.id])
      setQuery('')
      setCreatingTask(false)
      setNewTaskTitle('')
      setNotice('La tarea ya existe. Se seleccionó sin crear un duplicado.')
      return
    }
    setCreating(true)
    try {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Inicia sesión nuevamente.')
      const { data, error: creationError } = await supabase.from('tasks').insert({
        title, status: 'todo', user_id: auth.user.id, practice_id: activePracticeId,
      }).select('id,title,status').single()
      if (creationError || !data) throw creationError ?? new Error('No se pudo crear la tarea.')
      setTasks(current => [...current, data as TaskOption].sort((a,b) => a.title.localeCompare(b.title)))
      setSelectedTaskIds(ids => [...ids, data.id])
      setCreatingTask(false)
      setNewTaskTitle('')
      setQuery('')
      setNotice('Tarea creada y seleccionada.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear la tarea.')
    } finally {
      setCreating(false)
    }
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!activePracticeId) return setError('Selecciona una práctica.')
    if (!form.description.trim()) return setError('Escribe una descripción del trabajo realizado.')
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return setError('Revisa las horas de inicio, término y colación.')
    if (selectedTaskIds.some(id => !tasks.some(task => task.id === id))) return setError('Una tarea seleccionada no pertenece a esta práctica.')
    setSaving(true)
    try {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Sesión no disponible.')
      // Evita guardar dos veces exactamente el mismo trabajo por un doble clic o reintento.
      const { data: duplicate, error: duplicateError } = await supabase.from('work_logs')
        .select('id').eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
        .eq('date', form.date).eq('start_time', form.start).eq('end_time', form.end)
        .eq('task_description', form.description.trim()).limit(1)
      if (duplicateError) throw duplicateError
      if (duplicate?.length) throw new Error('Este registro ya existe con la misma fecha, horario y descripción. Puedes editarlo desde Datos.')

      const { data: inserted, error: insertError } = await supabase.from('work_logs').insert({
        user_id: auth.user.id,
        practice_id: activePracticeId,
        date: form.date,
        hours_worked: Number(hours.toFixed(2)),
        task_description: form.description.trim(),
        category: form.category,
        is_in_person: form.isInPerson,
        start_time: form.start,
        end_time: form.end,
        break_minutes: Number(form.breakMinutes),
        task_id: selectedTaskIds[0] ?? null,
        activity_id: null,
      }).select('id').single()
      if (insertError || !inserted) throw insertError ?? new Error('No se pudo guardar el registro.')
      if (selectedTaskIds.length) {
        const { error: linksError } = await supabase.from('work_log_tasks').insert(
          selectedTaskIds.map(taskId => ({
            work_log_id: inserted.id,
            task_id: taskId,
            user_id: auth.user!.id,
            practice_id: activePracticeId,
          }))
        )
        if (linksError) {
          // No dejar registros huérfanos cuando falle la vinculación.
          const { error: rollbackError } = await supabase.from('work_logs').delete()
            .eq('id', inserted.id).eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
          if (rollbackError) throw new Error('La vinculación falló y no se pudo revertir el registro. Revisa Datos antes de reintentar: ' + rollbackError.message)
          throw new Error('No se pudo vincular las tareas: ' + linksError.message)
        }
      }
      window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
      setOpen(false)
      setForm(defaultForm())
      setSelectedTaskIds([])
      setQuery('')
      setNotice('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo registrar la actividad.')
    } finally {
      setSaving(false)
    }
  }

  if (hidden) return null

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(''); setNotice(''); setOpen(true) }}
        className="fixed bottom-6 right-4 z-40 inline-flex min-h-12 items-center gap-2 rounded-full bg-brand-600 px-5 py-3 text-sm font-semibold text-[var(--color-brand-contrast)] shadow-lg hover:bg-brand-700 sm:right-7"
        aria-label="Registrar actividad"
        aria-haspopup="dialog"
      >
        <Plus size={19} aria-hidden="true" /> Actividad
      </button>

      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:p-5" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setOpen(false) }}>
          <form
            onSubmit={event => void save(event)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="quicklog-dialog-title"
            className="flex max-h-[min(92dvh,800px)] w-full max-w-[580px] flex-col overflow-hidden rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xl"
          >
            <header className="flex shrink-0 items-start justify-between gap-3 bg-[#202630] px-5 py-4 text-white">
              <div>
                <h2 id="quicklog-dialog-title" className="text-base font-semibold">Registrar actividad realizada</h2>
                <p className="mt-1 text-xs text-slate-300">Registra tus horas reales y relaciona las tareas en las que trabajaste.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} disabled={saving}
                className="rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Cerrar ventana">
                <X size={19} />
              </button>
            </header>

            <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  Fecha de la actividad
                  <input type="date" className="input-base mt-1" required value={form.date}
                    onChange={event => setForm(current => ({ ...current, date: event.target.value }))} />
                </label>
                <div>
                  <span className="block text-sm font-medium">Modalidad</span>
                  <div className="mt-1 flex min-h-10 rounded-lg bg-[var(--bg-subtle)] p-1" role="group" aria-label="Modalidad">
                    {[false, true].map(inPerson => (
                      <button type="button" key={String(inPerson)}
                        onClick={() => setForm(current => ({ ...current, isInPerson: inPerson }))}
                        aria-pressed={form.isInPerson === inPerson}
                        className={'flex-1 rounded-md px-2 py-2 text-xs font-medium ' +
                          (form.isInPerson === inPerson ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]')}
                      >{inPerson ? 'Presencial' : 'Remoto'}</button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-subtle)]/40 p-3">
                <div className="grid grid-cols-3 gap-2">
                  <label className="block text-xs font-medium">
                    Hora inicio
                    <input type="time" className="input-base mt-1 px-2" value={form.start} required
                      onChange={event => setForm(current => ({ ...current, start: event.target.value }))} />
                  </label>
                  <label className="block text-xs font-medium">
                    Hora término
                    <input type="time" className="input-base mt-1 px-2" value={form.end} required
                      onChange={event => setForm(current => ({ ...current, end: event.target.value }))} />
                  </label>
                  <label className="block text-xs font-medium">
                    Colación (min)
                    <input type="number" min="0" max="1440" step="1" className="input-base mt-1 px-2" value={form.breakMinutes}
                      onChange={event => setForm(current => ({ ...current, breakMinutes: Number(event.target.value) }))} />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-soft)] pt-3">
                  <span className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"><Clock3 size={14} /> Tiempo real trabajado</span>
                  <strong className="rounded-md border border-[var(--border-soft)] bg-[var(--bg-card)] px-2.5 py-1 text-sm">{formatHours(hours)} h</strong>
                </div>
              </div>

              <label className="block text-sm font-medium">
                Descripción general de lo realizado
                <textarea rows={2} value={form.description} required
                  onChange={event => setForm(current => ({ ...current, description: event.target.value }))}
                  className="input-base mt-1 resize-y"
                  placeholder="Ej.: Trabajé en el desarrollo del sistema, integración de API y pruebas..." />
                <span className="mt-1 block text-xs font-normal text-[var(--text-secondary)]">La descripción no genera tareas ni actividades adicionales.</span>
              </label>

              <details className="rounded-lg border border-[var(--border-soft)]">
                <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-[var(--text-secondary)]">Categoría (opcional)</summary>
                <div className="border-t border-[var(--border-soft)] p-3">
                  <label className="block text-xs font-medium">Tipo de actividad
                    <select className="input-base mt-1" value={form.category}
                      onChange={event => setForm(current => ({ ...current, category: event.target.value }))}>
                      {['Otro', 'Desarrollo', 'Reunión', 'Documentación', 'Investigación', 'Testing'].map(category => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </details>

              <section aria-label="Tareas realizadas" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Tareas realizadas <span className="font-normal text-[var(--text-secondary)]">(opcional · {selectedTaskIds.length} seleccionadas)</span></h3>
                  <button type="button" onClick={() => setCreatingTask(value => !value)} className="text-xs font-medium text-brand-600 hover:underline">
                    + Crear tarea nueva
                  </button>
                </div>
                {creatingTask && (
                  <div className="flex flex-wrap gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--bg-subtle)] p-3">
                    <label className="min-w-[160px] flex-1 text-xs">Nombre de la tarea
                      <input className="input-base mt-1" value={newTaskTitle}
                        onChange={event => setNewTaskTitle(event.target.value)} placeholder="Ej.: Corregir validaciones" />
                    </label>
                    <button type="button" disabled={creating || !newTaskTitle.trim()} onClick={() => void createTask()}
                      className="btn-primary self-end disabled:opacity-50">{creating ? 'Creando...' : 'Añadir tarea'}</button>
                  </div>
                )}
                <div className="overflow-hidden rounded-xl border border-[var(--border-soft)]">
                  <div className="relative border-b border-[var(--border-soft)]">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
                    <input type="search" className="w-full bg-[var(--bg-card)] py-2.5 pl-9 pr-3 text-sm outline-offset-[-2px]"
                      placeholder="Buscar una tarea existente..." aria-label="Buscar tarea" value={query}
                      onChange={event => setQuery(event.target.value)} />
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-[var(--border-soft)]">
                    {visibleTasks.length ? visibleTasks.map(task => (
                      <label key={task.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-[var(--bg-subtle)]">
                        <input type="checkbox" checked={selectedTaskIds.includes(task.id)}
                          onChange={() => toggleTask(task.id)} />
                        <span className="min-w-0 flex-1 truncate">{task.title}</span>
                        <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                          {task.status === 'done' ? 'Completada' : task.status === 'doing' ? 'En progreso' : 'Pendiente'}
                        </span>
                      </label>
                    )) : <p className="px-3 py-4 text-sm text-[var(--text-secondary)]">No se encontraron tareas. Puedes registrar la actividad sin vincular ninguna.</p>}
                  </div>
                </div>
                {selectedTaskIds.length > 0 && <p className="text-xs text-[var(--text-secondary)]">Las {formatHours(hours)} horas se contarán una sola vez, aunque selecciones varias tareas.</p>}
              </section>

              {notice && <p role="status" className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-sm">{notice}</p>}
              {error && <p role="alert" className="rounded-lg border border-red-500/40 px-3 py-2 text-sm text-red-600">{error}</p>}
            </div>
            <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border-soft)] bg-[var(--bg-card)] px-5 py-3">
              <button type="button" className="btn-ghost min-h-10" disabled={saving} onClick={() => setOpen(false)}>Cancelar</button>
              <button type="submit" className="btn-primary min-h-10" disabled={saving || !hours || !form.description.trim()}>
                {saving ? 'Guardando...' : 'Guardar actividad (' + formatHours(hours) + ' h)'}
              </button>
            </footer>
          </form>
        </div>
      )}
    </>
  )
}
