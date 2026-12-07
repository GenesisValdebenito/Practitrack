import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { supabase } from '../lib/supabase'
import { useProfile } from '../hooks/useProfile'
import { fmt, weekStart } from '../lib/utils'
import {
  LOGS_CHANGED_EVENT,
  OPEN_QUICKLOG_EVENT,
} from '../components/QuickLogWidget'

type Log = {
  date: string
  hours_worked: number
  task_description: string
}

type DashboardTask = {
  id: string
  title: string
  status: 'todo' | 'doing' | 'done'
  due_date: string | null
  activity_id: string | null
  created_at: string
}

type DashboardActivity = {
  id: string
  title: string
  epic_id: string | null
}

type DashboardEpic = {
  id: string
  name: string
}

type HeatDay = {
  date: string
  hours: number
}

type Props = {
  activePracticeId: string | null
}

const WIDE_BREAKPOINT = 1050
const FOUR_COLUMNS_BREAKPOINT = 640
const HEAT_OPACITY = [0, 0.25, 0.5, 0.75, 1]

function getHeatLevel(hours: number) {
  if (hours === 0) return 0
  if (hours < 2) return 1
  if (hours < 4) return 2
  if (hours < 6) return 3
  return 4
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string
  value: string
  sub?: string
}) {
  return (
    <div className="card animate-fade-in min-w-0">
      <p className="text-xs font-medium text-muted">
        {label}
      </p>

      <p className="mt-1 break-words text-2xl font-semibold tracking-tight text-primary">
        {value}
      </p>

      {sub && (
        <p className="mt-0.5 text-xs text-muted">
          {sub}
        </p>
      )}
    </div>
  )
}

function Heatmap({ weeks }: { weeks: HeatDay[][] }) {
  return (
    <div className="card flex h-full min-w-0 flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-primary">
          Últimos 365 días
        </h2>

        <div className="flex items-center gap-2 text-xs text-muted">
          <span>Menos</span>

          <div className="flex gap-0.5">
            <div className="h-3 w-3 rounded-sm bg-[var(--bg-subtle)]" />

            {[0.25, 0.5, 0.75, 1].map(opacity => (
              <div
                key={opacity}
                className="h-3 w-3 rounded-sm"
                style={{
                  backgroundColor: 'var(--color-brand-500)',
                  opacity,
                }}
              />
            ))}
          </div>

          <span>Más</span>
        </div>
      </div>

      <div className="flex flex-1 items-center overflow-x-auto p-[2px]">
        <div
          className="grid w-full min-w-[560px] grid-flow-col gap-[3px]"
          style={{
            gridTemplateRows: 'repeat(7, auto)',
            gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))`,
          }}
        >
          {weeks.flat().map(day => {
            const level = getHeatLevel(day.hours)

            return (
              <div
                key={day.date}
                title={`${day.date}: ${day.hours.toFixed(1)} h`}
                className="aspect-square w-full rounded-sm transition-all hover:ring-2 hover:ring-brand-400"
                style={
                  level === 0
                    ? {
                        backgroundColor: 'var(--bg-subtle)',
                      }
                    : {
                        backgroundColor: 'var(--color-brand-500)',
                        opacity: HEAT_OPACITY[level],
                      }
                }
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default function Dashboard({
  activePracticeId,
}: Props) {
  const { profile, loading } = useProfile()

  const [logs, setLogs] = useState<Log[]>([])
  const [pending, setPending] = useState(0)
  const [workTasks, setWorkTasks] = useState<DashboardTask[]>([])
  const [workActivities, setWorkActivities] = useState<DashboardActivity[]>([])
  const [workEpics, setWorkEpics] = useState<DashboardEpic[]>([])
  const [dataLoading, setDataLoading] = useState(true)
  const [dataError, setDataError] = useState('')

  const [layoutEl, setLayoutEl] =
    useState<HTMLDivElement | null>(null)

  const [layoutWidth, setLayoutWidth] = useState(0)

  useLayoutEffect(() => {
    if (!layoutEl) return

    setLayoutWidth(
      layoutEl.getBoundingClientRect().width,
    )

    const observer = new ResizeObserver(entries => {
      const entry = entries[0]

      if (entry) {
        setLayoutWidth(entry.contentRect.width)
      }
    })

    observer.observe(layoutEl)

    return () => observer.disconnect()
  }, [layoutEl])

  const wideContent = layoutWidth >= WIDE_BREAKPOINT
  const fourColumns =
    layoutWidth >= FOUR_COLUMNS_BREAKPOINT

  const loadData = useCallback(async () => {
    setDataLoading(true)
    setDataError('')

    // Limpiar inmediatamente los datos de la práctica
    // anterior mientras se carga la nueva.
    setLogs([])
    setPending(0)
    setWorkTasks([])
    setWorkActivities([])
    setWorkEpics([])

    if (!activePracticeId) {
      setDataLoading(false)
      return
    }

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser()

      const user = authData.user

      if (authError || !user) {
        throw new Error('No hay una sesión válida.')
      }

      const [logsResult, tasksResult, activitiesResult, epicsResult] =
        await Promise.all([
          supabase
            .from('work_logs')
            .select('date,hours_worked,task_description')
            .eq('user_id', user.id)
            .eq('practice_id', activePracticeId)
            .order('date', { ascending: false }),

          supabase
            .from('tasks')
            .select('id,title,status,due_date,activity_id,created_at')
            .eq('user_id', user.id)
            .eq('practice_id', activePracticeId)
            .is('deleted_at', null)
            .order('created_at', { ascending: false }),
          supabase
            .from('activities')
            .select('id,title,epic_id')
            .eq('user_id', user.id)
            .eq('practice_id', activePracticeId),
          supabase
            .from('epics')
            .select('id,name')
            .eq('user_id', user.id)
            .eq('practice_id', activePracticeId),
        ])

      if (logsResult.error) {
        throw logsResult.error
      }

      if (tasksResult.error) throw tasksResult.error
      if (activitiesResult.error) throw activitiesResult.error
      if (epicsResult.error) throw epicsResult.error

      const currentTasks = (tasksResult.data ?? []) as DashboardTask[]
      setLogs(logsResult.data ?? [])
      setWorkTasks(currentTasks)
      setWorkActivities((activitiesResult.data ?? []) as DashboardActivity[])
      setWorkEpics((epicsResult.data ?? []) as DashboardEpic[])
      setPending(currentTasks.filter(task => task.status !== 'done').length)
    } catch (error) {
      console.error(
        'Error al cargar Dashboard:',
        error,
      )

      setDataError(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los datos.',
      )
    } finally {
      setDataLoading(false)
    }
  }, [activePracticeId])

  useEffect(() => {
    void loadData()

    const handleLogsChanged = () => {
      void loadData()
    }

    window.addEventListener(
      LOGS_CHANGED_EVENT,
      handleLogsChanged,
    )

    return () => {
      window.removeEventListener(
        LOGS_CHANGED_EVENT,
        handleLogsChanged,
      )
    }
  }, [loadData])

  const streak = useMemo(() => {
    const days = new Set(
      logs.map(log => log.date),
    )

    let count = 0
    const date = new Date()

    while (days.has(fmt(date))) {
      count++
      date.setDate(date.getDate() - 1)
    }

    return count
  }, [logs])

  const heatmap = useMemo(() => {
    const byDay = new Map<string, number>()

    logs.forEach(log => {
      byDay.set(
        log.date,
        (byDay.get(log.date) ?? 0) +
          Number(log.hours_worked),
      )
    })

    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const start = new Date(today)
    start.setDate(start.getDate() - 364)

    const startDay = start.getDay()

    start.setDate(
      start.getDate() - ((startDay + 6) % 7),
    )

    const weeks: HeatDay[][] = []
    const cursor = new Date(start)

    while (cursor <= today) {
      const week: HeatDay[] = []

      for (let index = 0; index < 7; index++) {
        const key = fmt(cursor)

        week.push({
          date: key,
          hours: byDay.get(key) ?? 0,
        })

        cursor.setDate(cursor.getDate() + 1)
      }

      weeks.push(week)
    }

    return weeks
  }, [logs])

  if (loading || !profile || dataLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-64 rounded bg-[var(--bg-subtle)]" />
        <div className="h-20 rounded-xl bg-[var(--bg-subtle)]" />

        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map(item => (
            <div
              key={item}
              className="h-24 rounded-xl bg-[var(--bg-subtle)]"
            />
          ))}
        </div>

        <div className="h-32 rounded-xl bg-[var(--bg-subtle)]" />
      </div>
    )
  }

  if (dataError) {
    return (
      <div className="card space-y-3">
        <h2 className="font-semibold text-primary">
          No se pudo cargar el Dashboard
        </h2>

        <p className="text-sm text-muted">
          {dataError}
        </p>

        <button
          type="button"
          onClick={() => void loadData()}
          className="btn-primary"
        >
          Reintentar
        </button>
      </div>
    )
  }

  const required =
    Number(profile.required_hours) || 360

  const todayStr = fmt(new Date())

  const activePeriod =
    profile.availability_periods?.find(
      period =>
        period.start_date <= todayStr &&
        (!period.end_date ||
          period.end_date >= todayStr),
    )

  const target = activePeriod
    ? Number(activePeriod.hours_per_week)
    : Number(profile.weekly_hours_target) || 28

  const total = logs.reduce(
    (sum, log) =>
      sum + Number(log.hours_worked),
    0,
  )

  const percent =
    required > 0
      ? Math.min((total / required) * 100, 100)
      : 0

  const remaining = Math.max(required - total, 0)

  const thisWeek = logs
    .filter(
      log =>
        weekStart(log.date) ===
        weekStart(fmt(new Date())),
    )
    .reduce(
      (sum, log) =>
        sum + Number(log.hours_worked),
      0,
    )

  const end = new Date()

  if (
    profile.availability_periods &&
    profile.availability_periods.length > 0
  ) {
    let remainingHours = remaining
    const currentDay = new Date()

    currentDay.setHours(0, 0, 0, 0)

    let safety = 0

    while (
      remainingHours > 0 &&
      safety < 1000
    ) {
      safety++

      const currentStr = fmt(currentDay)

      const active =
        profile.availability_periods.find(
          period =>
            period.start_date <= currentStr &&
            (!period.end_date ||
              period.end_date >= currentStr),
        )

      const dailyHours = active
        ? Number(active.hours_per_week) / 7
        : target / 7

      remainingHours -= dailyHours

      if (remainingHours > 0) {
        currentDay.setDate(
          currentDay.getDate() + 1,
        )
      }
    }

    end.setTime(currentDay.getTime())
  } else {
    end.setDate(
      end.getDate() +
        Math.ceil(
          remaining / Math.max(target, 1),
        ) *
          7,
    )
  }

  const weeks = Array.from(
    { length: 8 },
    (_, index) => {
      const date = new Date()

      date.setDate(
        date.getDate() -
          (7 - index) * 7 +
          7,
      )

      const key = weekStart(fmt(date))

      return {
        semana: key.slice(5),
        horas: logs
          .filter(
            log =>
              weekStart(log.date) === key,
          )
          .reduce(
            (sum, log) =>
              sum +
              Number(log.hours_worked),
            0,
          ),
      }
    },
  )

  const statCards = (
    <>
      <StatCard
        label="Horas restantes"
        value={remaining.toFixed(1)}
      />

      <StatCard
        label="Esta semana"
        value={`${thisWeek.toFixed(1)} h`}
        sub={`Meta: ${target} h`}
      />

      <StatCard
        label="Término estimado"
        value={
          remaining === 0
            ? '¡Listo!'
            : end.toLocaleDateString('es-CL')
        }
        sub="A tu ritmo objetivo"
      />

      <StatCard
        label="Tareas pendientes"
        value={String(pending)}
        sub={`Racha: ${streak} días 🔥`}
      />
    </>
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-primary">
          Hola,{' '}
          {profile.full_name?.split(' ')[0] ||
            'practicante'}{' '}
          👋
        </h1>

        <p className="text-sm text-secondary">
          {profile.career} · {profile.institution}
        </p>
      </div>

      <div className="card">
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-sm font-medium text-primary">
            {total.toFixed(1)}{' '}
            <span className="text-muted">
              de {required} h
            </span>
          </span>

          <span className="text-lg font-semibold text-brand-600 dark:text-brand-400">
            {percent.toFixed(1)}%
          </span>
        </div>

        <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className="h-3 rounded-full transition-all duration-500"
            style={{
              width: `${percent}%`,
              background:
                'linear-gradient(90deg, var(--color-brand-500), var(--color-brand-400))',
            }}
          />
        </div>
      </div>

      <div
        ref={setLayoutEl}
        className="min-w-0"
      >
        <div
          className={
            wideContent
              ? 'grid grid-cols-5 gap-4'
              : 'space-y-4'
          }
        >
          <div
            className={
              wideContent
                ? 'col-span-2 grid min-w-0 grid-cols-2 gap-4'
                : fourColumns
                  ? 'grid grid-cols-4 gap-4'
                  : 'grid grid-cols-2 gap-4'
            }
          >
            {statCards}
          </div>

          <div
            className={
              wideContent
                ? 'col-span-3 min-w-0'
                : 'min-w-0'
            }
          >
            <Heatmap weeks={heatmap} />
          </div>
        </div>
      </div>

      <div className="card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-primary">Resultados del trabajo</h2>
            <p className="mt-1 text-sm text-muted">
              Épicas, actividades y tareas de la práctica seleccionada.
            </p>
          </div>
          <a href="/tareas" className="btn-ghost border border-[var(--border-soft)] text-sm">
            Abrir tareas
          </a>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-subtle)] p-3">
            <p className="text-xs text-muted">Épicas</p>
            <p className="mt-1 text-2xl font-semibold text-primary">{workEpics.length}</p>
          </div>
          <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-subtle)] p-3">
            <p className="text-xs text-muted">Actividades</p>
            <p className="mt-1 text-2xl font-semibold text-primary">{workActivities.length}</p>
          </div>
          <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-subtle)] p-3">
            <p className="text-xs text-muted">Tareas</p>
            <p className="mt-1 text-2xl font-semibold text-primary">{workTasks.length}</p>
          </div>
          <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-subtle)] p-3">
            <p className="text-xs text-muted">Completadas</p>
            <p className="mt-1 text-2xl font-semibold text-primary">
              {workTasks.filter(task => task.status === 'done').length}
            </p>
          </div>
        </div>
        {workTasks.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-primary">Progreso de tareas</span>
              <span className="font-semibold text-primary">
                {Math.round(100 * workTasks.filter(task => task.status === 'done').length / workTasks.length)}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]" role="progressbar"
              aria-label="Progreso de tareas" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={Math.round(100 * workTasks.filter(task => task.status === 'done').length / workTasks.length)}>
              <div className="h-full rounded-full bg-[var(--color-brand-500)]" style={{
                width: `${100 * workTasks.filter(task => task.status === 'done').length / workTasks.length}%`,
              }} />
            </div>
          </div>
        )}
        {workActivities.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-primary">Actividades por épica</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {workEpics.map(epic => {
                const group = workActivities.filter(activity => activity.epic_id === epic.id)
                return (
                  <div key={epic.id} className="rounded-lg border border-[var(--border-soft)] p-3">
                    <p className="truncate text-sm font-medium text-primary" title={epic.name}>{epic.name}</p>
                    <p className="mt-1 text-xs text-muted">
                      {group.length} actividades · {workTasks.filter(task => group.some(activity => activity.id === task.activity_id)).length} tareas
                    </p>
                  </div>
                )
              })}
              {(() => {
                const ungrouped = workActivities.filter(activity =>
                  !activity.epic_id || !workEpics.some(epic => epic.id === activity.epic_id))
                return ungrouped.length ? (
                  <div className="rounded-lg border border-[var(--border-soft)] p-3">
                    <p className="text-sm font-medium text-primary">Actividades sin épica</p>
                    <p className="mt-1 text-xs text-muted">{ungrouped.length} actividades · {workTasks.filter(task => ungrouped.some(activity => activity.id === task.activity_id)).length} tareas</p>
                  </div>
                ) : null
              })()}
            </div>
          </div>
        )}
        {workTasks.length > 0 ? (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-primary">Tareas recientes</h3>
            <ul className="divide-y divide-[var(--border-soft)]">
              {workTasks.slice(0, 5).map(task => (
                <li key={task.id} className="flex min-w-0 items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-primary" title={task.title}>{task.title}</p>
                    <p className="truncate text-xs text-muted">
                      {workActivities.find(activity => activity.id === task.activity_id)?.title ?? 'Sin actividad'}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-secondary">
                    {task.status === 'done' ? 'Hecho' : task.status === 'doing' ? 'En curso' : 'Por hacer'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="rounded-lg bg-[var(--bg-subtle)] p-4 text-sm text-muted">
            Aún no hay tareas registradas en esta práctica. Las actividades y épicas existentes se muestran arriba.
          </p>
        )}
        <p className="text-xs text-muted">
          Estos resultados se calculan desde Tareas. Las horas efectivamente trabajadas siguen registrándose en Bitácora.
        </p>
      </div>

      <div className="card">
        <h2 className="mb-4 text-sm font-semibold text-primary">
          Horas por semana
        </h2>

        <div className="h-56">
          <ResponsiveContainer>
            <BarChart data={weeks}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border-soft)"
              />

              <XAxis
                dataKey="semana"
                stroke="var(--text-muted)"
                fontSize={12}
              />

              <YAxis
                stroke="var(--text-muted)"
                fontSize={12}
              />

              <Tooltip
                contentStyle={{
                  borderRadius: 8,
                  border:
                    '1px solid var(--border-soft)',
                  background: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: 12,
                }}
              />

              <ReferenceLine
                y={target}
                stroke="var(--color-brand-400)"
                strokeDasharray="4 4"
              />

              <Bar
                dataKey="horas"
                fill="var(--color-brand-500)"
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <p className="mt-2 text-xs text-muted">
          La línea punteada es tu meta semanal
          de {target} h.
        </p>
      </div>

      <div className="card">
        <h2 className="mb-4 text-sm font-semibold text-primary">
          Últimos registros
        </h2>

        {logs.length === 0 ? (
          <div className="py-8 text-center">
            <p className="mb-3 text-sm text-muted">
              Aún no hay registros en esta práctica.
            </p>

            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(
                  new Event(
                    OPEN_QUICKLOG_EVENT,
                  ),
                )
              }
              className="btn-primary inline-block text-xs"
            >
              Registrar mi primera hora
            </button>
          </div>
        ) : (
          <ul className="space-y-0">
            {logs.slice(0, 5).map(
              (log, index) => (
                <li
                  key={`${log.date}-${index}`}
                  className="flex items-center justify-between border-b border-[var(--border-soft)] py-3 last:border-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-xs font-semibold text-brand-600 dark:bg-brand-900/30 dark:text-brand-300">
                      {log.date.slice(8, 10)}
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm text-primary">
                        {log.task_description}
                      </p>

                      <p className="text-xs text-muted">
                        {log.date}
                      </p>
                    </div>
                  </div>

                  <span className="ml-3 shrink-0 text-sm font-medium text-secondary">
                    +{log.hours_worked} h
                  </span>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
