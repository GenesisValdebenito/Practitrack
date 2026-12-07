import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

type Task = {
  id: string
  title: string
  log_id: string | null
}
type Log = {
  id: string
  date: string
  task_description: string
  hours_worked: number
}
type Props = {
  activePracticeId: string | null | undefined
}

export default function WorkLogReconciler({ activePracticeId }: Props) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [logs, setLogs] = useState<Log[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [taskId, setTaskId] = useState('')
  const [logId, setLogId] = useState('')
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
      const [taskResult, logResult] = await Promise.all([
        supabase.from('tasks').select('id,title,log_id')
          .eq('user_id', auth.user.id)
          .eq('practice_id', activePracticeId)
          .is('deleted_at', null)
          .order('title'),
        supabase.from('work_logs').select('id,date,task_description,hours_worked')
          .eq('user_id', auth.user.id)
          .eq('practice_id', activePracticeId)
          .order('date', { ascending: false }),
      ])
      if (taskResult.error) {
        throw new Error('No se pudo consultar la relación tasks.log_id. ' +
          'Comprueba que esta columna exista en el proyecto Supabase de PractiTrack. ' + taskResult.error.message)
      }
      if (logResult.error) throw logResult.error
      setTasks((taskResult.data ?? []) as Task[])
      setLogs((logResult.data ?? []) as Log[])
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo consultar las relaciones.')
    } finally {
      setLoading(false)
    }
  }, [activePracticeId, version])

  useEffect(() => { void load() }, [load])

  const logMap = useMemo(() => new Map(logs.map(log => [log.id, log])), [logs])
  const linked = tasks.filter(task => task.log_id && logMap.has(task.log_id))
  const linkedIds = new Set(linked.map(task => task.log_id))
  const freeTasks = tasks.filter(task => !task.log_id || !logMap.has(task.log_id))
  const freeLogs = logs.filter(log => !linkedIds.has(log.id))
  const missingLogs = tasks.filter(task => task.log_id && !logMap.has(task.log_id))
  const selectedTask = freeTasks.find(task => task.id === taskId)
  const selectedLog = freeLogs.find(log => log.id === logId)

  const updateLink = async (selectedTaskId: string, oldLogId: string | null, nextLogId: string | null) => {
    if (!activePracticeId || saving) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser()
      if (authError || !auth.user) throw new Error('Sesión no disponible.')
      const { data: taskData, error: taskError } = await supabase.from('tasks')
        .select('id,log_id')
        .eq('id', selectedTaskId)
        .eq('user_id', auth.user.id)
        .eq('practice_id', activePracticeId)
        .is('deleted_at', null)
        .maybeSingle()
      if (taskError) throw taskError
      if (!taskData) throw new Error('La tarea ya no está disponible.')
      if ((taskData.log_id ?? null) !== oldLogId) {
        throw new Error('La relación cambió desde la última consulta. Actualiza para continuar.')
      }
      if (nextLogId) {
        const { data: validLog, error: logError } = await supabase.from('work_logs')
          .select('id')
          .eq('id', nextLogId)
          .eq('user_id', auth.user.id)
          .eq('practice_id', activePracticeId)
          .maybeSingle()
        if (logError) throw logError
        if (!validLog) throw new Error('El registro de horas no pertenece a esta práctica.')
        const { data: alreadyLinked, error: linkError } = await supabase.from('tasks')
          .select('id')
          .eq('user_id', auth.user.id)
          .eq('practice_id', activePracticeId)
          .eq('log_id', nextLogId)
          .limit(1)
        if (linkError) throw linkError
        if (alreadyLinked?.some(item => item.id !== selectedTaskId)) {
          throw new Error('Este registro ya está vinculado a otra tarea.')
        }
      }
      let update = supabase.from('tasks')
        .update({ log_id: nextLogId })
        .eq('id', selectedTaskId)
        .eq('user_id', auth.user.id)
        .eq('practice_id', activePracticeId)
        .is('deleted_at', null)
      if (oldLogId) update = update.eq('log_id', oldLogId)
      else update = update.is('log_id', null)
      const { data: changed, error: updateError } = await update.select('id,log_id')
      if (updateError) throw updateError
      if (!changed?.length) {
        throw new Error('No se actualizó la relación; revisa los permisos o vuelve a cargar.')
      }
      setTaskId('')
      setLogId('')
      setNotice(nextLogId ? 'Registro vinculado a la tarea.' : 'Vínculo retirado; el registro de horas se conserva.')
      setVersion(current => current + 1)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo modificar la relación.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Conciliación de Tareas y Bitácora</h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--text-secondary)]">
            Asocia un registro real de horas con una tarea existente. Los cambios se reflejan desde ambas secciones.
            No se crean horas, fechas ni tareas artificiales.
          </p>
        </div>
        <button className="btn-ghost border border-[var(--border-soft)] text-sm"
          type="button" disabled={loading || saving} onClick={() => setVersion(value => value + 1)}>
          Actualizar
        </button>
      </div>
      <p className="mt-3 rounded-lg bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]">
        El campo existente <code>tasks.log_id</code> permite asociar un registro por tarea.
        Para varios registros de horas en una misma tarea se necesitará validar e implementar una relación uno-a-muchos en Supabase.
        Una coincidencia de nombres por sí sola no genera un vínculo.
      </p>
      {error && <p role="alert" className="mt-3 break-words rounded-lg border border-red-500/30 p-3 text-sm text-red-600">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-[var(--text-primary)]">{notice}</p>}
      {loading ? <p className="mt-4 text-sm text-[var(--text-secondary)]">Revisando vínculos…</p> : !error && <>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            ['Tareas', tasks.length],
            ['Registros reales', logs.length],
            ['Vinculados', linked.length],
            ['Sin vincular', freeLogs.length],
          ] as const).map(([label, value]) => (
            <div key={label} className="rounded-lg border border-[var(--border-soft)] p-3">
              <p className="text-xs text-[var(--text-secondary)]">{label}</p>
              <p className="mt-1 text-xl font-semibold">{value}</p>
            </div>
          ))}
        </div>
        {missingLogs.length > 0 && <p className="mt-3 text-sm text-amber-700">
          {missingLogs.length} tareas apuntan a registros que no están disponibles en esta práctica.
          No se modificarán automáticamente.
        </p>}
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="space-y-1.5 text-sm">
            <span className="block font-medium">Tarea sin vínculo</span>
            <select className="input-base w-full" value={taskId} onChange={event => setTaskId(event.target.value)} disabled={saving}>
              <option value="">Seleccionar tarea</option>
              {freeTasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="block font-medium">Registro de horas disponible</span>
            <select className="input-base w-full" value={logId} onChange={event => setLogId(event.target.value)} disabled={saving}>
              <option value="">Seleccionar registro</option>
              {freeLogs.map(log => <option key={log.id} value={log.id}>
                {log.date} · {log.task_description} · {log.hours_worked} h
              </option>)}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" disabled={!selectedTask || !selectedLog || saving || Boolean(selectedTask.log_id)} className="btn-primary"
            onClick={() => { if (selectedTask && selectedLog) void updateLink(selectedTask.id, null, selectedLog.id) }}>
            {saving ? 'Guardando…' : 'Vincular registro'}
          </button>
          <p className="text-xs text-[var(--text-secondary)]">
            Los registros que ya tienen un vínculo permanecen intactos.
          </p>
        </div>
        <div className="mt-5 border-t border-[var(--border-soft)] pt-4">
          <h3 className="mb-2 text-sm font-semibold">Relaciones existentes</h3>
          {linked.length ? <div className="max-h-64 space-y-2 overflow-y-auto">
            {linked.map(task => {
              const log = task.log_id ? logMap.get(task.log_id) : null
              if (!log) return null
              return (
                <div key={task.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-soft)] p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <Link to={'/tareas?tarea=' + encodeURIComponent(task.id)}
                      className="font-medium text-[var(--text-primary)] underline">{task.title}</Link>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">{log.date} · {log.task_description} · {log.hours_worked} h</p>
                  </div>
                  <button type="button" disabled={saving} className="btn-ghost text-xs"
                    onClick={() => void updateLink(task.id, task.log_id, null)}>Desvincular</button>
                </div>
              )
            })}
          </div> : <p className="text-sm text-[var(--text-secondary)]">Todavía no hay vínculos confirmados.</p>}
        </div>
      </>}
    </section>
  )
}
