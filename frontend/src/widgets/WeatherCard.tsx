import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  Droplets,
  MapPin,
  RefreshCw,
  Thermometer,
  Umbrella,
  Wind,
} from 'lucide-react'
import { formatMeasurement, type WeatherUnit } from '@/entities/preferences'
import {
  conditionLabelKey,
  temperatureMeasurement,
  precipitationMeasurement,
  windSpeedMeasurement,
} from '@/entities/weather'
import type { WeatherCardState } from '@/features/weather'
import { formatWholePercent } from '@/shared/lib/numberFormat'
import { Link } from '@/shared/ui/Link'
import { Button } from '@/shared/ui/Button'
import { WeatherReadinessNotice } from '@/shared/ui/WeatherReadinessNotice'
import { CONDITION_ICONS, conditionBadgeTone } from './conditionPresentation'
import { WeatherForecastList } from './WeatherForecastList'

export type { WeatherCardState } from '@/features/weather'

export interface WeatherCardProps {
  state: WeatherCardState
  unit: WeatherUnit
  locale: string
  announcement?: string | null
  onRefresh?: () => void
  onRetry?: () => void
}

interface WeatherMetricProps {
  icon: ReactNode
  label: string
  value: string
}

function WeatherMetric({ icon, label, value }: WeatherMetricProps) {
  return (
    <div className="rounded-control border border-border bg-surface-raised px-3 py-2">
      <dt className="flex items-center gap-1.5 text-caption text-text-muted">
        {icon}
        <span>{label}</span>
      </dt>
      <dd className="pl-5 text-caption font-medium tabular-nums text-text">
        {value}
      </dd>
    </div>
  )
}

function formatTime(date: Date, locale: string): string | null {
  if (Number.isNaN(date.getTime())) return null
  try {
    return new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date)
  } catch {
    return null
  }
}

function formatAge(milliseconds: number, locale: string): string | null {
  const minutes = Math.max(1, Math.round(milliseconds / 60_000))
  try {
    const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    if (minutes < 60) return formatter.format(-minutes, 'minute')
    return formatter.format(-Math.round(minutes / 60), 'hour')
  } catch {
    return null
  }
}

export function WeatherCard({
  state,
  unit,
  locale,
  announcement = null,
  onRefresh,
  onRetry,
}: WeatherCardProps) {
  const { t } = useTranslation('home')

  const heading = (
    <h2 id="weather-heading" className="text-title font-semibold text-text">
      {t('weather.heading')}
    </h2>
  )

  const liveRegion = (
    <p role="status" aria-live="polite" className="sr-only">
      {announcement ?? ''}
    </p>
  )

  if (state.status === 'loading') {
    return (
      <section
        aria-labelledby="weather-heading"
        aria-busy="true"
        className="space-y-4 rounded-2xl border border-border bg-surface p-5"
      >
        {heading}
        {liveRegion}
        <p className="sr-only">{t('weather.loading')}</p>
        <div aria-hidden="true" className="space-y-4 overflow-hidden">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 shrink-0 animate-pulse rounded-full bg-surface-subtle" />
            <div className="space-y-2">
              <div className="h-8 w-28 animate-pulse rounded-control bg-surface-subtle" />
              <div className="h-4 w-36 animate-pulse rounded-control bg-surface-subtle" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="h-16 animate-pulse rounded-control bg-surface-subtle"
              />
            ))}
          </div>
          <div className="flex gap-2 overflow-hidden">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="h-28 w-forecast-card shrink-0 animate-pulse rounded-2xl bg-surface-subtle"
              />
            ))}
          </div>
        </div>
      </section>
    )
  }

  if (state.status === 'no-location') {
    return (
      <section
        aria-labelledby="weather-heading"
        className="space-y-2 rounded-2xl border border-border bg-surface p-5"
      >
        {heading}
        {liveRegion}
        <p className="text-body font-medium text-text">
          {t('weather.noLocationHeading')}
        </p>
        <p className="text-caption text-text-muted">
          {t('weather.noLocationDescription')}
        </p>
        <p className="pt-1">
          <Link to="/settings#weather-location">
            {t('weather.noLocationAction')}
          </Link>
        </p>
      </section>
    )
  }

  if (state.status === 'invalid-location') {
    return (
      <section
        aria-labelledby="weather-heading"
        className="space-y-2 rounded-2xl border border-border bg-surface p-5"
      >
        {heading}
        {liveRegion}
        <p className="text-body font-medium text-text">
          {t('weather.invalidLocationHeading')}
        </p>
        <p className="text-caption text-text-muted">
          {t('weather.invalidLocationDescription')}
        </p>
        <p className="pt-1">
          <Link to="/settings#weather-location">
            {t('weather.invalidLocationAction')}
          </Link>
        </p>
      </section>
    )
  }

  if (
    state.status === 'waking' ||
    state.status === 'failed' ||
    state.status === 'offline'
  ) {
    return (
      <section
        aria-labelledby="weather-heading"
        aria-busy={state.status === 'waking' ? 'true' : undefined}
        className="space-y-3 rounded-2xl border border-border bg-surface p-5"
      >
        {heading}
        <WeatherReadinessNotice state={state.status} onRetry={onRetry} />
      </section>
    )
  }

  if (state.status === 'unavailable') {
    return (
      <section
        aria-labelledby="weather-heading"
        className="space-y-2 rounded-2xl border border-border bg-surface p-5"
      >
        {heading}
        {liveRegion}
        <p className="text-body text-text-muted">
          {state.coverage
            ? t('weather.coverageUnavailable')
            : t('weather.unavailable')}
        </p>
        {onRetry ? (
          <Button variant="secondary" onClick={onRetry}>
            {t('weather.retry')}
          </Button>
        ) : null}
      </section>
    )
  }

  const current = state.current
  const temperature = formatMeasurement(
    temperatureMeasurement(current?.temperatureCelsius ?? null) ?? undefined,
    unit,
    locale,
  )
  const apparent = formatMeasurement(
    temperatureMeasurement(current?.apparentTemperatureCelsius ?? null) ??
      undefined,
    unit,
    locale,
  )
  const wind = formatMeasurement(
    windSpeedMeasurement(current?.windSpeedKilometersPerHour ?? null) ??
      undefined,
    unit,
    locale,
  )
  const precipitation = formatMeasurement(
    precipitationMeasurement(current?.precipitationMillimeters ?? null) ??
      undefined,
    unit,
    locale,
  )
  const updatedAt = formatTime(state.freshness.lastRetrievedAt, locale)
  const observationAge =
    state.freshness.isMaterialObservationAge &&
    state.freshness.observationAgeMs !== null
      ? formatAge(state.freshness.observationAgeMs, locale)
      : null
  const Icon = CONDITION_ICONS[current?.condition ?? 'unknown']
  const headingKey = state.freshness.isOutdated
    ? 'weather.lastKnownHeading'
    : 'weather.currentHeading'
  const groupLabel = state.freshness.isOutdated
    ? t('weather.lastKnownLabel')
    : t('weather.currentLabel')

  return (
    <section
      aria-labelledby="weather-heading"
      aria-busy={state.isRefreshing ? 'true' : undefined}
      className="space-y-4 rounded-2xl border border-border bg-surface p-5"
    >
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          {heading}
          {onRefresh ? (
            <Button
              variant="secondary"
              onClick={onRefresh}
              disabled={state.isRefreshing}
              className="shrink-0 gap-2"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-4 w-4 ${state.isRefreshing ? 'animate-spin' : ''}`}
              />
              {state.isRefreshing
                ? t('weather.refreshing')
                : t('weather.refresh')}
            </Button>
          ) : null}
        </div>
        <p className="flex min-w-0 items-start gap-1 text-caption text-text-muted">
          <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{state.locationLabel}</span>
        </p>
      </div>

      {liveRegion}

      {state.freshness.isOutdated ? (
        <p className="flex items-start gap-2 rounded-control border border-warning/40 bg-warning/10 px-3 py-2 text-caption font-medium text-warning">
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>{t('weather.outdatedDescription')}</span>
        </p>
      ) : null}

      <div role="group" aria-label={groupLabel} className="space-y-3">
        <h3 className="text-body font-semibold text-text">{t(headingKey)}</h3>
        {current ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary/10">
                <Icon aria-hidden="true" className="h-7 w-7 text-primary" />
              </span>
              {temperature ? (
                <p className="text-display font-bold tabular-nums text-text">
                  {temperature}
                </p>
              ) : (
                <p className="text-body font-medium text-text-muted">
                  {t('weather.unavailableValue')}
                </p>
              )}
              <span
                className={`inline-flex items-center gap-1 rounded-full border bg-surface-raised px-2 py-0.5 text-caption ${conditionBadgeTone(
                  current.condition,
                )}`}
              >
                {t(
                  `weather.conditions.${conditionLabelKey(current.condition)}`,
                )}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-2">
              {apparent ? (
                <WeatherMetric
                  icon={
                    <Thermometer
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0"
                    />
                  }
                  label={t('weather.feelsLike')}
                  value={apparent}
                />
              ) : null}
              {wind ? (
                <WeatherMetric
                  icon={
                    <Wind aria-hidden="true" className="h-4 w-4 shrink-0" />
                  }
                  label={t('weather.wind')}
                  value={wind}
                />
              ) : null}
              {current.relativeHumidityPercent !== null ? (
                <WeatherMetric
                  icon={
                    <Droplets aria-hidden="true" className="h-4 w-4 shrink-0" />
                  }
                  label={t('weather.humidity')}
                  value={formatWholePercent(
                    current.relativeHumidityPercent,
                    locale,
                  )}
                />
              ) : null}
              {precipitation ? (
                <WeatherMetric
                  icon={
                    <Umbrella aria-hidden="true" className="h-4 w-4 shrink-0" />
                  }
                  label={t('weather.precipitation')}
                  value={precipitation}
                />
              ) : null}
            </dl>
          </>
        ) : (
          <p className="text-body text-text-muted">
            {t('weather.unavailableValue')}
          </p>
        )}
      </div>

      {updatedAt || observationAge ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-caption tabular-nums text-text-muted">
          {updatedAt ? (
            <p>{t('weather.updated', { time: updatedAt })}</p>
          ) : null}
          {observationAge ? (
            <p>{t('weather.observationAge', { age: observationAge })}</p>
          ) : null}
        </div>
      ) : null}

      <WeatherForecastList hours={state.hours} unit={unit} locale={locale} />

      {state.coverage === 'partial' ? (
        <p className="text-caption text-text-muted">
          {t('weather.coveragePartial')}
        </p>
      ) : null}
      {state.coverage === 'unavailable' ? (
        <p className="text-caption text-text-muted">
          {t('weather.coverageUnavailableForecast')}
        </p>
      ) : null}

      <p className="border-t border-border/60 pt-3 text-caption text-text-muted">
        {t('weather.attribution')}{' '}
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noreferrer noopener"
          className="rounded-control text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {t('weather.attributionLink')}
        </a>
      </p>
    </section>
  )
}
