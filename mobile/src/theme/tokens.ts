/**
 * Design tokens — design system « Apple × fitness ».
 *
 * Règle d'or (AGENTS.md) : les composants n'utilisent QUE ces tokens.
 * Aucune couleur, rayon ou taille « en dur » dans l'interface.
 *
 * Identité : discipline Apple (espace, hiérarchie, matérialité) + signature
 * fitness « volt », déclinée selon le thème :
 * - **sombre** : volt électrique (`#a3e635`) — l'énergie de la nuit ; le CTA
 *   porte le volt lui-même, le texte posé dessus est quasi-noir ;
 * - **clair** : CTA quasi-noir premium (`primary` `#101114`, texte blanc) —
 *   le vert se fait DISCRET : accent lime profond (`#4d7c0f`, ~5:1 sur
 *   blanc) réservé aux icônes, onglets, sélections et pastilles ; le lime
 *   électrique vibrerait sur fond clair.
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
  /** Accent : clair = quasi-noir premium (CTA) ; sombre = volt électrique. */
  primary: string;
  primaryForeground: string;
  /** Texte interactif (liens). */
  link: string;
  /**
   * Vert signature : clair = accent discret (icônes, onglets, sélections) ;
   * sombre = volt électrique (fonds, halos).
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
  // Fonds neutres frais (papier clair) — cartes blanches, texte quasi-noir.
  background: '#f4f5f9',
  foreground: '#16171c',
  card: '#ffffff',
  cardForeground: '#16171c',
  popover: '#ffffff',
  popoverForeground: '#16171c',
  // CTA clair = quasi-noir premium (style Apple/Whoop) : pilule noire au
  // texte blanc, très épuré ; le vert se fait alors discret (icônes, tabs).
  primary: '#101114',
  primaryForeground: '#ffffff',
  link: '#3f6212',
  // Vert « signature » décliné clair : accent lime PROFOND (lime-700, ~5:1
  // sur blanc) — réservé aux icônes, onglets, sélections et pastilles. Le
  // CTA clair, lui, porte `primary` (quasi-noir premium) ; le lime
  // électrique vibrerait sur fond clair. Même famille que `link`/`ring`
  // (lime-800), l'ensemble reste cohérent.
  volt: '#4d7c0f',
  voltStrong: '#3f6212',
  // Texte posé sur le vert clair = blanc (contraste ~5:1 sur lime-700).
  voltForeground: '#ffffff',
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
  // Bordures adoucies : la carte se détache par l'ombre, pas par un trait dur.
  border: '#dfe2e9',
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
 * Halo clair : ombre neutre douce. Le CTA clair est en lime profond (surface
 * calme) — un halo lime sur fond clair ternirait l'ensemble ; la carte se
 * détache par l'ombre, dans l'esprit épuré de la déclinaison claire.
 */
export const glowLight = {
  shadowColor: '#101114',
  shadowOpacity: 0.18,
  shadowRadius: 20,
  shadowOffset: { width: 0, height: 6 },
  elevation: 5,
} as const;