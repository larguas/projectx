/**
 * Design tokens — design system « Apple × fitness ».
 *
 * Règle d'or (AGENTS.md) : les composants n'utilisent QUE ces tokens.
 * Aucune couleur, rayon ou taille « en dur » dans l'interface.
 *
 * Identité : discipline Apple (espace, hiérarchie, matérialité) + signature
 * fitness « vert », déclinée selon le thème :
 * - **sombre** : volt électrique (`#a3e635`) — l'énergie de la nuit ; le CTA
 *   porte le volt lui-même, le texte posé dessus est quasi-noir ;
 * - **clair** : recette « Strava × Apple » (déc. 2026, après investigation) :
 *   surfaces calmes (gris Apple `#f5f5f7`, cartes blanches, texte `#1d1d1f`,
 *   gris graphite `#6e6e73`) + UN SEUL accent — un vert sport frais
 *   (`#15803d`, ~5:1 sur blanc, texte blanc dessus) — utilisé partout de
 *   façon cohérente : CTA, onglets actifs, icônes, sélections. Le lime
 *   électrique vibrerait sur fond clair et le lime foncé tire au olive ;
 *   le vert « pelouse » (teinte ~140°) reste net et lisible à toute taille.
 *
 * Écart assumé vs `frontend/src/styles/tokens.css` : la déclinaison claire
 * mobile est affinée à la demande utilisateur (déc. 2026) — le frontend
 * conserve sa propre palette ; la structure des tokens reste identique.
 */

/** Palette catégorielle (14 teintes, lisible en clair et pour les daltoniens). */
export const chartPalette = {
  light: [
    '#65a30d',
    '#d97706',
    '#0f766e',
    '#b91c1c',
    '#7c3aed',
    '#db2777',
    '#0284c7',
    '#6b7280',
    '#ca8a04',
    '#16a34a',
    '#2563eb',
    '#c026d3',
    '#ea580c',
    '#78350f',
  ],
  dark: [
    '#a3e635',
    '#fbbf24',
    '#2dd4bf',
    '#ff7b72',
    '#c4a5ff',
    '#ff8fc7',
    '#7dd3fc',
    '#9ca3af',
    '#facc15',
    '#4ade80',
    '#60a5fa',
    '#e879f9',
    '#fb923c',
    '#22d3ee',
  ],
} as const;

/** Palette séquentielle (intensités, teinte volt unique). */
export const sequentialPalette = {
  light: ['#f0f9d9', '#ddf2b0', '#c1e77c', '#a3e635', '#65a30d'],
  dark: ['#1b290d', '#2a3d12', '#42601a', '#6fa02a', '#bef264'],
} as const;

export interface ThemeColors {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  /** Accent des CTA (= `volt` dans les deux thèmes) : clair = vert sport, sombre = volt électrique. */
  primary: string;
  primaryForeground: string;
  /** Texte interactif (liens). */
  link: string;
  /**
   * Vert signature : clair = vert sport frais `#15803d` (CTA, onglets,
   * icônes, sélections — un seul accent, recette Strava) ; sombre = volt
   * électrique (fonds, halos).
   */
  volt: string;
  voltStrong: string;
  voltForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  success: string;
  warning: string;
  border: string;
  input: string;
  ring: string;
  overlay: string;
  /** Grille des graphiques, quasi invisible. */
  chartGrid: string;
  chartTooltip: string;
}

export const lightColors: ThemeColors = {
  // Surfaces calmes « Apple × Strava » : gris Apple signature pour le fond,
  // cartes blanches, texte quasi-noir, gris graphite pour le secondaire.
  background: '#f5f5f7',
  foreground: '#1d1d1f',
  card: '#ffffff',
  cardForeground: '#1d1d1f',
  popover: '#ffffff',
  popoverForeground: '#1d1d1f',
  // CTA = l'accent lui-même (recette Strava : un seul accent, partout le
  // même) — vert sport frais ~5:1 sur blanc, texte blanc.
  primary: '#15803d',
  primaryForeground: '#ffffff',
  link: '#15803d',
  // Vert « signature » clair : teinte ~140° (vert « pelouse »), ni olive
  // (lime foncé) ni électrique (lime clair) — lisible en icône comme en
  // texte, calme en fond ; le sombre garde le volt électrique.
  volt: '#15803d',
  voltStrong: '#166534',
  // Texte posé sur le vert clair = blanc (~5:1, AA tous corpus).
  voltForeground: '#ffffff',
  secondary: '#e9e9ee',
  secondaryForeground: '#1d1d1f',
  muted: '#e9e9ee',
  mutedForeground: '#6e6e73',
  accent: '#dfdfe5',
  accentForeground: '#1d1d1f',
  destructive: '#b91c1c',
  destructiveForeground: '#ffffff',
  success: '#166534',
  warning: '#92400e',
  // Bordures douces : la carte se détache par l'ombre, pas par un trait dur.
  border: '#e2e2e7',
  input: '#d5d5db',
  ring: '#15803d',
  overlay: 'rgba(0, 0, 0, 0.45)',
  chartGrid: '#e8e8ec',
  chartTooltip: 'rgba(255, 255, 255, 0.94)',
};

export const darkColors: ThemeColors = {
  background: '#07080c',
  foreground: '#f4f5f7',
  card: '#13151c',
  cardForeground: '#f4f5f7',
  popover: '#1a1d25',
  popoverForeground: '#f4f5f7',
  primary: '#a3e635',
  primaryForeground: '#101114',
  link: '#bef264',
  volt: '#a3e635',
  voltStrong: '#bef264',
  voltForeground: '#101114',
  secondary: '#1c1f27',
  secondaryForeground: '#f4f5f7',
  muted: '#1c1f27',
  mutedForeground: '#a0a6b1',
  accent: '#23262f',
  accentForeground: '#f4f5f7',
  destructive: '#ff453a',
  destructiveForeground: '#ffffff',
  success: '#4ade80',
  warning: '#ffb454',
  border: 'rgba(255, 255, 255, 0.12)',
  input: 'rgba(255, 255, 255, 0.22)',
  ring: '#a3e635',
  overlay: 'rgba(0, 0, 0, 0.6)',
  chartGrid: 'rgba(255, 255, 255, 0.08)',
  chartTooltip: 'rgba(26, 29, 37, 0.94)',
};

/** Rayons (4 / 8 / 12 / 18 / 28 px) — coins arrondis généreux, style Apple. */
export const radius = {
  xxs: 3,
  xs: 8,
  sm: 12,
  md: 18,
  lg: 28,
  full: 999,
} as const;

/** Espacement : base de 8 px. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/** Typographie : pile système (SF Pro sur iOS), graisses 400/500/600. */
export const typography = {
  /** Grand titre d'écran (display). */
  display: { fontSize: 34, fontWeight: '600' as const, letterSpacing: -0.8 },
  title: { fontSize: 28, fontWeight: '600' as const, letterSpacing: -0.6 },
  heading: { fontSize: 22, fontWeight: '600' as const, letterSpacing: -0.4 },
  subheading: { fontSize: 17, fontWeight: '600' as const, letterSpacing: -0.3 },
  body: { fontSize: 17, fontWeight: '400' as const, letterSpacing: -0.2 },
  callout: { fontSize: 16, fontWeight: '400' as const },
  footnote: { fontSize: 13, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '500' as const, letterSpacing: 0.2 },
} as const;

/** Mouvement : transitions courtes, courbe douce type ressort. */
export const motion = {
  fast: 200,
  base: 300,
  slow: 400,
  easeSoft: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
  easeSpring: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
} as const;

/** Ombres douces (RN : shadowColor + offsets). */
export const shadows = {
  soft: {
    shadowColor: '#101114',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  card: {
    shadowColor: '#101114',
    shadowOpacity: 0.06,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  elevated: {
    shadowColor: '#101114',
    shadowOpacity: 0.12,
    shadowRadius: 44,
    shadowOffset: { width: 0, height: 18 },
    elevation: 6,
  },
} as const;

/**
 * Halo coloré des surfaces « signature » — thème SOMBRE : le CTA y est en
 * volt électrique, le halo lime prolonge cette énergie sur fond nuit.
 */
export const glow = {
  shadowColor: '#84cc16',
  shadowOpacity: 0.35,
  shadowRadius: 32,
  shadowOffset: { width: 0, height: 8 },
  elevation: 8,
} as const;

/**
 * Halo clair : ombre neutre douce. Le CTA clair est en vert sport (surface
 * déjà vive) — un halo coloré sur fond clair ternirait l'ensemble ; la carte
 * se détache par l'ombre, dans l'esprit épuré de la déclinaison claire.
 */
export const glowLight = {
  shadowColor: '#101114',
  shadowOpacity: 0.18,
  shadowRadius: 20,
  shadowOffset: { width: 0, height: 6 },
  elevation: 5,
} as const;