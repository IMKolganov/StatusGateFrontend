import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '../brand/theme'
import { SiteHeader } from './SiteHeader'

afterEach(() => {
  cleanup()
})

describe('SiteHeader', () => {
  it('toggles the mobile menu', () => {
    render(
      <ThemeProvider>
        <MemoryRouter>
          <SiteHeader>
            <a href="/">Home</a>
          </SiteHeader>
        </MemoryRouter>
      </ThemeProvider>,
    )

    const open = screen.getByRole('button', { name: /Open menu/i })
    fireEvent.click(open)
    expect(open).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('navigation', { name: /Mobile navigation/i })).toHaveClass('is-open')
    expect(document.body.classList.contains('site-header-menu-open')).toBe(true)
  })
})

describe('New Year theme', () => {
  afterEach(() => {
    vi.useRealTimers()
    localStorage.removeItem('sg-new-year-disabled')
  })

  function renderHeader() {
    return render(<ThemeProvider><MemoryRouter><SiteHeader>Home</SiteHeader></MemoryRouter></ThemeProvider>)
  }

  it('remembers opt-out through January and resets next December', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 1))
    const button = () => screen.getByRole('button', { name: 'New Year theme' })
    const view = renderHeader()
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button())
    view.unmount()
    vi.setSystemTime(new Date(2027, 0, 14))
    const january = renderHeader()
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    january.unmount()
    vi.setSystemTime(new Date(2027, 11, 1))
    renderHeader()
    expect(button()).toHaveAttribute('aria-pressed', 'true')
  })

  it('removes decorations from an open dashboard after January 14', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 0, 14, 23, 59))
    renderHeader()
    expect(screen.getByLabelText('New Year theme')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.queryByLabelText('New Year theme')).toBeNull()
  })
})
