"""Catalogue des points de mensuration corporelle (feature 17).

Catalogue STATIQUE versionné dans le code (pas de table en base) : les points
sont des repères de mesure standards (pratique « couturier » / évaluation
sportive), stables entre les versions — en ajouter un est une évolution de
code (constante + rendu frontend), jamais une migration de données. Les
relevés existants gardent leurs valeurs : un point retiré du catalogue
deviendrait invisible (cas non prévu — le catalogue ne fait que grossir).

Champs :
- ``code`` : identifiant STABLE (snake_case) — clé des valeurs stockées et
  contrat API ; ne jamais renommer un code existant ;
- ``label_fr`` / ``label_en`` : nom du point (données, pas de la chrome
  d'interface — le frontend les choisit selon la langue) ;
- ``hint_fr`` / ``hint_en`` : repère de prise de mesure (« au point le plus
  étroit »…) — l'aide « couturier » affichée à la saisie ;
- ``view`` : vue du mannequin sur laquelle le point est marqué (``front`` /
  ``back``) — donnée de domaine (où on mesure), pas de rendu ;
- ``bilateral`` : le point se mesure PAR CÔTÉ (membres : bras, jambes) —
  chaque côté porte sa propre valeur (et sa propre courbe de suivi). Les
  points du tronc (cou, poitrine, taille, hanches) sont uniques ;
- ``order`` : ordre d'affichage (haut du corps vers le bas, puis face puis dos).

AUCUNE borne de saisie (ni par point, ni globale) : l'utilisateur saisit la
valeur qu'il veut — la seule limite est la précision de stockage du champ
``value_cm`` du modèle.

Les coordonnées de rendu sur le mannequin (slugs anatomiques de la librairie
frontend, offsets SVG, côtés gauche/droite) sont la responsabilité du
FRONTEND (``measurement-points``) : le backend ne connaît pas la bibliothèque
de rendu.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class MeasurementSite:
    """Un point de mensuration du catalogue (données + repères)."""

    code: str
    label_fr: str
    label_en: str
    hint_fr: str
    hint_en: str
    view: str
    bilateral: bool
    order: int


#: Vue du mannequin portant le point de mesure.
SITE_VIEWS = ("front", "back")

#: Côtés d'un point bilatéral, dans l'ordre canonique (gauche puis droite).
SIDES: tuple[str, ...] = ("left", "right")

# Catalogue initial — 9 points standards (tour de mètre, en cm).
# L'ordre suit le déroulé d'une prise de mesures : face (tête → pieds) puis dos.
# Les membres (bras, jambes) sont bilatéraux ; le tronc est unique.
MEASUREMENT_SITES: tuple[MeasurementSite, ...] = (
    MeasurementSite(
        code="neck",
        label_fr="Cou",
        label_en="Neck",
        hint_fr="Sous le larynx, mètre à plat.",
        hint_en="Below the larynx, tape level.",
        view="front",
        bilateral=False,
        order=1,
    ),
    MeasurementSite(
        code="chest",
        label_fr="Poitrine",
        label_en="Chest",
        hint_fr="Autour du thorax, au point le plus fort.",
        hint_en="Around the chest, at the strongest point.",
        view="front",
        bilateral=False,
        order=2,
    ),
    MeasurementSite(
        code="waist",
        label_fr="Taille",
        label_en="Waist",
        hint_fr="Taille naturelle, au point le plus étroit.",
        hint_en="Natural waist, at the narrowest point.",
        view="front",
        bilateral=False,
        order=3,
    ),
    MeasurementSite(
        code="biceps",
        label_fr="Biceps",
        label_en="Biceps",
        hint_fr="Bras relâché le long du corps, au point le plus fort.",
        hint_en="Arm relaxed at the side, at the strongest point.",
        view="front",
        bilateral=True,
        order=4,
    ),
    MeasurementSite(
        code="forearm",
        label_fr="Avant-bras",
        label_en="Forearm",
        hint_fr="Avant-bras, au point le plus fort.",
        hint_en="Forearm, at the strongest point.",
        view="front",
        bilateral=True,
        order=5,
    ),
    MeasurementSite(
        code="thigh",
        label_fr="Cuisse",
        label_en="Thigh",
        hint_fr="Juste sous le pli fessier, au point le plus fort.",
        hint_en="Just below the gluteal fold, at the strongest point.",
        view="front",
        bilateral=True,
        order=6,
    ),
    MeasurementSite(
        code="wrist",
        label_fr="Poignet",
        label_en="Wrist",
        hint_fr="Poignet, à l'extrémité distal (os saillant).",
        hint_en="Wrist, at the distal end (bony prominence).",
        view="front",
        bilateral=True,
        order=7,
    ),
    MeasurementSite(
        code="hip",
        label_fr="Hanches",
        label_en="Hips",
        hint_fr="Autour des fessiers, au point le plus fort.",
        hint_en="Around the buttocks, at the strongest point.",
        view="back",
        bilateral=False,
        order=8,
    ),
    MeasurementSite(
        code="calf",
        label_fr="Mollet",
        label_en="Calf",
        hint_fr="Mollet, au point le plus fort.",
        hint_en="Calf, at the strongest point.",
        view="back",
        bilateral=True,
        order=9,
    ),
)

#: Codes du catalogue, dans l'ordre d'affichage (contrat API + choices).
SITE_CODES: tuple[str, ...] = tuple(site.code for site in MEASUREMENT_SITES)

#: Index code → point (validation rapide).
SITE_BY_CODE: dict[str, MeasurementSite] = {site.code: site for site in MEASUREMENT_SITES}


def site_for(code: str) -> MeasurementSite | None:
    """Point du catalogue pour un code, sinon ``None``."""
    return SITE_BY_CODE.get(code)


def sites_for_view(view: str) -> tuple[MeasurementSite, ...]:
    """Points d'une vue (``front`` / ``back``), dans l'ordre du catalogue."""
    return tuple(site for site in MEASUREMENT_SITES if site.view == view)


def bilateral_codes() -> tuple[str, ...]:
    """Codes des points bilatéraux (ordre du catalogue) — mesure par côté."""
    return tuple(site.code for site in MEASUREMENT_SITES if site.bilateral)


def sorted_codes() -> list[str]:
    """Codes triés selon l'ordre d'affichage du catalogue."""
    return sorted(SITE_CODES, key=lambda code: SITE_BY_CODE[code].order)
