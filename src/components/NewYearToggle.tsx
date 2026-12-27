import { useEffect, useState } from 'react'
import './NewYearToggle.css'

function currentSeason() {
  const now = new Date()
  if (now.getMonth() === 11) return now.getFullYear() + 1
  if (now.getMonth() === 0 && now.getDate() <= 14) return now.getFullYear()
  return null
}

const disabledKey = 'sg-new-year-disabled'

export function NewYearToggle() {
  const [season, setSeason] = useState(currentSeason)
  const [disabled, setDisabled] = useState(() => localStorage.getItem(disabledKey))

  // Status dashboards can stay open across the holidays.
  useEffect(() => {
    const timer = window.setInterval(() => setSeason(currentSeason()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  if (!season) return null
  const active = disabled !== String(season)

  function toggle() {
    const next = active ? String(season) : null
    if (next) localStorage.setItem(disabledKey, next)
    else localStorage.removeItem(disabledKey)
    setDisabled(next)
  }

  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon new-year-toggle"
      aria-label="New Year theme"
      aria-pressed={active}
      title={active ? 'Turn off New Year theme' : 'Turn on New Year theme'}
      onClick={toggle}
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        {[0, 60, 120, 180, 240, 300].map(angle => (
          <path key={angle} transform={`rotate(${angle} 12 12)`} d="M12 12V1.6 M9 4l3 3 3-3" />
        ))}
      </svg>
    </button>
  )
}
