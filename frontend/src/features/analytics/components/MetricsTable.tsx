import * as React from 'react'
import type { SortingState } from '@tanstack/react-table'
import {
  getCoreRowModel,
  getSortedRowModel,
  useLegacyTable,
  type LegacyColumnDef,
} from '@tanstack/react-table/legacy'
import { Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable } from '@/components/ui/data-table'

import { csvCell } from '../format'
import type { AllMetricId, ChannelMetrics, MetricValue } from '../types'

import { formatMetricValue } from './MetricCard'

/** Ligne plate du tableau : une par canal×métrique + lignes de niveau séance (canal vide). */
interface MetricsRow {
  channelLabel: string
  metricId: AllMetricId
  value: MetricValue
}

function buildRows(channels: ChannelMetrics[], sessionLevel: MetricValue[]): MetricsRow[] {
  const rows: MetricsRow[] = []
  for (const channel of channels) {
    for (const metric of channel.metrics) {
      rows.push({ channelLabel: channel.label, metricId: metric.id, value: metric })
    }
  }
  // Lignes de niveau séance : aucun libellé de canal (« — » à l'affichage).
  for (const metric of sessionLevel) {
    rows.push({ channelLabel: '', metricId: metric.id, value: metric })
  }
  return rows
}

interface MetricsTableProps {
  channels: ChannelMetrics[]
  sessionLevel: MetricValue[]
}

/**
 * Tableau détaillé des indicateurs (F11) : tri intra-page et export CSV côté
 * client. Le CSV contient exactement ce qui est affiché (mêmes colonnes, même
 * ordre de tri courant) ; les cellules passent par `csvCell()`.
 */
export function MetricsTable({ channels, sessionLevel }: MetricsTableProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language

  const rows = React.useMemo(() => buildRows(channels, sessionLevel), [channels, sessionLevel])

  // Colonne « % MVC » seulement si au moins une valeur est normalisée.
  const hasNormalized = React.useMemo(
    () =>
      channels.some((channel) => channel.metrics.some((metric) => metric.normalized)) ||
      sessionLevel.some((metric) => metric.normalized),
    [channels, sessionLevel],
  )

  const columns: LegacyColumnDef<MetricsRow, unknown>[] = [
    {
      id: 'channel',
      header: t('analytics.table.channel'),
      accessorFn: (row) => row.channelLabel,
      cell: ({ row }) =>
        row.original.channelLabel ? (
          <span className="font-medium">{row.original.channelLabel}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: 'metric',
      header: t('analytics.table.metric'),
      accessorFn: (row) => t(`analytics.metrics.${row.metricId}.label`),
      cell: ({ row }) => t(`analytics.metrics.${row.original.metricId}.label`),
    },
    {
      id: 'value',
      header: t('analytics.table.value'),
      // Tri numérique (les valeurs `null` restent triables, jamais source de crash).
      accessorFn: (row) => row.value.value,
      cell: ({ row }) => (
        <span className="tabular-nums">
          {formatMetricValue(
            row.original.metricId,
            row.original.value.value,
            locale,
            row.original.value.precision,
          )}
        </span>
      ),
    },
    {
      id: 'unit',
      header: t('analytics.table.unit'),
      accessorFn: (row) => row.value.unit || '—',
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.value.unit || '—'}</span>
      ),
    },
  ]

  if (hasNormalized) {
    columns.push({
      id: 'mvc',
      header: t('analytics.table.mvc'),
      accessorFn: (row) => (row.value.normalized ? 1 : 0),
      cell: ({ row }) =>
        row.original.value.normalized ? (
          <Badge variant="secondary">{t('analytics.table.mvc')}</Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    })
  }

  // Tri courant, synchronisé avec le DataTable (`onSortingChange`) : il sert à
  // l'export CSV pour que le fichier reprenne l'ordre affiché.
  const [sorting, setSorting] = React.useState<SortingState>([])
  const exportTable = useLegacyTable({
    data: rows,
    columns,
    state: { sorting },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  /** Texte CSV d'une cellule : exactement la chaîne affichée, échappée par `csvCell`. */
  function csvCellText(cell: { column: { id: string }; row: { original: MetricsRow } }): string {
    const row = cell.row.original
    switch (cell.column.id) {
      case 'channel':
        return csvCell(row.channelLabel || '—')
      case 'metric':
        return csvCell(t(`analytics.metrics.${row.metricId}.label`))
      case 'value':
        // Les valeurs localisées peuvent contenir des virgules (« 34,5 ») : échappement obligatoire.
        return csvCell(
          formatMetricValue(row.metricId, row.value.value, locale, row.value.precision),
        )
      case 'unit':
        return csvCell(row.value.unit || '—')
      case 'mvc':
        return csvCell(row.value.normalized ? t('analytics.table.mvc') : '—')
      default:
        return ''
    }
  }

  const handleExportCsv = () => {
    const lines: string[] = [columns.map((column) => csvCell(String(column.header))).join(',')]
    for (const row of exportTable.getRowModel().rows) {
      lines.push(row.getVisibleCells().map(csvCellText).join(','))
    }
    // BOM UTF-8 : Excel détecte l'encodage (accents des libellés).
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'analytics-metrics.csv'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <section data-testid="analytics-metrics-table" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-subheading font-semibold tracking-tight">
          {t('analytics.table.title')}
        </h3>
        <Button type="button" variant="secondary" size="sm" onClick={handleExportCsv}>
          <Download aria-hidden className="size-4" />
          {t('analytics.table.exportCsv')}
        </Button>
      </div>
      <DataTable
        columns={columns}
        data={rows}
        onSortingChange={setSorting}
        getRowId={(row) => `${row.channelLabel}:${row.metricId}`}
      />
    </section>
  )
}
