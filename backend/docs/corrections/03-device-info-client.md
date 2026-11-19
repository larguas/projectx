# 03 — Infos du client avant approbation du code d'activation

## Problème constaté

Avant d'approuver un flux « device code », l'utilisateur ne savait pas quelle
application demandait l'accès : `frontend/src/features/activation/ActivationPanel.tsx`
(lignes 122-124) affichait un message générique `clientUnknown`, avec le
commentaire explicite « le backend ne fournit pas le nom du client avant
approbation ». Or `frontend/docs/F06-account-settings.md` attend sur la page
`/activate` « l'affichage clair de ce que l'on autorise (nom et type du client
si fournis) ».

## Correction

Nouvel endpoint **public** de lecture seule :

- `apps/accounts/services.py` : `get_device_client_info(user_code)` — lookup pur
  (aucune mutation) par `user_code_hash` après normalisation
  (`strip().upper()`, identique à l'approbation). Renvoie l'autorisation
  uniquement si elle existe, est `pending` et non expirée ; `None` sinon.
- `apps/accounts/serializers.py` : `DeviceClientInfoSerializer` (read-only) —
  `client_name`, `client_type`, `client_version`.
- `apps/accounts/views.py` : `DeviceClientInfoView` (`AllowAny`,
  `authentication_classes = []`, scope de throttle `device_code_info`).
- `apps/accounts/urls.py` : route ajoutée **après** `device/code/`,
  `device/token/` et `device/approve/` (l'ordre est significatif : le convertisseur
  `<str:user_code>` ne doit pas masquer les chemins fixes).
- `config/settings/base.py` : nouveau taux `device_code_info` dans
  `DEFAULT_THROTTLE_RATES` (`THROTTLE_DEVICE_CODE_INFO`, défaut `20/min`).

**Politique de non-divulgation** : un code inconnu, expiré ou déjà traité
(approuvé / refusé / consommé) produit exactement la même réponse — 404 avec le
code stable `invalid_request` et un message neutre. L'existence d'un code n'est
jamais révélée ni son état distingué ; l'expiration au vol (statut → `expired`)
reste du ressort du polling et de l'approbation, pas de cette lecture.

## Contrat API

- `GET /api/v1/auth/device/<user_code>/` — public, throttlé `device_code_info`
  (20/min par défaut).
- Réponse 200 :
  ```json
  { "client_name": "EMG PC Agent", "client_type": "pc_agent", "client_version": "1.2.3" }
  ```
  (`client_type` ∈ `pc_agent` | `mobile` ; `client_name` / `client_version`
  peuvent être vides si le client ne les a pas fournis.)
- Réponses d'erreur : 404 `{code: "invalid_request"}` (générique, tous cas),
  429 `rate_limited`.

## Tests

`apps/accounts/tests/test_device_client_info.py` :

- code `pending` → 200 avec `client_name` / `client_type` / `client_version` ;
- `client_name` / `client_version` vides autorisés ;
- code inconnu → 404 `invalid_request` ;
- code expiré (`expires_at` passé) → 404 identique ;
- statuts `approved` / `denied` / `consumed` → 404 identique ;
- normalisation minuscules + espaces (même règle que l'approbation) ;
- endpoint public (aucun en-tête d'authentification requis).

## À savoir côté frontend

- Relancer `make api-client` : nouvelle opération `auth_device_client_info` et
  nouveau schéma `DeviceClientInfo`.
- Sur `/activate`, appeler cet endpoint avec le code saisi (ou pré-rempli par
  l'URL) pour remplacer le message générique `clientUnknown` par le nom et le
  type du client ; gérer le 404 comme « code inconnu ou expiré » (même message
  que l'erreur d'approbation correspondante).
