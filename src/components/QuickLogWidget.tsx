import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { fmt } from '../lib/utils'

// Eventos globales para comunicarse con el resto de la app sin tocar su estado
export const LOGS_CHANGED_EVENT = 'worklogs:changed'
export const OPEN_QUICKLOG_EVENT = 'quicklog:open'

type TaskOption = { id: string; title: string; activity_id: string | null }
type ActivityOption = { id: string; title: string }

const CATEGORIES = ['Desarrollo', 'Reunión', 'Documentación', 'Investigación', 'Testing', 'Otro']

// Rutas donde el botón flotante NO se muestra
const HIDDEN_ON = ['/configuracion', '/perfil']

const emptyForm = () => ({
    date: fmt(new Date()),
    hours_worked: 1,
    task_description: '',
    category: 'Desarrollo',
    is_in_person: false,
})

export default function QuickLogWidget({ activePracticeId }: { activePracticeId?: string | null }) {
    const { pathname } = useLocation()
    const [open, setOpen] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [savedMsg, setSavedMsg] = useState(false)
    const [form, setForm] = useState(emptyForm)
    const [taskId, setTaskId] = useState('')
    const [activityId, setActivityId] = useState('')
    const [tasks, setTasks] = useState<TaskOption[]>([])
    const [activities, setActivities] = useState<ActivityOption[]>([])
    const [requestedTaskId, setRequestedTaskId] = useState('')

    const hidden = HIDDEN_ON.some((p) => pathname.startsWith(p))

    // Permite abrir el bloque desde otros lugares (ej. Dashboard)
    useEffect(() => {
        const onOpen = (event: Event) => {
            const detail = (event as CustomEvent<{ description?: string; taskId?: string }>).detail
            if (typeof detail?.description === 'string' && detail.description.trim()) {
                setForm(current => ({ ...current, task_description: detail.description!.trim() }))
            }
            setRequestedTaskId(detail?.taskId ?? '')
            setTaskId(detail?.taskId ?? '')
            setOpen(true)
        }
        window.addEventListener(OPEN_QUICKLOG_EVENT, onOpen)
        return () => window.removeEventListener(OPEN_QUICKLOG_EVENT, onOpen)
    }, [])

    // Cargar opciones de la práctica activa, sin cruzar usuarios ni prácticas.
    useEffect(() => {
        let active = true
        setTasks([])
        setActivities([])
        setTaskId('')
        setActivityId('')
        if (!activePracticeId) return
        const load = async () => {
            const { data: auth } = await supabase.auth.getUser()
            if (!auth.user || !active) return
            const [t, a] = await Promise.all([
                supabase.from('tasks').select('id,title,activity_id')
                    .eq('user_id', auth.user.id).eq('practice_id', activePracticeId).is('deleted_at', null),
                supabase.from('activities').select('id,title')
                    .eq('user_id', auth.user.id).eq('practice_id', activePracticeId),
            ])
            if (!active) return
            if (t.error || a.error) {
                setError(t.error?.message ?? a.error?.message ?? 'No se pudieron cargar las tareas.')
                return
            }
            const taskRows = (t.data ?? []) as TaskOption[]
            setTasks(taskRows)
            setActivities((a.data ?? []) as ActivityOption[])
            if (requestedTaskId && taskRows.some(task => task.id === requestedTaskId)) {
                setTaskId(requestedTaskId)
                setActivityId(taskRows.find(task => task.id === requestedTaskId)?.activity_id ?? '')
            }
        }
        void load()
        return () => { active = false }
    }, [activePracticeId, requestedTaskId, open])

    // Esc cierra el bloque
    useEffect(() => {
        if (!open) return
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [open])

    useEffect(() => {
        if (!savedMsg) return
        const t = setTimeout(() => setSavedMsg(false), 2000)
        return () => clearTimeout(t)
    }, [savedMsg])

    if (hidden) return null

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError('')
        setSaving(true)
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) {
            setSaving(false)
            return setError('Sesión no válida')
        }if (!activePracticeId) {
    setSaving(false)
    return setError('Selecciona una práctica para registrar horas.')
}
let linkedActivityId: string | null = activityId || null
if (taskId) {
    const { data: selected, error: taskError } = await supabase.from('tasks')
        .select('id,activity_id').eq('id', taskId)
        .eq('user_id', user.id).eq('practice_id', activePracticeId)
        .is('deleted_at', null).maybeSingle()
    if (taskError || !selected) {
        setSaving(false)
        return setError(taskError?.message ?? 'La tarea no pertenece a esta práctica.')
    }
    linkedActivityId = selected.activity_id ?? null
} else if (linkedActivityId) {
    const { data: activity, error: activityError } = await supabase.from('activities')
        .select('id').eq('id', linkedActivityId)
        .eq('user_id', user.id).eq('practice_id', activePracticeId).maybeSingle()
    if (activityError || !activity) {
        setSaving(false)
        return setError(activityError?.message ?? 'La actividad no pertenece a esta práctica.')
    }
}
const { error } = await supabase.from('work_logs').insert({
    user_id: user.id, practice_id: activePracticeId, ...form,
    task_id: taskId || null, activity_id: linkedActivityId,
})
        
        setSaving(false)
        if (error) return setError(error.message)

        // Mantiene fecha, categoría y modalidad para registrar varias actividades seguidas
        setForm({ ...form, task_description: '', hours_worked: 1 })
        setSavedMsg(true)
        window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
    }

    return (
        // El contenedor no captura clics: solo el botón y el panel son interactivos,
        // así el resto de la plataforma sigue usable mientras el bloque está abierto.
        <div className="fixed bottom-[4.5rem] right-4 md:bottom-6 md:right-6 z-40 flex flex-col items-end gap-3 pointer-events-none">
            {open && (
                <form
                    onSubmit={submit}
                    className="pointer-events-auto w-[min(22rem,calc(100vw-2rem))] max-h-[calc(100vh-10rem)] overflow-y-auto bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-soft)] rounded-xl shadow-2xl p-4 space-y-3 animate-slide-up"
                    role="dialog"
                    aria-label="Agregar actividad"
                >
                    <div className="flex items-center justify-between">
                        <h2 className="font-semibold text-sm">Agregar actividad</h2>
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-lg leading-none px-1"
                            aria-label="Cerrar"
                        >
                            ×
                        </button>
                    </div>

                    <div>
                        <label className="text-xs font-medium text-[var(--text-secondary)] mb-1 block">Descripción</label>
                        <input
                            value={form.task_description}
                            onChange={(e) => setForm({ ...form, task_description: e.target.value })}
                            className="input-base"
                            placeholder="¿Qué hiciste?"
                            required
                            autoFocus
                        />
                    </div>

                    <div className="space-y-2">
                        <label className="block text-xs font-medium text-[var(--text-secondary)]">Vincular a tarea (opcional)
                            <select className="input-base mt-1 w-full" value={taskId} onChange={(e) => {
                                const value = e.target.value
                                setTaskId(value)
                                setRequestedTaskId(value)
                                const found = tasks.find(item => item.id === value)
                                if (found) setActivityId(found.activity_id ?? '')
                            }}>
                                <option value="">Sin tarea específica</option>
                                {tasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                            </select>
                        </label>
                        <label className="block text-xs font-medium text-[var(--text-secondary)]">Actividad organizativa (opcional)
                            <select className="input-base mt-1 w-full" value={taskId ? tasks.find(t => t.id === taskId)?.activity_id ?? '' : activityId}
                                disabled={Boolean(taskId)} onChange={(e) => setActivityId(e.target.value)}>
                                <option value="">Sin actividad</option>
                                {activities.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                            </select>
                        </label>
                        <p className="text-xs text-[var(--text-secondary)]">Las horas se registran solo después de guardar este formulario.</p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-xs font-medium text-[var(--text-secondary)] mb-1 block">Fecha</label>
                            <input
                                type="date"
                                value={form.date}
                                onChange={(e) => setForm({ ...form, date: e.target.value })}
                                className="input-base"
                                required
                            />
                        </div>
                        <div>
                            <label className="text-xs font-medium text-[var(--text-secondary)] mb-1 block">Horas</label>
                            <input
                                type="number"
                                step="0.25"
                                min="0.25"
                                max="24"
                                value={form.hours_worked}
                                onChange={(e) => setForm({ ...form, hours_worked: Number(e.target.value) })}
                                className="input-base"
                                required
                            />
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-medium text-[var(--text-secondary)] mb-1 block">Categoría</label>
                        <select
                            value={form.category}
                            onChange={(e) => setForm({ ...form, category: e.target.value })}
                            className="input-base"
                        >
                            {CATEGORIES.map((c) => (
                                <option key={c} value={c}>{c}</option>
                            ))}
                        </select>
                    </div>

                    <div className="flex gap-2">
                        {[true, false].map((v) => (
                            <button
                                key={String(v)}
                                type="button"
                                onClick={() => setForm({ ...form, is_in_person: v })}
                                className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${form.is_in_person === v
                                    ? 'bg-brand-600 text-white'
                                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                                    }`}
                            >
                                {v ? 'Presencial' : 'Remoto'}
                            </button>
                        ))}
                    </div>

                    {error && (
                        <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>
                    )}

                    <button type="submit" disabled={saving} className="btn-primary w-full">
                        {saving ? 'Guardando...' : savedMsg ? '✓ Guardado' : 'Guardar actividad'}
                    </button>
                </form>
            )}

            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="pointer-events-auto flex items-center gap-2 rounded-full bg-brand-600 hover:bg-brand-700 text-white shadow-lg px-4 py-3 text-sm font-medium transition-colors"
                aria-expanded={open}
                aria-label={open ? 'Cerrar bloque de actividades' : 'Agregar actividad'}
            >
                <span className="text-lg leading-none">{open ? '×' : '+'}</span>
                {!open && <span>Actividad</span>}
            </button>
        </div>
    )
}
