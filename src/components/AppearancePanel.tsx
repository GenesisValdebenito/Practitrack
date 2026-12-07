import { useState } from 'react'
import ThemePicker from './ThemePicker'
import {
  COLOR_THEMES, applyAllPreferences, persistThemeToProfile,
  getStoredMode, getStoredColor, type ThemeMode,
} from '../lib/theme'

export default function AppearancePanel() {
  const [mode, setMode] = useState<ThemeMode>(getStoredMode())
  const [color, setColor] = useState(getStoredColor())

  const update = (patch: { mode?: ThemeMode; color?: string }) => {
    if (patch.mode !== undefined) setMode(patch.mode)
    if (patch.color !== undefined) setColor(patch.color)
    applyAllPreferences(patch)
    void persistThemeToProfile(patch)
  }

  return (
    <div className="space-y-7">
      <div>
        <h3 className="mb-1 text-sm font-semibold text-[var(--text-primary)]">Tema</h3>
        <p className="mb-4 text-xs text-[var(--text-secondary)]">
          Elige un tema claro u oscuro. La tipografía y el ancho de las páginas son iguales para todos.
        </p>
        <ThemePicker
          currentMode={mode}
          currentColor={color}
          onSelect={(_, selectedMode, selectedColor) => update({ mode: selectedMode, color: selectedColor })}
        />
      </div>
      <div>
        <h3 className="mb-1 text-sm font-semibold text-[var(--text-primary)]">Color de acento</h3>
        <p className="mb-3 text-xs text-[var(--text-secondary)]">Selecciona el color de los controles destacados.</p>
        <div className="flex flex-wrap gap-3">
          {COLOR_THEMES.map(theme => (
            <button
              type="button" key={theme.id}
              onClick={() => update({ color: theme.id })}
              title={theme.name} aria-label={theme.name} aria-pressed={color === theme.id}
              className={'relative h-9 w-9 rounded-full transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ' +
                (color === theme.id ? 'ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900' : '')}
              style={{ backgroundColor: theme.preview }}
            >
              {color === theme.id && <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-white" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
