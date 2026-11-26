"""App ``subscriptions`` — feature 13 : abonnements et droits.

Les plans sont des offres tarifaires de la plateforme, seedées par la
migration ``0002_seed_plans`` (idempotente). Les abonnements portent la
relation entre un utilisateur et son offre. Les droits exposés à l'API
(entitlements, quotas « athlètes », « séances du mois », « stockage ») sont
totaux des entitlements du plan EFFECTIF — jamais d'accès par liste de
valeurs brutes dispersées.
"""
