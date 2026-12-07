import { useEffect, useState } from 'react'
import { FileSpreadsheet, RotateCcw, Trash2, ChevronRight, CheckCircle2, ShieldAlert } from 'lucide-react'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import { LOGS_CHANGED_EVENT } from './QuickLogWidget'

const TABLES = [
  'epics', 'sprints', 'activities', 'tasks', 'work_logs', 'task_planning',
  'schedules', 'schedule_blocks', 'availability_periods', 'pizarra_notes', 'activity_task_history', 'work_log_tasks',
] as const
type TableName = typeof TABLES[number]
type Row = Record<string, unknown>
type Backup = {
  schema: 'PractiTrackWorkspaceBackupV1'
  backup_id: string
  practice_id: string
  practice_name: string
  user_id: string
  created_at: string
  counts: Record<TableName, number>
  tables: Record<TableName, Row[]>
}
const DESCRIPTION: Record<TableName, string> = {
  epics: 'Épicas', sprints: 'Sprints', activities: 'Actividades', tasks: 'Tareas',
  work_logs: 'Bitácora', task_planning: 'Planificación', schedules: 'Horarios',
  schedule_blocks: 'Bloques horarios', availability_periods: 'Disponibilidad',
  pizarra_notes: 'Pizarra', activity_task_history: 'Historial de tareas', work_log_tasks: 'Vínculos de tareas',
}
const panel = 'rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-5'

export default function WorkspaceResetPanel({
  activePracticeId, allowDelete = false, onPracticeDeleted,
}: {
  activePracticeId: string | null
  allowDelete?: boolean
  onPracticeDeleted?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [activeSection, setActiveSection] = useState<'backup' | 'reset' | 'delete' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [downloaded, setDownloaded] = useState<Backup | null>(null)
  const [verified, setVerified] = useState<Backup | null>(null)
  const [name, setName] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [resetFinished, setResetFinished] = useState(false)
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  useEffect(() => {
    let active = true
    setName('')
    setConfirmation('')
    setDeleteConfirmation('')
    setAcknowledged(false)
    setDownloaded(null)
    setVerified(null)
    if (activePracticeId) {
      void (async () => {
        const { data: auth } = await supabase.auth.getUser()
        if (!auth.user || !active) return
        const { data: practice } = await supabase.from('practices')
          .select('name').eq('id', activePracticeId).eq('user_id', auth.user.id).maybeSingle()
        if (active && practice) setName(practice.name)
      })()
    }
    return () => { active = false }
  }, [activePracticeId])

  const ownPractice = async () => {
    if (!activePracticeId) throw new Error('Selecciona una práctica para continuar.')
    const { data: auth, error: authError } = await supabase.auth.getUser()
    if (authError || !auth.user) throw new Error('Inicia sesión nuevamente.')
    const { data: practice, error } = await supabase.from('practices')
      .select('id,name').eq('id', activePracticeId)
      .eq('user_id', auth.user.id).maybeSingle()
    if (error || !practice) throw new Error('No se encontró la práctica en tu cuenta.')
    return { uid: auth.user.id, practice }
  }

  const allRows = async (table: TableName, uid: string): Promise<Row[]> => {
    // Supabase limita las respuestas por lote; paginar evita respaldos incompletos.
    const results: Row[] = []
    let offset = 0
    for (;;) {
      let query = supabase.from(table).select('*').eq('user_id', uid)
      if (table === 'activity_task_history') {
        // Se recoge después por su relación con tareas y actividades.
        return []
      }
      query = query.eq('practice_id', activePracticeId!)
      const { data, error } = await query.order('id').range(offset, offset + 499)
      if (error) throw new Error('Error en ' + DESCRIPTION[table] + ': ' + error.message)
      const page = (data ?? []) as Row[]
      results.push(...page)
      if (page.length < 500) return results
      offset += 500
    }
  }

  const collect = async (): Promise<Backup> => {
    const { uid, practice } = await ownPractice()
    const entries = await Promise.all(TABLES.filter(t => t !== 'activity_task_history')
      .map(async t => [t, await allRows(t, uid)] as const))
    const tables = Object.fromEntries(entries) as Record<TableName, Row[]>
    const related = [
      ...tables.tasks.map(row => String(row.id)),
      ...tables.activities.map(row => String(row.id)),
    ]
    const history = new Map<string, Row>()
    if (related.length) {
      const taskIds = tables.tasks.map(row => String(row.id))
      const activityIds = tables.activities.map(row => String(row.id))
      for (const [column, ids] of [['task_id', taskIds], ['activity_id', activityIds]] as const) {
        for (let i = 0; i < ids.length; i += 200) {
          const { data, error } = await supabase.from('activity_task_history')
            .select('*').eq('user_id', uid).in(column, ids.slice(i, i + 200))
          if (error) throw new Error('Error en historial: ' + error.message)
          for (const row of data ?? []) history.set(String(row.id), row as Row)
        }
      }
    }
    tables.activity_task_history = [...history.values()]
    const counts = Object.fromEntries(TABLES.map(t => [t, tables[t].length])) as Record<TableName, number>
    if (tables.pizarra_notes.some(row => Boolean(row.image_url))) {
      throw new Error('Hay imágenes en la Pizarra. El respaldo Excel no incluye sus archivos originales; no se permite restablecer hasta respaldarlos por separado.')
    }
    return {
      schema: 'PractiTrackWorkspaceBackupV1',
      backup_id: crypto.randomUUID(),
      practice_id: practice.id,
      practice_name: practice.name,
      user_id: uid,
      created_at: new Date().toISOString(),
      counts,
      tables,
    }
  }

  const download = async () => {
    setBusy(true); setError(''); setNotice(''); setDownloaded(null); setVerified(null)
    try {
      const snapshot = await collect()
      const wb = XLSX.utils.book_new()
      const metadata = [
        ['clave', 'valor'],
        ...Object.entries({
          schema: snapshot.schema, backup_id: snapshot.backup_id,
          practice_id: snapshot.practice_id, practice_name: snapshot.practice_name,
          user_id: snapshot.user_id, created_at: snapshot.created_at,
        }),
      ]
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(metadata), 'Respaldo')
      for (const table of TABLES) {
        const rows = snapshot.tables[table].map(row => [JSON.stringify(row)])
        if (rows.some(row => row[0].length > 30000)) {
          throw new Error('Un registro de ' + DESCRIPTION[table] + ' supera el límite de Excel. No es seguro exportarlo.')
        }
        const sheet = XLSX.utils.aoa_to_sheet([['record_json'], ...rows])
        sheet['!cols'] = [{ wch: 85 }]
        XLSX.utils.book_append_sheet(wb, sheet, table)
      }
      XLSX.writeFile(wb, 'PractiTrack_Respaldo_' + snapshot.created_at.slice(0, 10) + '.xlsx')
      setDownloaded(snapshot)
      setName(snapshot.practice_name)
      setNotice('Archivo generado. Vuelve a seleccionarlo debajo para verificar que puede leerse antes de restablecer.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo descargar el respaldo.')
    } finally { setBusy(false) }
  }

  const readFile = async (file: File): Promise<Backup> => {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
    const metaSheet = wb.Sheets.Respaldo
    if (!metaSheet) throw new Error('El archivo no es un respaldo compatible de PractiTrack.')
    const kv = XLSX.utils.sheet_to_json<(string | number)[]>(metaSheet, { header: 1, defval: '' })
    const meta = Object.fromEntries(kv.slice(1).map(row => [String(row[0]), String(row[1])]))
    if (meta.schema !== 'PractiTrackWorkspaceBackupV1') throw new Error('Versión de respaldo incompatible.')
    const tables = {} as Record<TableName, Row[]>
    for (const table of TABLES) {
      const sheet = wb.Sheets[table]
      if (!sheet) {
        // Respaldos anteriores a la selección múltiple no contienen esta hoja.
        if (table === 'work_log_tasks') {
          tables[table] = []
          continue
        }
        throw new Error('Falta la hoja ' + table + '.')
      }
      const items = XLSX.utils.sheet_to_json<{ record_json: string }>(sheet, { raw: true, defval: '' })
      tables[table] = items.map(item => {
        const parsed = JSON.parse(String(item.record_json)) as Row
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.id) {
          throw new Error('Hay una fila inválida en la hoja ' + table + '.')
        }
        return parsed
      })
    }
    const counts = Object.fromEntries(TABLES.map(table => [table, tables[table].length])) as Record<TableName, number>
    const result: Backup = {
      schema: 'PractiTrackWorkspaceBackupV1',
      backup_id: meta.backup_id, user_id: meta.user_id,
      practice_id: meta.practice_id, practice_name: meta.practice_name,
      created_at: meta.created_at, counts, tables,
    }
    const { uid, practice } = await ownPractice()
    if (result.user_id !== uid || result.practice_id !== practice.id || result.practice_name !== practice.name) {
      throw new Error('El archivo corresponde a otra cuenta o práctica.')
    }
    for (const table of TABLES) {
      for (const row of result.tables[table]) {
        if (row.user_id !== uid) throw new Error('Propietario incorrecto en ' + table + '.')
        if (table !== 'activity_task_history' && row.practice_id !== practice.id) {
          throw new Error('Práctica incorrecta en ' + table + '.')
        }
      }
    }
    if (tables.pizarra_notes.some(row => Boolean(row.image_url))) {
      throw new Error('Este respaldo contiene imágenes externas de Pizarra que no pueden restaurarse desde el Excel.')
    }
    return result
  }

  const verifyUpload = async (file: File) => {
    setBusy(true); setError(''); setNotice(''); setVerified(null)
    try {
      const snapshot = await readFile(file)
      setVerified(snapshot)
      if (downloaded && snapshot.backup_id === downloaded.backup_id &&
        JSON.stringify(snapshot.tables) === JSON.stringify(downloaded.tables)) {
        setNotice('Respaldo verificado: los registros coinciden con el archivo descargado.')
      } else {
        setNotice('Archivo válido para restauración. No es obligatorio subir una copia para reiniciar o eliminar.')
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo verificar el Excel.') }
    finally { setBusy(false) }
  }

  const canReset = Boolean(activePracticeId && name && confirmation === name && acknowledged && !busy)
  const canDelete = Boolean(allowDelete && activePracticeId && name &&
    deleteConfirmation === name && acknowledged && !busy)

  const reset = async () => {
    if (!canReset) return
    if (!window.confirm(
      'Se eliminarán todos los registros de esta práctica, pero conservarás su ficha. ' +
      (backupReady ? 'Hay una copia Excel verificada en esta sesión. ' : 'No verificaste una copia Excel en esta sesión; podrías perder los datos definitivamente. ') +
      '¿Confirmas que quieres reiniciar?'
    )) return
    setBusy(true); setError(''); setNotice('')
    try {
      const { practice } = await ownPractice()
      const { error } = await supabase.rpc('reset_practice_workspace', {
        p_practice_id: practice.id,
        p_practice_name: practice.name,
        p_expected_counts: backupReady && verified ? verified.counts : null,
      })
      if (error) throw error
      setResetFinished(true)
      setNotice(backupReady ? 'Práctica reiniciada. Conserva tu Excel para restaurar los registros.' : 'Práctica reiniciada sin copia Excel verificada en esta sesión.')
      window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo restablecer la práctica.') }
    finally { setBusy(false) }
  }

  const deletePractice = async () => {
    if (!canDelete) return
    if (!window.confirm(
      'Se eliminará definitivamente la práctica «' + name + '» y sus registros. ' +
      (backupReady ? 'Hay una copia Excel verificada en esta sesión. ' : 'No verificaste una copia Excel en esta sesión. ') +
      'La práctica eliminada no puede recrearse automáticamente desde ese archivo. ¿Confirmas la eliminación?'
    )) return
    setBusy(true); setError(''); setNotice('')
    try {
      const { practice } = await ownPractice()
      const { error } = await supabase.rpc('delete_practice_after_backup', {
        p_practice_id: practice.id,
        p_practice_name: practice.name,
        p_expected_counts: backupReady && verified ? verified.counts : null,
      })
      if (error) throw error
      window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
      onPracticeDeleted?.()
      setResetFinished(true)
      setNotice('Práctica eliminada. Las demás prácticas y tu cuenta se conservaron.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo eliminar la práctica.')
    } finally { setBusy(false) }
  }

  const restore = async () => {
    if (!verified || busy || !activePracticeId) return
    if (!window.confirm('Se restaurarán los registros del respaldo verificado. Se conservarán los identificadores originales. ¿Continuar?')) return
    setBusy(true); setError(''); setNotice('')
    try {
      const { uid } = await ownPractice()
      // Solo restaurar en un espacio vacío: nunca pisar registros de otra sesión.
      for (const table of TABLES.filter(t => t !== 'activity_task_history')) {
        const { count, error } = await supabase.from(table)
          .select('id', { count: 'exact', head: true })
          .eq('user_id', uid).eq('practice_id', activePracticeId)
        if (error) throw error
        if ((count ?? 0) > 0) {
          throw new Error('El espacio contiene datos en ' + DESCRIPTION[table] + '. No se pueden sobrescribir con esta restauración.')
        }
      }
      // Restauración por dependencias. El campo legacy log_id se reestablece al final.
      for (const table of TABLES.filter(t => t !== 'activity_task_history')) {
        const rows = verified.tables[table]
        if (!rows.length) continue
        const safeRows = table === 'tasks'
          ? rows.map(row => ({ ...row, log_id: null }))
          : rows
        for (let i = 0; i < safeRows.length; i += 100) {
          const { error } = await supabase.from(table)
            .insert(safeRows.slice(i, i + 100))
          if (error) throw new Error('Error al restaurar ' + DESCRIPTION[table] + ': ' + error.message)
        }
      }
      for (const row of verified.tables.tasks.filter(row => row.log_id)) {
        const { error } = await supabase.from('tasks').update({ log_id: row.log_id })
          .eq('id', String(row.id)).eq('user_id', uid).eq('practice_id', activePracticeId)
        if (error) throw error
      }
      for (let i = 0; i < verified.tables.activity_task_history.length; i += 100) {
        const { error } = await supabase.from('activity_task_history')
          .insert(verified.tables.activity_task_history.slice(i, i + 100))
        if (error) throw new Error('Error en historial: ' + error.message)
      }
      window.dispatchEvent(new Event(LOGS_CHANGED_EVENT))
      setNotice('Registros restaurados desde Excel. Recarga la aplicación para actualizar todas las vistas.')
      setResetFinished(false)
    } catch (cause) {
      setError((cause instanceof Error ? cause.message : 'Falló la restauración.') +
        ' Si se importó una parte, no borres el archivo Excel; conserva el respaldo para recuperar los datos pendientes.')
    } finally { setBusy(false) }
  }

  const backupReady = Boolean(
    downloaded && verified && downloaded.backup_id === verified.backup_id &&
    JSON.stringify(downloaded.tables) === JSON.stringify(verified.tables)
  )
  const sectionButton = (key: 'backup' | 'reset' | 'delete') =>
    () => setActiveSection(previous => previous === key ? null : key)
  const openBackup = () => setActiveSection('backup')
  const missingSteps = [
    !name ? 'No se pudo cargar el nombre de esta práctica.' : null,
    confirmation !== name ? 'Escribe el nombre exacto de la práctica.' : null,
    !acknowledged ? 'Confirma que comprendes que se eliminarán los registros.' : null,
  ].filter((step): step is string => Boolean(step))

  return <section className={panel + ' space-y-4'}>
    <div>
      <h3 className="text-base font-semibold text-[var(--text-primary)]">Seguridad de la práctica</h3>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Selecciona una opción. Ninguna acción elimina datos sin tu confirmación.
      </p>
    </div>

    <div className="divide-y divide-[var(--border-soft)] overflow-hidden rounded-xl border border-[var(--border-soft)]">
      <button type="button" className="flex min-h-20 w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg-subtle)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
        onClick={sectionButton('backup')} aria-expanded={activeSection === 'backup'}>
        <FileSpreadsheet size={20} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Copia de seguridad</span>
          <span className="mt-1 block text-xs text-[var(--text-secondary)]">Opcional: descargar, verificar o recuperar tus registros.</span>
        </span>
        {backupReady && <CheckCircle2 size={16} className="shrink-0 text-green-600" aria-label="Respaldo verificado" />}
        <ChevronRight size={17} className={'shrink-0 transition-transform ' + (activeSection === 'backup' ? 'rotate-90' : '')} />
      </button>
      {activeSection === 'backup' && <div className="space-y-4 border-t border-[var(--border-soft)] bg-[var(--bg-subtle)]/20 p-4">
        <p className="text-sm text-[var(--text-secondary)]">
          Primero descarga una copia Excel. Para comprobarla, vuelve a seleccionar el archivo que guardaste.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary min-h-11" disabled={busy || !activePracticeId}
            onClick={() => void download()}>Descargar copia Excel</button>
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-[var(--border-soft)] px-3 py-2 text-sm hover:bg-[var(--bg-subtle)] focus-within:outline focus-within:outline-2 focus-within:outline-brand-600">
            Seleccionar Excel para verificar
            <input className="sr-only" type="file" accept=".xlsx" disabled={busy} onChange={event => {
              const file = event.target.files?.[0]
              if (file) void verifyUpload(file)
              event.currentTarget.value = ''
            }} />
          </label>
        </div>
        {verified && <div className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
          <CheckCircle2 size={17} className="text-green-600" />
          Archivo leído: {verified.practice_name} · {Object.values(verified.counts).reduce((a, b) => a + b, 0)} registros.
        </div>}
        <div className="border-t border-[var(--border-soft)] pt-3">
          <h4 className="text-sm font-semibold">Recuperar datos</h4>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Solo se pueden restaurar registros en la misma práctica cuando el espacio esté vacío.
          </p>
          <button type="button" className="btn-ghost mt-3 min-h-11 border border-[var(--border-soft)]"
            disabled={!verified || busy} onClick={() => void restore()}>Restaurar desde Excel verificado</button>
        </div>
      </div>}

      <button type="button" className="flex min-h-20 w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg-subtle)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
        onClick={sectionButton('reset')} aria-expanded={activeSection === 'reset'}>
        <RotateCcw size={20} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Reiniciar práctica</span>
          <span className="mt-1 block text-xs text-[var(--text-secondary)]">Vaciar los registros y mantener la ficha de la práctica.</span>
        </span>
        <ChevronRight size={17} className={'shrink-0 transition-transform ' + (activeSection === 'reset' ? 'rotate-90' : '')} />
      </button>
      {activeSection === 'reset' && <div className="space-y-4 border-t border-[var(--border-soft)] p-4">
        <div className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
          <ShieldAlert size={17} className="mt-0.5 shrink-0" />
          <p>Se borrarán los registros de esta práctica. El respaldo Excel es opcional, pero sin él podrías perderlos permanentemente.</p>
        </div>
        {!backupReady && <div className="space-y-2 rounded-lg bg-[var(--bg-subtle)] p-3 text-sm">
          <p className="font-medium">Copia de seguridad opcional</p>
          <p className="text-[var(--text-secondary)]">Puedes reiniciar sin volver a subir tu Excel. Te recomendamos conservarlo para recuperar tus registros.</p>
          <button type="button" onClick={openBackup} className="btn-ghost min-h-10 border border-[var(--border-soft)]">
            Crear o verificar una copia
          </button>
        </div>}
        <label className="block text-sm font-medium">Escribe el nombre exacto de la práctica
          <input className="input-base mt-1 w-full" value={confirmation}
            onChange={event => setConfirmation(event.target.value)} placeholder={name || 'Nombre de la práctica'} />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
          <span>Entiendo que se eliminarán los registros y que sin un respaldo podría no recuperarlos.</span>
        </label>
        {!canReset && !resetFinished && <div role="status" className="rounded-lg border border-[var(--border-soft)] p-3 text-xs text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text-primary)]">Para habilitar «Reiniciar práctica»:</p>
          <ul className="mt-2 list-inside list-disc space-y-1">{missingSteps.map(step => <li key={step}>{step}</li>)}</ul>
        </div>}
        <button type="button" disabled={!canReset || resetFinished} onClick={() => void reset()}
          className="min-h-11 rounded-lg border border-red-500/50 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40">
          Reiniciar esta práctica
        </button>
      </div>}

      {allowDelete && <>
        <button type="button" className="flex min-h-20 w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg-subtle)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
          onClick={sectionButton('delete')} aria-expanded={activeSection === 'delete'}>
          <Trash2 size={20} className="shrink-0 text-red-600" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Eliminar práctica</span>
            <span className="mt-1 block text-xs text-[var(--text-secondary)]">Eliminar definitivamente esta práctica y sus registros.</span>
          </span>
          <ChevronRight size={17} className={'shrink-0 transition-transform ' + (activeSection === 'delete' ? 'rotate-90' : '')} />
        </button>
        {activeSection === 'delete' && <div className="space-y-4 border-t border-[var(--border-soft)] p-4">
          <p className="text-sm text-[var(--text-secondary)]">
            Se eliminarán la práctica y todos sus registros. La copia Excel es opcional, pero no permite recrear automáticamente una práctica eliminada.
          </p>
          {!backupReady && <div className="space-y-2 rounded-lg bg-[var(--bg-subtle)] p-3 text-sm">
            <p className="font-medium">Copia de seguridad opcional</p>
            <p className="text-[var(--text-secondary)]">Puedes eliminar sin volver a subir el Excel, pero no podrás recuperar esta práctica automáticamente.</p>
            <button type="button" onClick={openBackup} className="btn-ghost min-h-10 border border-[var(--border-soft)]">Descargar copia recomendada</button>
          </div>}
          <label className="block text-sm font-medium">Escribe el nombre exacto para eliminarla
            <input className="input-base mt-1 w-full" value={deleteConfirmation}
              onChange={event => setDeleteConfirmation(event.target.value)} placeholder={name || 'Nombre exacto'} />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
            <span>Entiendo que eliminar esta práctica podría causar una pérdida definitiva de sus datos.</span>
          </label>
          {!canDelete && !resetFinished && <p role="status" className="text-xs text-[var(--text-secondary)]">
            Para eliminar, escribe el nombre exacto y marca la confirmación. El Excel es opcional.
          </p>}
          <button type="button" disabled={!canDelete || resetFinished}
            onClick={() => void deletePractice()}
            className="min-h-11 rounded-lg border border-red-500/60 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40">
            Eliminar definitivamente
          </button>
        </div>}
      </>}
    </div>

    {notice && <p role="status" className="text-sm text-green-600">{notice}</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <p className="text-xs text-[var(--text-secondary)]">
      La copia Excel no incluye los archivos externos de imágenes de Pizarra. Si hay imágenes, se impide reiniciar o eliminar.
    </p>
  </section>
}
