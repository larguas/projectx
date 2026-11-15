import * as React from 'react'
import { flexRender, type RowData, type SortingState } from '@tanstack/react-table'
// TanStack Table v9.x a déplacé l'API classique (useReactTable + row models)
// dans le sous-chemin `/legacy` ; la nouvelle API (`useTable`) à slots de
// features sera adoptée si les features de l'app en ont besoin. On reste sur
// l'API stable et éprouvée ici (compatibilité v8, générique sur TData).
import {
  getCoreRowModel,
  getSortedRowModel,
  useLegacyTable,
  type LegacyColumnDef,
  type LegacyHeader,
} from '@tanstack/react-table/legacy'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

interface DataTableProps<TData extends RowData> {
  columns: LegacyColumnDef<TData, unknown>[]
  /** Lignes de la page courante (champ `results` du backend). */
  data: TData[]
  /** Nombre total d'éléments côté serveur (champ `count` du backend). */
  totalCount?: number
  /** Page courante, à partir de 1 (comme le paramètre `page` du backend). */
  page?: number
  pageSize?: number
  onPageChange?: (page: number) => void
  /** Notifie un tri demandé : l'appelant peut relancer la requête (tri serveur).
   *  Le composant trie aussi les lignes visibles (tri intra-page). */
  onSortingChange?: (sorting: SortingState) => void
  getRowId?: (row: TData) => string
  /** Contenu affiché quand il n'y a aucune ligne. */
  emptyMessage?: React.ReactNode
  className?: string
}

/**
 * Table de données minimaliste (TanStack Table).
 * - Desktop : tableau avec en-têtes triables (aria-sort).
 * - Mobile : version cartes (une carte par ligne), même rendu des cellules.
 * - Pagination alignée sur le backend (`page`/`page_size`, `count`).
 */
export function DataTable<TData extends RowData>({
  columns,
  data,
  totalCount,
  page = 1,
  pageSize = 20,
  onPageChange,
  onSortingChange,
  getRowId,
  emptyMessage,
  className,
}: DataTableProps<TData>) {
  const { t } = useTranslation()
  const [sorting, setSorting] = React.useState<SortingState>([])

  const table = useLegacyTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater
      setSorting(next)
      onSortingChange?.(next)
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId,
    manualPagination: true,
  })

  const rows = table.getRowModel().rows
  // Libellés d'en-tête pour la version cartes (mobile) : le rendu de `header`
  // attend un HeaderContext, on le récupère depuis les headers feuilles.
  const headerByColumnId = new Map<string, LegacyHeader<TData>>(
    table.getLeafHeaders().map((h) => [h.column.id, h]),
  )
  const pageCount = totalCount !== undefined ? Math.max(1, Math.ceil(totalCount / pageSize)) : 1
  const hasPagination = totalCount !== undefined && onPageChange !== undefined && pageCount > 1

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      {/* Version tableau (desktop). */}
      <div className="hidden overflow-hidden rounded-md border border-border bg-card md:block">
        <table className="w-full caption-bottom text-sm">
          <thead className="border-b border-border bg-secondary/50">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sortable = header.column.getCanSort()
                  const direction = header.column.getIsSorted()
                  return (
                    <th
                      key={header.id}
                      aria-sort={
                        direction === 'asc'
                          ? 'ascending'
                          : direction === 'desc'
                            ? 'descending'
                            : undefined
                      }
                      className="h-11 px-4 text-left align-middle font-medium text-muted-foreground"
                    >
                      {header.isPlaceholder ? null : sortable ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-xs transition-colors duration-(--duration-fast)',
                            'hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                          )}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {direction === 'asc' ? (
                            <ArrowUp className="size-3.5" aria-hidden />
                          ) : direction === 'desc' ? (
                            <ArrowDown className="size-3.5" aria-hidden />
                          ) : (
                            <ChevronsUpDown className="size-3.5 opacity-50" aria-hidden />
                          )}
                          <span className="sr-only">
                            {direction === 'asc'
                              ? t('dataTable.sortAscending')
                              : direction === 'desc'
                                ? t('dataTable.sortDescending')
                                : t('dataTable.sortNone')}
                          </span>
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  )
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-12 text-center text-muted-foreground"
                >
                  {emptyMessage ?? t('dataTable.empty')}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-border transition-colors duration-(--duration-fast) last:border-b-0 hover:bg-accent/40"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-3 align-middle">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Version cartes (mobile). */}
      <ul className="flex flex-col gap-3 md:hidden">
        {rows.length === 0 && (
          <li className="rounded-md border border-border bg-card px-4 py-12 text-center text-sm text-muted-foreground">
            {emptyMessage ?? t('dataTable.empty')}
          </li>
        )}
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-col gap-2 rounded-md border border-border bg-card p-4 shadow-soft"
          >
            {row.getVisibleCells().map((cell) => {
              const header = headerByColumnId.get(cell.column.id)
              return (
                <div key={cell.id} className="flex items-baseline justify-between gap-4 text-sm">
                  <span className="text-muted-foreground">
                    {header
                      ? flexRender(header.column.columnDef.header, header.getContext())
                      : null}
                  </span>
                  <span className="text-right">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </span>
                </div>
              )
            })}
          </li>
        ))}
      </ul>

      {/* Pagination (alignée sur le backend : page 1-based, count). */}
      {hasPagination && (
        <nav
          aria-label={t('dataTable.pagination')}
          className="flex items-center justify-between gap-4"
        >
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {t('dataTable.pageInfo', { page, pageCount })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => onPageChange?.(page - 1)}
            >
              {t('dataTable.previous')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= pageCount}
              onClick={() => onPageChange?.(page + 1)}
            >
              {t('dataTable.next')}
            </Button>
          </div>
        </nav>
      )}
    </div>
  )
}
