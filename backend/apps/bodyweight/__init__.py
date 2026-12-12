"""App ``bodyweight`` — feature 15 : suivi du poids de corps.

Pesées horodatées d'un sportif (``WeightEntry``), plan de suivi personnel
(``WeightPlan`` : objectif + fréquence de logging + rappels) et analyses de
progression (tendance, écart à l'objectif, état du « check-in »). Référence
produit : openGym (« Body weight, with a goal line »).

Données volontairement STRICTEMENT personnelles : réservées au propriétaire du
profil sportif (pas de scope de partage — le poids est une donnée sensible ;
un futur scope ``bodyweight:read`` permettrait l'accès coach, hors périmètre).
"""
