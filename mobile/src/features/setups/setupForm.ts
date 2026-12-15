/**
 * F09 (mobile) — logique pure des lignes de canaux d'un placement.
 *
 * Portage mobile de la logique de `ChannelRowsEditor` du frontend : une ligne
 * par canal (capteur optionnel, numéro ≥ 1, muscle, côté ; en mode détaillé :
 * note de position, distance inter-électrodes, préparation cutanée). Pas de
 * photo (non-objectif mobile).
 *
 * La géométrie du placement visuel (`position_x`/`position_y`/`body_view`) est
 * un champ de PASSERELLE : non éditable ici, mais conservé pour ne pas la
 * perdre au remplacement des canaux d'un setup créé dans l'éditeur web.
 *
 * La validation renvoie des clés i18n (sous `settings.setups.errors`) :
 * l'écran traduit via `t(key)`.
 */

import type { components } from '@/api/schema';
import type { SetupChannelInput, Side } from './setupApi';

type SetupChannel = components['schemas']['SetupChannel'];

/** État d'une ligne de canal (valeurs brutes ; parsing à l'envoi). */
export interface ChannelRowState {
  key: string;
  /** UUID du capteur, ou `''` pour un placement sans capteur précis. */
  device: string;
  channel_id: string;
  muscle: string;
  side: Side;
  /**
   * Géométrie du placement visuel (ratios 0..1 du schéma + vue) : champ de
   * PASSERELLE — non éditable ici (le placement visuel est l'éditeur dédié),
   * mais conservé pour ne pas la perdre au remplacement des canaux.
   */
  position_x: number | null;
  position_y: number | null;
  body_view: 'front' | 'back' | null;
  position_note: string;
  inter_electrode_distance_mm: string;
  skin_prep_done: boolean;
}

let rowSeq = 0;

/** Nouvelle ligne vide (côté `na` par défaut, comme le backend). */
export function emptyChannelRow(): ChannelRowState {
  rowSeq += 1;
  return {
    key: `row-${Date.now()}-${rowSeq}`,
    device: '',
    channel_id: '1',
    muscle: '',
    side: 'na',
    position_x: null,
    position_y: null,
    body_view: null,
    position_note: '',
    inter_electrode_distance_mm: '',
    skin_prep_done: false,
  };
}

/** Pré-remplit une ligne depuis un canal existant (édition des canaux). */
export function channelRowFrom(channel: SetupChannel): ChannelRowState {
  return {
    ...emptyChannelRow(),
    device: channel.device?.id ?? '',
    channel_id: String(channel.channel_id),
    muscle: channel.muscle.id,
    side: channel.side,
    position_x: channel.position_x ?? null,
    position_y: channel.position_y ?? null,
    body_view: channel.body_view ?? null,
    position_note: channel.position_note ?? '',
    inter_electrode_distance_mm:
      channel.inter_electrode_distance_mm === null ||
      channel.inter_electrode_distance_mm === undefined
        ? ''
        : String(channel.inter_electrode_distance_mm),
    skin_prep_done: channel.skin_prep_done === true,
  };
}

/**
 * Un canal porte-t-il un champ détaillé ? (pré-remplit le mode détaillé du
 * formulaire de canaux — sinon les champs seraient perdus à l'enregistrement).
 * Pas de champ photo : non-objectif mobile.
 */
export function channelHasDetailedFields(channel: SetupChannel): boolean {
  return (
    channel.position_note !== '' ||
    channel.inter_electrode_distance_mm !== null ||
    channel.skin_prep_done !== null
  );
}

/** Erreurs par ligne : clé de ligne → champ (`muscle`, `channel_id`…) → clé i18n. */
export type ChannelRowErrors = Record<string, Record<string, string>>;

/**
 * Validation client des lignes avant envoi (le backend reste l'autorité :
 * doublons `(device, canal)`, unicité `(athlete, name, version)`…). Renvoie
 * les clés i18n par ligne ; objet vide si tout est valide.
 */
export function validateChannelRows(
  rows: readonly ChannelRowState[],
): ChannelRowErrors {
  const errors: ChannelRowErrors = {};
  const seenPairs = new Set<string>();

  for (const row of rows) {
    const fields: Record<string, string> = {};
    if (row.muscle === '') fields.muscle = 'settings.setups.errors.channelMuscleRequired';

    const channelNum = Number(row.channel_id);
    if (!Number.isInteger(channelNum) || channelNum < 1) {
      fields.channel_id = 'settings.setups.errors.channelIdInvalid';
    }

    const pairKey = `${row.device === '' ? 'none' : row.device}:${channelNum}`;
    if (seenPairs.has(pairKey)) {
      fields.channel_id = 'settings.setups.errors.channelDuplicate';
    }
    seenPairs.add(pairKey);

    if (row.inter_electrode_distance_mm.trim() !== '') {
      const distance = Number(row.inter_electrode_distance_mm);
      if (!Number.isFinite(distance) || distance <= 0) {
        fields.inter_electrode_distance_mm = 'settings.setups.errors.distanceInvalid';
      }
    }

    if (Object.keys(fields).length > 0) errors[row.key] = fields;
  }
  return errors;
}

/**
 * Conversion des lignes en entrées API (mode détaillé inclus) : la géométrie
 * de passerelle est renvoyée telle quelle. En mode simple, les champs
 * détaillés sont normalisés en défauts (note vide, distance/skin null) — le
 * backend recalcule alors le niveau de détail du setup.
 */
export function buildChannelInputs(
  rows: readonly ChannelRowState[],
  detailed: boolean,
): SetupChannelInput[] {
  return rows.map((row) => ({
    device: row.device === '' ? null : row.device,
    channel_id: Number(row.channel_id),
    muscle: row.muscle,
    side: row.side,
    position_x: row.position_x,
    position_y: row.position_y,
    body_view: row.body_view,
    position_note: detailed ? row.position_note.trim() : '',
    inter_electrode_distance_mm:
      detailed && row.inter_electrode_distance_mm.trim() !== ''
        ? Number(row.inter_electrode_distance_mm)
        : null,
    skin_prep_done: detailed ? row.skin_prep_done || null : null,
  }));
}

/**
 * Validation du nom d'un placement (règle frontend miroir) : requis après
 * trim, 200 caractères maximum. Renvoie une clé i18n ou `null` si valide.
 */
export function validateSetupName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'settings.setups.errors.nameRequired';
  if (trimmed.length > 200) return 'settings.setups.errors.nameInvalid';
  return null;
}
