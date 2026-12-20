import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { brandConfig, hasBrandLogo, resolveBrandLogoUrl } from '../brand/config'
import { useTheme } from '../brand/useTheme'

type BrandLogoProps = {
  to?: string
  className?: string
}

export function BrandLogo({ to = '/', className = '' }: BrandLogoProps) {
  const { theme } = useTheme()
  const logoUrl = resolveBrandLogoUrl(theme)
  const [logoFailed, setLogoFailed] = useState(false)
  useEffect(() => {
    setLogoFailed(false)
  }, [logoUrl])

  const showLogo = hasBrandLogo() && Boolean(logoUrl) && !logoFailed
  // Empty VITE_BRAND_NAME hides the label (logo-only). Non-empty keeps the name
  // even when a mark/icon logo is set — DataGate's asset is icon-only, not a wordmark.
  const showLabel = Boolean(brandConfig.headerLabel)

  return (
    <Link to={to} className={`brand-logo ${className}`.trim()}>
      {showLogo && (
        <img
          src={logoUrl}
          alt=""
          className="brand-logo__img"
          onError={() => setLogoFailed(true)}
        />
      )}
      {showLabel && <span className="brand-logo__text">{brandConfig.headerLabel}</span>}
      {!showLogo && !showLabel && (
        <span className="brand-logo__text">{brandConfig.name}</span>
      )}
    </Link>
  )
}
