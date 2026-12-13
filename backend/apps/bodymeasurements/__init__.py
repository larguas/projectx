"""App ``bodymeasurements`` — feature 17 : mensurations corporelles.

Séances de mensurations horodatées d'un sportif (``MeasurementEntry``) avec
leurs valeurs par point du catalogue (``MeasurementValue`` × ``sites.py`` :
cou, poitrine, taille, biceps, avant-bras, cuisse, poignet, hanches, mollet)
et suivi par point (``progress_summary`` : séries, dernière valeur, écart).

Complète le suivi du poids (``apps.bodyweight``, feature 15) : même écran
frontend (« Poids & mensurations »), même règles d'accès.

Données volontairement STRICTEMENT personnelles : réservées au propriétaire du
profil sportif (pas de scope de partage — donnée sensible, même règle que le
poids) ; transmises au Coach IA uniquement avec le consentement élargi
(divulgation v2 — feature 16).
"""
