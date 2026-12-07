import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { LOGS_CHANGED_EVENT } from './QuickLogWidget'

type WorkTask = { id: string; title: string; activity_id: string | null }
type WorkLog = {
  id: string
  date: string
  task_description: string | null
  hours_worked: number
  task_id: string | null
  activity_id: string | null
}

export default function WorkLogReconciler({ activePracticeId }: { activePracticeId?: string | null }) {
  const [tasks, setTasks] = useState<WorkTask[]>([])
  const [logs, setLogs] = useState<WorkLog[]>([])
  const [taskId, setTaskId] = useState('')
  const [logId, setLogId] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [version, setVersion] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setTasks([])
    setLogs([])
    if (!activePracticeId) {
      setLoading(false)
      return
    }
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser()
      if (authError || !auth.user) throw new Error('No se pudo verificar la sesión.')
      const [t, w] = await Promise.all([
        supabase.from('tasks').select('id,title,activity_id')
          .eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
          .is('deleted_at', null).order('title'),
        supabase.from('work_logs')
          .select('id,date,task_description,hours_worked,task_id,activity_id')
          .eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
          .order('date', { ascending: false }),
      ])
      if (t.error) throw t.error
      if (w.error) throw w.error
      setTasks((t.data ?? []) as WorkTask[])
      setLogs((w.data ?? []) as WorkLog[])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar los vínculos.')
    } finally {
      setLoading(false)
    }
  }, [activePracticeId, version])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const refresh = () => setVersion(current => current + 1)
    window.addEventListener(LOGS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(LOGS_CHANGED_EVENT, refresh)
  }, [])

  const taskMap = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks])
  const linkedLogs = logs.filter(log => log.task_id && taskMap.has(log.task_id))
  const freeLogs = logs.filter(log => !log.task_id || !taskMap.has(log.task_id))
  const taskHours = (id: string) =>
    linkedLogs.filter(log => log.task_id === id).reduce((sum, log) => sum + Number(log.hours_worked), 0)

  const link = async (log: WorkLog, nextTask: WorkTask | null) => {
    if (!activePracticeId || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser()
      if (authError || !auth.user) throw new Error('Sesión no disponible.')
      const { data: currentLog, error: readError } = await supabase.from('work_logs')
        .select('id,task_id,activity_id').eq('id', log.id)
        .eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
        .maybeSingle()
      if (readError) throw readError
      if (!currentLog || (currentLog.task_id ?? null) !== (log.task_id ?? null)) {
        throw new Error('Este registro cambió desde la última actualización. Recarga la información.')
      }
      if (nextTask) {
        const { data: validTask, error: taskError } = await supabase.from('tasks')
          .select('id,activity_id').eq('id', nextTask.id)
          .eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
          .is('deleted_at', null).maybeSingle()
        if (taskError) throw taskError
        if (!validTask) throw new Error('La tarea no está disponible en esta práctica.')
        if (currentLog.activity_id && validTask.activity_id &&
          currentLog.activity_id !== validTask.activity_id) {
          throw new Error('Este registro pertenece a otra actividad. Revísalo antes de cambiar su relación.')
        }
      }
      let update = supabase.from('work_logs').update(nextTask
        ? { task_id: nextTask.id, activity_id: nextTask.activity_id ?? currentLog.activity_id ?? null }
        : { task_id: null })
        .eq('id', log.id).eq('user_id', auth.user.id).eq('practice_id', activePracticeId)
      if (log.task_id) update = update.eq('task_id', log.task_id)
      else update = update.is('task_id', null)
      const { data: changed, error: updateError } = await update.select('id')
      if (updateError) throw updateError
      if (!changed?.length) throw new Error('No se actualizó el vínculo.')
      setNotice(nextTask ? 'Registro vinculado. Se conservaron sus horas y fecha.' : 'Registro desvinculado. Las horas se conservaron.')
      setLogId('')
      setVersion(current => current + 1)
      window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cambiar el vínculo.')
    } finally {
      setBusy(false)
    }
  }
  const selectedLog = freeLogs.find(log => log.id === logId)
  const selectedTask = tasks.find(task => task.id === taskId)

  return <section className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold">Conciliación de tareas y Bitácora</h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Una tarea puede tener varias jornadas reales. Los vínculos se consultan desde ambos módulos
          y se guardan sin inventar horas ni fechas.
        </p>
      </div>
      <button type="button" className="btn-ghost border border-[var(--border-soft)]"
        onClick={() => setVersion(v => v + 1)} disabled={busy}>Actualizar</button>
    </div>
    {error && <p role="alert" className="mt-3 rounded-lg border border-red-500/30 p-3 text-sm text-red-600">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
    {loading ? <p className="mt-4 text-sm text-[var(--text-secondary)]">Cargando vínculos…</p> : <>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([['Tareas', tasks.length],['Registros reales', logs.length],
           ['Vinculados', linkedLogs.length],['Sin vincular', freeLogs.length]] as const).map(([name,value]) =>
          <div key={name} className="rounded-lg border border-[var(--border-soft)] p-3">
            <p className="text-xs text-[var(--text-secondary)]">{name}</p>
            <p className="mt-1 text-xl font-semibold">{value}</p>
          </div>)}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Registro de horas sin tarea
          <select value={logId} className="input-base mt-1 w-full" onChange={e => setLogId(e.target.value)} disabled={busy}>
            <option value="">Seleccionar registro</option>
            {freeLogs.map(log => <option key={log.id} value={log.id}>
              {log.date} · {log.task_description} · {log.hours_worked} h
            </option>)}
          </select>
        </label>
        <label className="text-sm">Tarea de destino
          <select value={taskId} className="input-base mt-1 w-full" onChange={e => setTaskId(e.target.value)} disabled={busy}>
            <option value="">Seleccionar tarea</option>
            {tasks.map(task => <option key={task.id} value={task.id}>
              {task.title} · {taskHours(task.id).toFixed(2)} h registradas
            </option>)}
          </select>
        </label>
      </div>
      <button type="button" className="btn-primary mt-3" disabled={!selectedLog || !selectedTask || busy}
        onClick={() => { if (selectedLog && selectedTask) void link(selectedLog, selectedTask) }}>
        {busy ? 'Guardando…' : 'Vincular registro existente'}
      </button>
      <div className="mt-5 border-t border-[var(--border-soft)] pt-4">
        <h3 className="mb-2 text-sm font-semibold">Registros vinculados</h3>
        {linkedLogs.length ? <div className="max-h-72 space-y-2 overflow-y-auto">
          {linkedLogs.map(log => <div key={log.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-soft)] p-3 text-sm">
            <div className="min-w-0 flex-1">
              <Link to={'/tareas?tarea=' + encodeURIComponent(log.task_id ?? '')} className="font-medium underline">
                {taskMap.get(log.task_id ?? '')?.title ?? 'Tarea'}
              </Link>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {log.date} · {log.task_description} · {log.hours_worked} h
              </p>
            </div>
            <button type="button" className="btn-ghost text-xs" disabled={busy}
              onClick={() => void link(log, null)}>Desvincular</button>
          </div>)}
        </div> : <p className="text-sm text-[var(--text-secondary)]">Todavía no existen vínculos confirmados.</p>}
      </div>
      {freeLogs.length > 0 && <p className="mt-3 text-xs text-[var(--text-secondary)]">
        Los registros sin tarea se conservan. Asigna solo los que puedas identificar con certeza.
      </p>}
    </>}
  </section>
}
