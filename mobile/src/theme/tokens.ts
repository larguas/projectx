/**
 * Design tokens — design system « Apple × fitness » (miroir de
 * `frontend/src/styles/tokens.css`).
 *
 * Règle d'or (AGENTS.md) : les composants n'utilisent QUE ces tokens.
 * Aucune couleur, rayon ou taille « en dur » dans l'interface.
 *
 * Identité : discipline Apple (espace, hiérarchie, matérialité floutée)
 * + signature fitness « volt » (lime électrique → turquoise). Le volt ne
 * sert jamais de texte posé sur fond clair sans quasi-noir : il porte les
 * CTA, les halos et les tuiles.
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
  /** Accent : clair = quasi-noir premium ; sombre = volt électrique. */
  primary: string;
  primaryForeground: string;
  /** Texte interactif (liens). */
  link: string;
  /** Signature fitness : volt électrique (fonds, dégradés, halos). */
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
  background: '#f4f5f9',
  foreground: '#16171c',
  card: '#ffffff',
  cardForeground: '#16171c',
  popover: '#ffffff',
  popoverForeground: '#16171c',
  primary: '#101114',
  primaryForeground: '#ffffff',
  link: '#3f6212',
  volt: '#a3e635',
  voltStrong: '#65a30d',
  voltForeground: '#101114',
  secondary: '#e9ebf1',
  secondaryForeground: '#16171c',
  muted: '#e9ebf1',
  mutedForeground: '#575d6b',
  accent: '#e2e5ec',
  accentForeground: '#16171c',
  destructive: '#b91c1c',
  destructiveForeground: '#ffffff',
  success: '#166534',
  warning: '#92400e',
  border: '#d9dce4',
  input: '#cfd3dc',
  ring: '#3f6212',
  overlay: 'rgba(0, 0, 0, 0.45)',
  chartGrid: '#e7e9ef',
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

/** Halo coloré réservé aux surfaces « signature » (CTA volt). */
export const glow = {
  shadowColor: '#84cc16',
  shadowOpacity: 0.35,
  shadowRadius: 32,
  shadowOffset: { width: 0, height: 8 },
  elevation: 8,
} as const;