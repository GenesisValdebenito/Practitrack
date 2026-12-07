
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Clock3, Plus, Pencil, ListChecks } from 'lucide-react'
import { exportExcel, exportPdf } from '../lib/exportLogs'
import { supabase } from '../lib/supabase'
import { useProfile } from '../hooks/useProfile'
import { LOGS_CHANGED_EVENT, OPEN_QUICKLOG_EVENT } from '../components/QuickLogWidget'
import TaskTrash from '../components/TaskTrash'
import DataImporter from '../components/DataImporter'
import ConnectedWorkView from '../components/ConnectedWorkView'

type DataProps = {
    activePracticeId: string | null
}

type Log = {
    id: string
    date: string
    hours_worked: number
    task_description: string
    category: string
    is_in_person: boolean
    task_id?: string | null
    activity_id?: string | null
    start_time?: string | null
    end_time?: string | null
    break_minutes?: number | null
}

type ModalityFilter = 'all' | 'in_person' | 'remote'

const CATEGORIES = [
    'Todas',
    'Desarrollo',
    'Reunión',
    'Documentación',
    'Investigación',
    'Testing',
    'Otro',
]

export default function Data({ activePracticeId }: DataProps) {
    const { profile } = useProfile()

    const [logs, setLogs] = useState<Log[]>([])
    const [taskLinks, setTaskLinks] = useState<Record<string, { id: string; title: string }[]>>({})
    const [availableTasks, setAvailableTasks] = useState<{ id: string; title: string }[]>([])
    const [editTaskIds, setEditTaskIds] = useState<string[]>([])
    const [loadingLogs, setLoadingLogs] = useState(true)

    // Filtros
    const [searchQuery, setSearchQuery] = useState('')
    const [selectedCategory, setSelectedCategory] = useState('Todas')
    const [selectedModality, setSelectedModality] =
        useState<ModalityFilter>('all')
    const [sortOrder, setSortOrder] =
        useState<'desc' | 'asc'>('desc')
    const [showOnlyLatest5, setShowOnlyLatest5] = useState(true)

    // Edición y eliminación
    const [editingLog, setEditingLog] = useState<Log | null>(null)
    const [savingEdit, setSavingEdit] = useState(false)
    const [deletingId, setDeletingId] = useState<string | null>(null)
    const [showTrash, setShowTrash] = useState(false)
    const [loadError, setLoadError] = useState('')
    const [reloadKey, setReloadKey] = useState(0)
    const [view, setView] = useState<'bitacora' | 'trabajo' | 'importar'>('bitacora')

    useEffect(() => {
        let cancelled = false

        const loadLogs = async () => {
            setLoadingLogs(true)
            setLoadError('')

            const {
                data: { user },
                error: authError,
            } = await supabase.auth.getUser()

            if (cancelled) return

            if (authError || !user) {
                setLogs([])
                setLoadError('No se pudo verificar tu sesión.')
                setLoadingLogs(false)
                return
            }

            let query = supabase
                .from('work_logs')
                .select('*')
                .eq('user_id', user.id)
                .order('date', { ascending: false })

            if (activePracticeId) {
                query = query.eq('practice_id', activePracticeId)
            } else {
                setLogs([])
                setLoadingLogs(false)
                return
            }

            const { data, error } = await query

            if (cancelled) return

            if (error) {
                setLoadError(error.message)
                setLogs([])
            } else {
                setLogs((data ?? []) as Log[])
                // Los vínculos son independientes de las horas para no multiplicar los totales.
                const logIds = (data ?? []).map(log => log.id)
                const links: Record<string, { id: string; title: string }[]> = {}
                if (logIds.length && activePracticeId) {
                    const { data: mapping, error: mappingError } = await supabase.from('work_log_tasks')
                        .select('work_log_id,task_id')
                        .eq('user_id', user.id).eq('practice_id', activePracticeId)
                    const { data: namedTasks, error: tasksError } = await supabase.from('tasks')
                        .select('id,title')
                        .eq('user_id', user.id).eq('practice_id', activePracticeId)
                    if (!mappingError && !tasksError) {
                        if (!cancelled) setAvailableTasks(namedTasks ?? [])
                        const names = new Map((namedTasks ?? []).map(task => [task.id, task.title]))
                        for (const link of mapping ?? []) {
                            if (!logIds.includes(link.work_log_id)) continue
                            if (!links[link.work_log_id]) links[link.work_log_id] = []
                            links[link.work_log_id].push({ id: link.task_id, title: names.get(link.task_id) ?? 'Tarea eliminada' })
                        }
                    }
                }
                if (!cancelled) setTaskLinks(links)
            }

            setLoadingLogs(false)
        }

        void loadLogs()

        return () => {
            cancelled = true
        }
    }, [activePracticeId, reloadKey])

    useEffect(() => {
        const onChange = () => setReloadKey(value => value + 1)
        window.addEventListener(LOGS_CHANGED_EVENT, onChange)
        return () => window.removeEventListener(LOGS_CHANGED_EVENT, onChange)
    }, [])

    // Guardar edición
    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!editingLog || !activePracticeId) return

        if (
            !editingLog.task_description.trim() ||
            !editingLog.date ||
            !Number.isFinite(Number(editingLog.hours_worked)) ||
            Number(editingLog.hours_worked) <= 0 ||
            Number(editingLog.hours_worked) > 24
        ) {
            alert('Revisa la descripción, fecha y horas (mayores que 0 y hasta 24).')
            return
        }

        setSavingEdit(true)

        try {
            const {
                data: { user },
                error: authError,
            } = await supabase.auth.getUser()

            if (authError || !user) {
                throw new Error('Sesión no disponible.')
            }

            const { data, error } = await supabase
                .from('work_logs')
                .update({
                    date: editingLog.date,
                    hours_worked: Number(editingLog.hours_worked),
                    task_description: editingLog.task_description.trim(),
                    category: editingLog.category,
                    is_in_person: editingLog.is_in_person,
                    task_id: editTaskIds[0] ?? null,
                })
                .eq('id', editingLog.id)
                .eq('user_id', user.id)
                .eq('practice_id', activePracticeId)
                .select('id')

            if (error) throw error
            if (!data?.length) {
                throw new Error('No se encontró el registro para actualizar.')
            }

            // Guardar los vínculos de tareas sin duplicar ni repartir el total de horas.
            const previousIds = (taskLinks[editingLog.id] ?? []).map(task => task.id)
            const additions = editTaskIds.filter(id => !previousIds.includes(id))
            const removals = previousIds.filter(id => !editTaskIds.includes(id))
            if (additions.length) {
                const { error: linkError } = await supabase.from('work_log_tasks').insert(
                    additions.map(taskId => ({ work_log_id: editingLog.id, task_id: taskId,
                        user_id: user.id, practice_id: activePracticeId }))
                )
                if (linkError) throw new Error('No se pudieron vincular las nuevas tareas: ' + linkError.message)
            }
            if (removals.length) {
                const { error: unlinkError } = await supabase.from('work_log_tasks').delete()
                    .eq('work_log_id', editingLog.id).eq('user_id', user.id).eq('practice_id', activePracticeId)
                    .in('task_id', removals)
                if (unlinkError) throw new Error('No se pudieron quitar las tareas: ' + unlinkError.message)
            }

            setLogs(prev =>
                prev.map(log =>
                    log.id === editingLog.id
                        ? { ...editingLog }
                        : log
                )
            )

            setEditingLog(null)
            window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
        } catch (error) {
            alert(
                'Error al guardar: ' +
                (error instanceof Error ? error.message : 'Inténtalo de nuevo.')
            )
        } finally {
            setSavingEdit(false)
        }
    }

    // Eliminar registro
    const handleDeleteLog = async (id: string) => {
        if (!activePracticeId) return

        if (!window.confirm(
            '¿Estás seguro de que deseas eliminar este registro de bitácora?'
        )) {
            return
        }

        setDeletingId(id)

        try {
            const {
                data: { user },
                error: authError,
            } = await supabase.auth.getUser()

            if (authError || !user) {
                throw new Error('Sesión no disponible.')
            }

            const { data, error } = await supabase
                .from('work_logs')
                .delete()
                .eq('id', id)
                .eq('user_id', user.id)
                .eq('practice_id', activePracticeId)
                .select('id')

            if (error) throw error
            if (!data?.length) {
                throw new Error('No se encontró el registro para eliminar.')
            }

            setLogs(prev => prev.filter(log => log.id !== id))
            window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
        } catch (error) {
            alert(
                'Error al eliminar: ' +
                (error instanceof Error ? error.message : 'Inténtalo de nuevo.')
            )
        } finally {
            setDeletingId(null)
        }
    }

    // Métricas
    const metrics = useMemo(() => {
        const totalHours = logs.reduce(
            (sum, log) => sum + Number(log.hours_worked || 0),
            0
        )

        const inPersonHours = logs
            .filter(log => log.is_in_person)
            .reduce(
                (sum, log) => sum + Number(log.hours_worked || 0),
                0
            )

        const remoteHours = totalHours - inPersonHours
        const requiredHours = profile?.required_hours || 360

        const percentage = requiredHours > 0
            ? Math.min((totalHours / requiredHours) * 100, 100)
            : 0

        const remainingHours = Math.max(
            0,
            requiredHours - totalHours
        )

        const byCategory = logs.reduce((acc, log) => {
            const category = log.category || 'Otro'
            acc[category] =
                (acc[category] || 0) +
                Number(log.hours_worked || 0)
            return acc
        }, {} as Record<string, number>)

        const uniqueDays = new Set(
            logs.map(log => log.date)
        ).size

        const avgPerDay = uniqueDays > 0
            ? (totalHours / uniqueDays).toFixed(1)
            : '0'

        return {
            totalHours: Math.round(totalHours * 10) / 10,
            inPersonHours: Math.round(inPersonHours * 10) / 10,
            remoteHours: Math.round(remoteHours * 10) / 10,
            requiredHours,
            percentage: percentage.toFixed(1),
            remainingHours: Math.round(remainingHours * 10) / 10,
            totalEntries: logs.length,
            uniqueDays,
            avgPerDay,
            byCategory,
        }
    }, [logs, profile])

    // Filtros de bitácora
    const filteredLogs = useMemo(() => {
        return [...logs]
            .filter(log => {
                if (
                    selectedCategory !== 'Todas' &&
                    log.category !== selectedCategory
                ) {
                    return false
                }

                if (
                    selectedModality === 'in_person' &&
                    !log.is_in_person
                ) {
                    return false
                }

                if (
                    selectedModality === 'remote' &&
                    log.is_in_person
                ) {
                    return false
                }

                const query = searchQuery.trim().toLowerCase()

                if (query) {
                    const matchesDescription =
                        log.task_description?.toLowerCase().includes(query)

                    const matchesDate = log.date?.includes(query)

                    const matchesCategory =
                        log.category?.toLowerCase().includes(query)

                    if (
                        !matchesDescription &&
                        !matchesDate &&
                        !matchesCategory
                    ) {
                        return false
                    }
                }

                return true
            })
            .sort((a, b) =>
                sortOrder === 'asc'
                    ? a.date.localeCompare(b.date)
                    : b.date.localeCompare(a.date)
            )
    }, [
        logs,
        selectedCategory,
        selectedModality,
        searchQuery,
        sortOrder,
    ])

    const displayedLogs = useMemo(
        () => showOnlyLatest5
            ? filteredLogs.slice(0, 5)
            : filteredLogs,
        [filteredLogs, showOnlyLatest5]
    )

    return (
        <div className="space-y-6">

            {/* Encabezado y acceso al registro central */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                        {view === 'importar' ? 'Importar datos' : 'Datos y registro de actividades'}
                    </h1>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                        {view === 'importar'
                            ? 'Importa y revisa la información de tu práctica.'
                            : 'Historial real del trabajo realizado. Cada actividad suma exactamente sus horas una sola vez.'}
                    </p>
                </div>
                {view === 'bitacora' && <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="btn-ghost min-h-11 border border-[var(--border-soft)]" onClick={() => setShowTrash(value => !value)}>
                        {showTrash ? 'Ocultar papelera' : 'Papelera'}
                    </button>
                    <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_QUICKLOG_EVENT))}
                        className="btn-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-2">
                        <Plus size={16} aria-hidden="true" /> Registrar actividad
                    </button>
                </div>}
            </div>

            {/* Pestañas de la sección de datos */}
            <nav
                aria-label="Secciones de datos"
                className="no-print flex gap-1 overflow-x-auto border-b border-[var(--border-soft)]"
            >
                {([
                    ['bitacora', 'Bitácora · Horas reales'],
                    ['trabajo', 'Trabajo organizado'],
                    ['importar', 'Importar datos'],
                ] as const).map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => setView(id)}
                        className={`shrink-0 border-b-2 px-3 py-3 text-sm transition-colors ${view === id
                            ? 'border-[var(--color-brand-500)] font-semibold text-[var(--text-primary)]'
                            : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        aria-current={view === id ? 'page' : undefined}
                    >
                        {label}
                    </button>
                ))}
            </nav>

            {view === 'trabajo' && <ConnectedWorkView activePracticeId={activePracticeId} />}

            {view === 'bitacora' && (
                <>
            {/* Papelera */}
            {showTrash && (
                <TaskTrash activePracticeId={activePracticeId} />
            )}

            {/* Encabezado de impresión */}
            <div className="hidden print-only mb-6 border-b border-gray-300 pb-4">
                <div className="flex justify-between items-start gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900">
                            Informe de Práctica Profesional
                        </h1>

                        <p className="mt-1 text-sm text-gray-600">
                            {profile?.full_name || 'Estudiante'}
                            {' · '}
                            {profile?.career || 'Carrera'}
                            {' · '}
                            {profile?.institution || 'Institución'}
                        </p>

                        {profile?.company && (
                            <p className="text-xs text-gray-500">
                                Empresa: {profile.company}
                                {profile.supervisor
                                    ? ` · Supervisor: ${profile.supervisor}`
                                    : ''}
                            </p>
                        )}
                    </div>

                    <div className="text-right text-xs text-gray-500">
                        <p>Fecha de emisión:</p>
                        <p className="font-semibold text-gray-800">
                            {new Date().toLocaleDateString('es-CL')}
                        </p>
                    </div>
                </div>
            </div>

            {/* Vista resumida de actividades reales */}
            <section aria-label="Resumen de actividades" className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-4">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-[var(--text-secondary)]">Horas reales acumuladas</p>
                        <Clock3 size={17} className="text-[var(--text-secondary)]" aria-hidden="true" />
                    </div>
                    <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">{metrics.totalHours} <span className="text-sm font-normal text-[var(--text-secondary)]">horas</span></p>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">{metrics.remainingHours} h restantes de {metrics.requiredHours} h</p>
                </div>
                <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-4">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-[var(--text-secondary)]">Actividades registradas</p>
                        <CalendarDays size={17} className="text-[var(--text-secondary)]" aria-hidden="true" />
                    </div>
                    <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">{metrics.totalEntries}</p>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">Registros de trabajo, sin duplicar horas por tarea</p>
                </div>
                <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-4">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-[var(--text-secondary)]">Horas por modalidad</p>
                        <ListChecks size={17} className="text-[var(--text-secondary)]" aria-hidden="true" />
                    </div>
                    <div className="mt-2 space-y-1 text-sm">
                        <div className="flex justify-between gap-2"><span className="text-[var(--text-secondary)]">Presencial</span><strong>{metrics.inPersonHours} h</strong></div>
                        <div className="flex justify-between gap-2"><span className="text-[var(--text-secondary)]">Remoto</span><strong>{metrics.remoteHours} h</strong></div>
                    </div>
                </div>
            </section>

            {/* Actividades registradas: tarjetas compactas con detalle y acciones */}
            <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Historial de actividades ({filteredLogs.length})</h2>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Cada actividad suma sus horas una sola vez.</p>
                    </div>
                    <button type="button" onClick={() => setShowOnlyLatest5(value => !value)}
                        className="btn-ghost min-h-9 border border-[var(--border-soft)] text-xs">
                        {showOnlyLatest5 ? 'Ver todos' : 'Ver últimos 5'}
                    </button>
                </div>
                <details className="no-print rounded-lg border border-[var(--border-soft)] bg-[var(--bg-card)]">
                    <summary className="cursor-pointer px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)]">Buscar y filtrar actividades</summary>
                    <div className="grid gap-2 border-t border-[var(--border-soft)] p-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="sr-only" htmlFor="log-search">Buscar actividades</label>
                    <input id="log-search" type="search" className="input-base" placeholder="Buscar actividad..."
                        value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
                    <label className="sr-only" htmlFor="log-category">Categoría</label>
                    <select id="log-category" className="input-base" value={selectedCategory}
                        onChange={event => setSelectedCategory(event.target.value)}>
                        {CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
                    </select>
                    <label className="sr-only" htmlFor="log-modality">Modalidad</label>
                    <select id="log-modality" className="input-base" value={selectedModality}
                        onChange={event => setSelectedModality(event.target.value as ModalityFilter)}>
                        <option value="all">Todas las modalidades</option>
                        <option value="in_person">Presencial</option>
                        <option value="remote">Remoto</option>
                    </select>
                    <button type="button" className="btn-ghost min-h-10 border border-[var(--border-soft)] text-xs"
                        onClick={() => setSortOrder(value => value === 'desc' ? 'asc' : 'desc')}>
                        {sortOrder === 'desc' ? 'Más recientes primero' : 'Más antiguos primero'}
                    </button>
                    </div>
                </details>
                {loadError && <p role="alert" className="rounded-lg border border-red-500/30 p-3 text-sm text-red-600">{loadError}</p>}
                {loadingLogs ? <p className="py-6 text-sm text-[var(--text-secondary)]">Cargando actividades...</p>
                    : !displayedLogs.length ? <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-8 text-center text-sm text-[var(--text-secondary)]">No hay actividades que coincidan con los filtros.</div>
                    : <div className="space-y-3">
                        {displayedLogs.map(log => {
                            const linkedTasks = taskLinks[log.id] ?? []
                            const displayTasks = linkedTasks.length ? linkedTasks : log.task_id
                                ? [{ id: log.task_id, title: 'Ver tarea relacionada' }] : []
                            const formattedDate = new Date(log.date + 'T12:00:00').toLocaleDateString('es-CL', {
                                day: 'numeric', month: 'long', year: 'numeric',
                            })
                            return (
                                <article key={log.id} className="flex flex-col gap-4 rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-4 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0 flex-1 space-y-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{formattedDate}</h3>
                                            <span className="rounded-md border border-[var(--border-soft)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
                                                {log.is_in_person ? 'Presencial' : 'Remoto'}
                                            </span>
                                            {log.start_time && log.end_time && <span className="text-xs text-[var(--text-secondary)]">
                                                {log.start_time.slice(0,5)} – {log.end_time.slice(0,5)}
                                                {log.break_minutes ? ' (' + log.break_minutes + ' min colación)' : ''}
                                            </span>}
                                        </div>
                                        <p className="text-sm text-[var(--text-primary)]">{log.task_description}</p>
                                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                            <span className="text-[var(--text-secondary)]">Tareas realizadas:</span>
                                            {displayTasks.length ? displayTasks.map(task => (
                                                <Link key={task.id} to={'/tareas?tarea=' + encodeURIComponent(task.id)}
                                                    className="rounded-md border border-[var(--border-soft)] bg-[var(--bg-subtle)] px-2 py-1 text-[var(--text-primary)] hover:border-[var(--border-strong)]">
                                                    {task.title}
                                                </Link>
                                            )) : <span className="italic text-[var(--text-muted)]">Sin tareas vinculadas</span>}
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                                        <div className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-subtle)] px-3 py-2 text-right">
                                            <span className="block text-[10px] font-medium text-[var(--text-secondary)]">Total trabajado</span>
                                            <strong className="text-base">{log.hours_worked} h</strong>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <button type="button" className="inline-flex min-h-9 items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                                onClick={() => {
                                                    setEditingLog(log)
                                                    setEditTaskIds((taskLinks[log.id] ?? []).map(task => task.id).concat(
                                                        log.task_id && !(taskLinks[log.id] ?? []).some(task => task.id === log.task_id) ? [log.task_id] : [],
                                                    ))
                                                }}>
                                                <Pencil size={13} aria-hidden="true" /> Ver / Editar
                                            </button>
                                            <button type="button" className="text-xs text-red-600 hover:underline"
                                                disabled={deletingId === log.id} onClick={() => void handleDeleteLog(log.id)}>
                                                {deletingId === log.id ? 'Eliminando...' : 'Eliminar'}
                                            </button>
                                        </div>
                                    </div>
                                </article>
                            )
                        })}
                    </div>}
            </section>

            {/* Modal de edición */}
            {editingLog && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print">
                    <div role="dialog" aria-modal="true" aria-label="Editar actividad" className="max-h-[90dvh] w-full max-w-[580px] space-y-4 overflow-y-auto rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-5 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-[var(--border-soft)] pb-3">
                            <h2 className="font-semibold text-primary">
                                Modificar registro
                            </h2>

                            <button
                                type="button"
                                onClick={() => setEditingLog(null)}
                                className="btn-ghost"
                                aria-label="Cerrar"
                            >
                                ×
                            </button>
                        </div>

                        <form
                            onSubmit={handleSaveEdit}
                            className="space-y-4"
                        >
                            <div>
                                <label className="mb-1 block text-xs font-medium text-secondary">
                                    Descripción
                                </label>

                                <textarea
                                    required
                                    value={editingLog.task_description}
                                    onChange={e =>
                                        setEditingLog({
                                            ...editingLog,
                                            task_description: e.target.value,
                                        })
                                    }
                                    className="input-base h-24 w-full text-sm"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-secondary">
                                        Fecha
                                    </label>

                                    <input
                                        required
                                        type="date"
                                        value={editingLog.date}
                                        onChange={e =>
                                            setEditingLog({
                                                ...editingLog,
                                                date: e.target.value,
                                            })
                                        }
                                        className="input-base w-full text-sm"
                                    />
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-medium text-secondary">
                                        Horas
                                    </label>

                                    <input
                                        required
                                        type="number"
                                        min="0.25"
                                        max="24"
                                        step="0.25"
                                        value={editingLog.hours_worked}
                                        onChange={e =>
                                            setEditingLog({
                                                ...editingLog,
                                                hours_worked: Number(e.target.value),
                                            })
                                        }
                                        className="input-base w-full text-sm"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-secondary">
                                        Categoría
                                    </label>

                                    <select
                                        value={editingLog.category}
                                        onChange={e =>
                                            setEditingLog({
                                                ...editingLog,
                                                category: e.target.value,
                                            })
                                        }
                                        className="input-base w-full text-sm"
                                    >
                                        {[
                                            ...new Set([
                                                ...CATEGORIES.filter(
                                                    category => category !== 'Todas'
                                                ),
                                                editingLog.category,
                                            ]),
                                        ].map(category => (
                                            <option
                                                key={category}
                                                value={category}
                                            >
                                                {category}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-medium text-secondary">
                                        Modalidad
                                    </label>

                                    <select
                                        value={
                                            editingLog.is_in_person
                                                ? 'presencial'
                                                : 'remoto'
                                        }
                                        onChange={e =>
                                            setEditingLog({
                                                ...editingLog,
                                                is_in_person:
                                                    e.target.value === 'presencial',
                                            })
                                        }
                                        className="input-base w-full text-sm"
                                    >
                                        <option value="presencial">
                                            Presencial
                                        </option>
                                        <option value="remoto">
                                            Remoto
                                        </option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <h3 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Tareas realizadas <span className="font-normal text-[var(--text-secondary)]">(opcional)</span></h3>
                                <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--border-soft)]">
                                    {availableTasks.length ? availableTasks.map(task => (
                                        <label key={task.id} className="flex cursor-pointer items-center gap-2 border-b border-[var(--border-soft)] px-3 py-2 text-sm last:border-b-0 hover:bg-[var(--bg-subtle)]">
                                            <input type="checkbox" checked={editTaskIds.includes(task.id)}
                                                onChange={() => setEditTaskIds(ids => ids.includes(task.id) ? ids.filter(id => id !== task.id) : [...ids, task.id])} />
                                            <span>{task.title}</span>
                                        </label>
                                    )) : <p className="p-3 text-xs text-[var(--text-secondary)]">No hay tareas disponibles. Puedes guardar sin vincular tareas.</p>}
                                </div>
                                <p className="mt-1 text-xs text-[var(--text-secondary)]">Vincular varias tareas no multiplica las horas de la actividad.</p>
                            </div>

                            <div className="flex justify-end gap-2 border-t border-[var(--border-soft)] pt-3">
                                <button
                                    type="button"
                                    onClick={() => setEditingLog(null)}
                                    className="btn-ghost"
                                >
                                    Cancelar
                                </button>

                                <button
                                    type="submit"
                                    disabled={savingEdit}
                                    className="btn-primary"
                                >
                                    {savingEdit
                                        ? 'Guardando...'
                                        : 'Guardar cambios'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Exportaciones disponibles sin ocupar el primer plano */}
            <details className="card no-print">
                <summary className="cursor-pointer text-sm font-semibold text-[var(--text-primary)]">Exportar actividades (Excel o PDF)</summary>
                <p className="mt-2 text-xs text-[var(--text-secondary)]">Descarga tu bitácora para respaldo o entrega.</p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <button
                        type="button"
                        onClick={() =>
                            profile && exportExcel(profile, logs)
                        }
                        disabled={!profile || logs.length === 0}
                        className="flex items-center gap-3 rounded-xl border border-[var(--border-soft)] p-4 text-left transition-colors hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                            XLS
                        </span>

                        <span>
                            <span className="block text-sm font-semibold text-primary">
                                Excel (.xlsx)
                            </span>
                            <span className="mt-1 block text-xs text-muted">
                                Ideal para análisis y cálculos
                            </span>
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() =>
                            profile && exportPdf(profile, logs)
                        }
                        disabled={!profile || logs.length === 0}
                        className="flex items-center gap-3 rounded-xl border border-[var(--border-soft)] p-4 text-left transition-colors hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-xs font-bold text-white">
                            PDF
                        </span>

                        <span>
                            <span className="block text-sm font-semibold text-primary">
                                Documento PDF
                            </span>
                            <span className="mt-1 block text-xs text-muted">
                                Informe listo para entregar
                            </span>
                        </span>
                    </button>
                </div>

                {logs.length === 0 && (
                    <p className="mt-3 text-center text-xs text-muted">
                        Registra horas primero para habilitar las exportaciones.
                    </p>
                )}
            </details>
                </>
            )}

            {view === 'importar' && (
                <div className="no-print mx-auto w-full max-w-3xl">
                    <DataImporter
                        activePracticeId={activePracticeId}
                        onImported={() => setReloadKey(key => key + 1)}
                    />
                </div>
            )}
        </div>
    )
}
