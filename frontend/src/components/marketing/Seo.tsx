import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { env } from '@/lib/env'

interface SeoProps {
  /** Titre de la page (déjà localisé). */
  title: string
  /** Description meta (déjà localisée). */
  description: string
  /** Chemin de la page pour le canonical et `og:url` ; défaut : chemin courant. */
  path?: string
}

/** Crée ou met à jour une balise `<meta>` par attribut + clé. */
function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attr, key)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

/** Crée ou met à jour le `<link rel="canonical">`. */
function upsertCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }
  link.setAttribute('href', href)
}

/**
 * SEO de base par page (F04) : titre, description, Open Graph / Twitter,
 * canonical et langue du document. Sans dépendance externe ; les valeurs
 * sont écrites dans le DOM à chaque rendu (les pages vitrines se remplacent).
 */
export function Seo({ title, description, path }: SeoProps) {
  const { i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'

  useEffect(() => {
    document.title = title
    document.documentElement.lang = lang
    upsertMeta('name', 'description', description)

    const url = new URL(path ?? window.location.pathname, window.location.origin).toString()
    const image = new URL('/og-image.png', window.location.origin).toString()
    upsertMeta('property', 'og:title', title)
    upsertMeta('property', 'og:description', description)
    upsertMeta('property', 'og:type', 'website')
    upsertMeta('property', 'og:url', url)
    upsertMeta('property', 'og:site_name', env.appName)
    upsertMeta('property', 'og:image', image)
    upsertMeta('name', 'twitter:card', 'summary_large_image')
    upsertMeta('name', 'twitter:title', title)
    upsertMeta('name', 'twitter:description', description)
    upsertMeta('name', 'twitter:image', image)
    upsertCanonical(url)
  }, [title, description, path, lang])

  return null
}
