import type { ImportFormatData } from './importApi'

/**
 * Aperçu local du fichier (F17) : seules les premières octets sont lues —
 * jamais le fichier entier en mémoire.
 */
export const PREVIEW_BYTES = 65536

/** En-tête analysé : colonne horodatage + colonnes de données restantes. */
export interface ParsedHeader {
  /** Nom exact de la colonne horodatage détectée. */
  timestamp: string
  /** Colonnes de données (toutes sauf la colonne horodatage). */
  dataColumns: string[]
}

/** Lit l'en-tête du fichier : `file.slice(0, 65536)` uniquement. */
export async function readFilePreview(file: File): Promise<string> {
  return file.slice(0, PREVIEW_BYTES).text()
}

/** Taille lisible d'un fichier (affichage seul, pas de logique métier). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`
}

/** Séparateur accepté le plus fréquent dans la ligne d'en-tête (règle v1). */
export function detectSeparator(headerLine: string, candidates: readonly string[]): string {
  let best = ','
  let bestCount = -1
  for (const candidate of candidates) {
    const count = headerLine.split(candidate).length - 1
    if (count > bestCount) {
      best = candidate
      bestCount = count
    }
  }
  return best
}

/**
 * Analyse la ligne d'en-tête : repère la colonne horodatage (noms acceptés par
 * le format, insensible à la casse) et renvoie les colonnes de données.
 * `null` si aucune colonne horodatage n'est reconnue.
 */
export function parseHeader(previewText: string, format: ImportFormatData): ParsedHeader | null {
  const lines = previewText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return null

  const separator = detectSeparator(lines[0], format.separators)
  const cells = lines[0]
    .split(separator)
    .map((cell) => cell.trim())
    .filter(Boolean)
  const accepted = format.timestamp_columns.map((name) => name.toLowerCase())
  const timestampIndex = cells.findIndex((cell) => accepted.includes(cell.toLowerCase()))
  if (timestampIndex === -1 || cells.length < 2) return null

  return {
    timestamp: cells[timestampIndex],
    dataColumns: cells.filter((_, index) => index !== timestampIndex),
  }
}
