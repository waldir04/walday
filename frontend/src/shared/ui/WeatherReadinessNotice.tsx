import { useTranslation } from 'react-i18next'
import { usePrefersReducedMotion } from '@/shared/lib/usePrefersReducedMotion'
import { Button } from './Button'

export interface WeatherReadinessNoticeProps {
  state: 'waking' | 'failed' | 'offline'
  onRetry?: () => void
  className?: string
}

const retryButtonClassName =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface'

export function WeatherReadinessNotice({
  state,
  onRetry,
  className = '',
}: WeatherReadinessNoticeProps) {
  const { t } = useTranslation('common')
  const reducedMotion = usePrefersReducedMotion()

  if (state === 'waking') {
    return (
      <div className={`space-y-2 ${className}`}>
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="flex items-start gap-3"
        >
          <span
            data-testid="weather-readiness-indicator"
            aria-hidden="true"
            className={`mt-1 inline-block h-3 w-3 shrink-0 rounded-full border-2 border-primary border-t-transparent ${
              reducedMotion ? '' : 'animate-spin motion-reduce:animate-none'
            }`}
          />
          <div className="min-w-0 space-y-1">
            <h3 className="break-words text-body font-semibold text-text">
              {t('weatherReadiness.wakingTitle')}
            </h3>
            <p className="break-words text-caption text-text-muted">
              {t('weatherReadiness.wakingBody')}
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (state === 'failed') {
    return (
      <div className={`space-y-2 ${className}`}>
        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="break-words text-body font-medium text-text"
        >
          {t('weatherReadiness.failure')}
        </p>
        <Button
          variant="secondary"
          className={retryButtonClassName}
          onClick={onRetry}
        >
          {t('weatherReadiness.retry')}
        </Button>
      </div>
    )
  }

  return (
    <div className={`space-y-2 ${className}`}>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="space-y-1"
      >
        <h3 className="break-words text-body font-semibold text-text">
          {t('weatherReadiness.offlineTitle')}
        </h3>
        <p className="break-words text-caption text-text-muted">
          {t('weatherReadiness.offlineBody')}
        </p>
      </div>
      <Button
        variant="secondary"
        className={retryButtonClassName}
        onClick={onRetry}
      >
        {t('weatherReadiness.retry')}
      </Button>
    </div>
  )
}
