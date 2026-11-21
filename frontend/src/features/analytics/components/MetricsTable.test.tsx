import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { ChannelMetrics, MetricValue } from '../types'

import { MetricsTable } from './MetricsTable'

/** Deux canaux EMG (le premier normalisé en % MVC) + un indicateur de niveau séance. */
const channels: ChannelMetrics[] = [
  {
    channelId: 1,
    label: 'Deltoïde gauche',
    metrics: [
      { id: 'rms', value: 34.5, unit: '%', precision: 1, normalized: true },
      { id: 'active_duration', value: 9.25, unit: '', precision: 0, normalized: false },
      { id: 'activation_ratio', value: 0.13, unit: '%', precision: 0, normalized: false },
    ],
  },
  {
    channelId: 2,
    label: 'Deltoïde droit',
    metrics: [{ id: 'rms', value: 412.8, unit: 'µV', precision: 1, normalized: false }],
  },
]

const sessionLevel: MetricValue[] = [
  { id: 'repetition_count', value: 12, unit: '', precision: 0, normalized: false },
]

/** Lit un Blob en octets (jsdom n'a pas `Blob.arrayBuffer()`). */
function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

/** Lit un Blob en texte (jsdom n'a pas `Blob.text()`). */
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

describe('MetricsTable', () => {
  it('affiche les valeurs formatées (fr), unités et libellés, colonne % MVC incluse', () => {
    render(<MetricsTable channels={channels} sessionLevel={sessionLevel} />)

    expect(screen.getByTestId('analytics-metrics-table')).toBeInTheDocument()
    expect(screen.getByText('Indicateurs détaillés')).toBeInTheDocument()
    const table = screen.getByRole('table')

    // Les cinq colonnes, dont « % MVC » (au moins une valeur normalisée). Le nom
    // accessible inclut l'état de tri (« … Non trié ») → correspondance par préfixe.
    for (const name of ['Muscle / côté', 'Indicateur', 'Valeur', 'Unité', '% MVC']) {
      expect(
        within(table).getByRole('columnheader', { name: new RegExp(`^${name}`) }),
      ).toBeInTheDocument()
    }

    // Valeurs formatées : décimales françaises, durée mm:ss, ratio en %, entier.
    expect(within(table).getByText('34,5')).toBeInTheDocument()
    expect(within(table).getByText('00:09')).toBeInTheDocument()
    expect(within(table).getByText('13')).toBeInTheDocument()
    expect(within(table).getByText('412,8')).toBeInTheDocument()
    expect(within(table).getByText('12')).toBeInTheDocument()

    // Libellés d'indicateurs et canaux (le niveau séance n'a pas de canal).
    expect(within(table).getAllByText('RMS')).toHaveLength(2)
    expect(within(table).getByText('Durée active')).toBeInTheDocument()
    expect(within(table).getByText('Rapport d’activation')).toBeInTheDocument()
    expect(within(table).getByText('Répétitions')).toBeInTheDocument()
    expect(within(table).getAllByText('Deltoïde gauche')).toHaveLength(3)

    // Unités : « % » pour la valeur normalisée et le ratio, « µV » sinon.
    expect(within(table).getAllByText('%')).toHaveLength(2)
    expect(within(table).getByText('µV')).toBeInTheDocument()

    // Badge « % MVC » sur la ligne normalisée (en plus de l'en-tête de colonne).
    expect(within(table).getAllByText('% MVC')).toHaveLength(2)
  })

  it('masque la colonne % MVC quand aucune valeur n’est normalisée', () => {
    const plain = channels.map((channel) => ({
      ...channel,
      metrics: channel.metrics.map((metric) => ({ ...metric, normalized: false })),
    }))
    render(<MetricsTable channels={plain} sessionLevel={sessionLevel} />)

    expect(screen.queryByRole('columnheader', { name: /% MVC/ })).toBeNull()
  })

  it('exporte un CSV BOM contenant exactement ce qui est affiché (ordre, échappement)', async () => {
    const createdBlobs: Blob[] = []
    const anchors: HTMLAnchorElement[] = []
    const createObjectUrlSpy = vi.fn((blob: Blob) => {
      createdBlobs.push(blob)
      return 'blob:mock-analytics-metrics'
    })
    const revokeObjectUrlSpy = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlSpy, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrlSpy, configurable: true })
    // Capture le lien de téléchargement créé par le composant.
    const originalCreateElement = document.createElement.bind(document)
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tagName: string) => {
        const element = originalCreateElement(tagName)
        if (tagName === 'a') anchors.push(element as HTMLAnchorElement)
        return element
      })
    const clickSpy = vi.spyOn(HTMLElement.prototype, 'click').mockImplementation(() => {})

    try {
      render(<MetricsTable channels={channels} sessionLevel={sessionLevel} />)
      fireEvent.click(screen.getByRole('button', { name: 'Exporter en CSV' }))

      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
      const blob = createdBlobs[0]
      expect(blob.type).toBe('text/csv;charset=utf-8')
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-analytics-metrics')
      expect(clickSpy).toHaveBeenCalledTimes(1)
      expect(anchors).toHaveLength(1)
      expect(anchors[0].download).toBe('analytics-metrics.csv')
      expect(anchors[0].href).toBe('blob:mock-analytics-metrics')

      // BOM UTF-8 en tête de fichier (Excel détecte l'encodage des accents).
      const bytes = await readBlobBytes(blob)
      expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])

      // Le décodage UTF-8 (FileReader) retire le BOM : en-tête + lignes dans
      // l'ordre affiché, virgules locales échappées.
      const content = await readBlob(blob)
      expect(content).toBe(
        'Muscle / côté,Indicateur,Valeur,Unité,% MVC\n' +
          'Deltoïde gauche,RMS,"34,5",%,% MVC\n' +
          'Deltoïde gauche,Durée active,00:09,—,—\n' +
          'Deltoïde gauche,Rapport d’activation,13,%,—\n' +
          'Deltoïde droit,RMS,"412,8",µV,—\n' +
          '—,Répétitions,12,—,—',
      )
    } finally {
      clickSpy.mockRestore()
      createElementSpy.mockRestore()
      delete (URL as unknown as Record<string, unknown>).createObjectURL
      delete (URL as unknown as Record<string, unknown>).revokeObjectURL
    }
  })
})
