# 02 — `verification_uri` du flux « device code » pointait vers une page inexistante

## Problème constaté

Le frontend remontait (voir `frontend/docs/00-index.md`, section « Points à
vérifier côté backend », et `frontend/docs/F06-account-settings.md`) que la page
d'activation du module PC vit sur **`/activate`** avec le code en paramètre
**`code`** (`ActivationPanel.tsx` lit `searchParams.get('code')`). L'endpoint
`POST /api/v1/auth/device/code/` renvoyait en revanche :

```text
{FRONTEND_URL}/auth/device?user_code=XXXX-XXXX
```

Une page `/auth/device` n'existe pas côté frontend : le lien affiché par le
module PC était mort (le code n'était même pas pré-rempli au bon paramètre).

## Correction

`apps/accounts/views.py` (`DeviceCodeView.post`) : l'URL de vérification est
désormais construite conformément au contrat F06 :

```text
{FRONTEND_URL}/activate?code=XXXX-XXXX
```

Le sérialiseur `DeviceCodeResponseSerializer` est inchangé (le champ
`verification_uri` reste une simple chaîne) : **aucun changement de schéma**
pour cette correction.

Fichier touché : `apps/accounts/views.py` (+ test).

## Contrat API

- `POST /api/v1/auth/device/code/` (publique, throttlé `device_code`, 5/min) :
  réponse 201 inchangée en structure ; la valeur de `verification_uri` est
  `{FRONTEND_URL}/activate?code={user_code}`.
- Codes d'erreur stables inchangés (`validation_error` 400, `rate_limited` 429).

## Tests

- `test_device_flow.py::TestDeviceCodeIssuance::test_issuance_returns_codes_and_metadata`
  : assertion **exacte** sur le nouveau format
  (`verification_uri == f"{FRONTEND_URL}/activate?code={user_code}"`).

## À savoir côté frontend

- Aucun changement de schéma : pas besoin de relancer `make api-client`.
- Le lien renvoyé par le module PC pointe désormais directement vers
  `/activate?code=…`, que la page consomme déjà (pré-remplissage du champ).
