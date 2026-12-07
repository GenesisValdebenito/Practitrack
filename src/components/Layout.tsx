import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  CalendarDays, CheckSquare, FolderOpen, GraduationCap,
  LayoutDashboard, Settings, StickyNote, UserRound, Clock3,
} from 'lucide-react'
import type { Profile, Practice } from '../lib/utils'
import { supabase } from '../lib/supabase'
import UserMenu from './UserMenu'
import QuickLogWidget, { LOGS_CHANGED_EVENT } from './QuickLogWidget'
import practitrackLogo from '../assets/practitrack-logo.png'

type LayoutProps = {
  profile: Profile
  refresh: () => void
  onUpdateProfile?: (patch: Partial<Profile>) => void
  practices?: Practice[]
  activePracticeId?: string | null
  setActivePracticeId?: (id: string) => void
}

const SECTIONS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/horario', label: 'Horario', icon: CalendarDays },
  { to: '/tareas', label: 'Tareas', icon: CheckSquare },
  { to: '/datos', label: 'Datos', icon: FolderOpen },
  { to: '/pizarra', label: 'Pizarra', icon: StickyNote },
  { to: '/perfil', label: 'Perfil', icon: UserRound },
]

export default function Layout({
  profile, refresh, onUpdateProfile, practices = [], activePracticeId, setActivePracticeId,
}: LayoutProps) {
  const navigate = useNavigate()
  const activePractice = practices.find(practice => practice.id === activePracticeId)
  const practiceLabel = activePractice?.name || 'Sin práctica seleccionada'
  const [totalHours, setTotalHours] = useState(0)

  const changePractice = () => {
    setActivePracticeId?.('')
    navigate('/seleccionar-practica', { replace: true })
  }

  const loadHours = useCallback(async () => {
    if (!activePracticeId) {
      setTotalHours(0)
      return
    }
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) return
    const { data, error } = await supabase.from('work_logs')
      .select('hours_worked')
      .eq('practice_id', activePracticeId).eq('user_id', auth.user.id)
    if (error) {
      console.error('No se pudieron consultar las horas de la práctica:', error)
      return
    }
    setTotalHours((data ?? []).reduce((sum, row) => sum + Number(row.hours_worked || 0), 0))
  }, [activePracticeId])

  useEffect(() => {
    void loadHours()
    const update = () => { void loadHours() }
    window.addEventListener(LOGS_CHANGED_EVENT, update)
    return () => window.removeEventListener(LOGS_CHANGED_EVENT, update)
  }, [loadHours])

  const requiredHours = Number(activePractice?.required_hours) || Number(profile.required_hours) || 360

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-[var(--bg-app)] font-sans text-[var(--text-primary)]">
      <header className="z-30 w-full border-b border-[var(--border-soft)] bg-[var(--bg-card)]">
        <div className="mx-auto flex min-h-[68px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <NavLink to="/dashboard" className="flex shrink-0 items-center gap-2" aria-label="PractiTrack - Inicio">
              <img src={practitrackLogo} alt="" className="h-9 w-9 object-contain" />
              <span className="hidden text-base font-bold tracking-tight sm:inline">PractiTrack</span>
            </NavLink>
            <span className="hidden h-6 w-px bg-[var(--border-soft)] sm:block" aria-hidden="true" />
            <div className="flex min-w-0 items-center gap-2">
              <GraduationCap size={17} className="hidden shrink-0 text-[var(--text-secondary)] md:block" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold sm:text-sm">{practiceLabel}</p>
                <p className="hidden text-[11px] text-[var(--text-secondary)] sm:block">Práctica actual</p>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 rounded-lg border border-[var(--border-soft)] px-3 py-1.5 text-xs text-[var(--text-secondary)] md:flex">
              <Clock3 size={15} aria-hidden="true" />
              <span><strong className="text-[var(--text-primary)]">{Number(totalHours.toFixed(1))}</strong> / {requiredHours} h reales</span>
            </div>
            <NavLink
              to="/configuracion"
              aria-label="Configuración"
              title="Configuración"
              className={({ isActive }) => [
                'inline-flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-sm transition-colors sm:px-3',
                isActive ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
              ].join(' ')}
            >
              <Settings size={18} aria-hidden="true" />
              <span className="hidden lg:inline">Configuración</span>
            </NavLink>
            <UserMenu
              profile={profile}
              onUpdateProfile={onUpdateProfile}
              onChangePractice={changePractice}
            />
          </div>
        </div>
      </header>

      <nav aria-label="Secciones de PractiTrack" className="w-full border-b border-[var(--border-soft)] bg-[var(--bg-card)]">
        <div className="mx-auto w-full max-w-[1440px] px-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:thin]">
            {SECTIONS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) => [
                  'inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition-colors',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-600)]',
                  isActive
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-[inset_0_-2px_0_var(--color-brand-600)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        </div>
      </nav>

      <main className="w-full min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pb-10">
          <Outlet context={{
            profile, refresh, practices, activePracticeId,
            switchPractice: setActivePracticeId,
          }} />
        </div>
      </main>

      <QuickLogWidget activePracticeId={activePracticeId} />
    </div>
  )
}
