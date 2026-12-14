# Mobile — commandes de développement

.PHONY: install api-client api-client-check typecheck lint test check start ios android dev-client

## Installe les dépendances (npm).
install:
	npm install

## Régénère le client d'API typé depuis backend/openapi.yaml.
api-client:
	npx openapi-typescript ../backend/openapi.yaml -o src/api/schema.d.ts

## Vérifie que le client généré est à jour par rapport au schéma (CI).
api-client-check:
	cp src/api/schema.d.ts /tmp/schema.d.ts.bak
	$(MAKE) api-client
	@if ! diff -q src/api/schema.d.ts /tmp/schema.d.ts.bak > /dev/null; then \
		echo "ERREUR : src/api/schema.d.ts est en retard sur backend/openapi.yaml — relancez 'make api-client' et commitez."; \
		exit 1; \
	fi

## TypeScript (strict, sans emit).
typecheck:
	npx tsc --noEmit

## ESLint.
lint:
	npx expo lint

## Tests Jest (logique pure : parseur BLE, blocs, séquences, auth).
test:
	npx jest

## Portail unique : typecheck + lint + test.
check: typecheck lint test

## Démarre le serveur Expo (dev client requis pour le Bluetooth).
start:
	npx expo start --dev-client

## Build et lance sur simulateur iOS (priorité iOS).
ios:
	npx expo run:ios

## Build et lance sur émulateur/appareil Android.
android:
	npx expo run:android

## Compile un bundle de développement local (dev client).
dev-client:
	npx expo start --dev-client