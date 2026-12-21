// Type des ressources de traduction — dérivé du pack source (en), qui fait foi.
import { en } from './locales/en'

/** Remplace les littéraux par `string` tout en conservant l'arbre de clés. */
type Stringify<T> = {
    [K in keyof T]: T[K] extends string ? string : Stringify<T[K]>
}

/**
 * Forme du pack partagé (`common`, `analytics`, `insights`, `sessions`,
 * `signals`). Les extensions par app (`frontend/src/i18n/ext`,
 * `mobile/src/i18n/ext`) dérivent leur propre forme de leur `en` respectif.
 * Une clé manquante dans une langue = erreur de compilation.
 */
export type SharedTranslation = Stringify<typeof en.translation>
