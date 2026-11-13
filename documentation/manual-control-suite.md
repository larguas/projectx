# Suite de contrôle manuelle (P13 — Robustesse)

Vérifications à réaliser **sur matériel réel** (Mac + capteur connecté), en
complément des tests automatisés (`make soak`). Chaque scénario se termine par
un export de diagnostic : `emg-agent diagnostics export`.

Critère commun de réussite : **aucune perte silencieuse** — toute perte est
comptée, journalisée et déclarée au backend ; l'outbox est vide en fin de
séance ; les statistiques serveur ne montrent ni doublon ni trou non déclaré.

## 1. Veille / réveil du Mac

**Objectif** : la reprise après veille ne corrompt pas la séance (doc P13,
chien de garde « veille/réveil »).

Procédure :
1. Lancer une séance d'enregistrement avec le capteur réel connecté.
2. Laisser le Mac entrer en veille plus de 5 min (couvercle fermé ou inactivité ;
   désactiver temporairement « Empêcher la mise en veille automatique »).
3. Réveiller le Mac et observer l'application.

Attendu :
- Alerte « reprise » affichée (écart horloge murale − monotone > 30 s détecté
  par le chien de garde).
- Reconnexion du capteur (reconnexion automatique avec backoff) et
  re-vérification réseau (boucle de probe).
- Le trou pendant la veille est **consigné** : échantillons perdus comptés
  (`samples_dropped`) et déclarés au backend (`dropped_samples`), jamais
  ignorés.

Réussi si : la séance se poursuit ou se termine proprement, le trou est déclaré
côté serveur, l'alerte est visible dans l'UI.

## 2. Changement de réseau Wi-Fi

**Objectif** : une coupure ou un changement de réseau en pleine séance ne fait
perdre aucun bloc (règle « écrire avant d'envoyer »).

Procédure :
1. Lancer une séance d'enregistrement.
2. En pleine séance, couper le Wi-Fi (ou basculer sur un autre réseau) pendant
   2 à 3 min ; tester aussi le mode avion.
3. Rétablir le réseau et laisser la séance se terminer.

Attendu :
- Les envois échouent proprement (`upload_failures` incrémenté) ; les blocs
  restent dans l'outbox, rien n'est purgé avant accusé.
- Reprise automatique de l'envoi après retour du réseau ; le dédoublonnage
  serveur (signature des blocs) évite tout doublon.
- Statut local : profondeur d'outbox remontée pendant la panne, retombée à zéro
  après.

Réussi si : outbox vide en fin de séance, aucune séquence manquante côté
serveur (ou trou déclaré), compteurs agent ↔ serveur cohérents.

## 3. Batterie faible du capteur

**Objectif** : la dégradation de la batterie est détectée et comptée, sans perte
silencieuse ni crash de l'agent.

Procédure :
1. Démarrer une séance avec le capteur à ~20 % de batterie (ou laisser la
   batterie se vider en séance).
2. Observer le comportement quand la batterie devient critique (le capteur peut
   ralentir, perdre des trames ou se déconnecter).

Attendu :
- Trames perdues du capteur comptées (`samples_dropped`) et déclarées au
  backend ; reconnexions capteur comptées (`sensor_reconnections`).
- Déconnexion complète : reconnexion automatique avec backoff ; si le capteur
  ne revient pas, alerte utilisateur (la séance peut être terminée ou forcée).
- L'agent ne crash jamais, quel que soit le comportement du capteur.

Réussi si : toutes les pertes sont comptées et déclarées, l'alerte est visible,
l'outbox est cohérente en fin de séance (vide ou perte déclarée explicite).

## Déroulé type d'une session de contrôle

1. Prérequis : version de l'agent notée (`emg-agent --version`), état de la
   batterie du capteur, réseau stable au départ.
2. Un scénario à la fois ; entre deux, `emg-agent diagnostics export`.
3. À chaque fin de séance : vérifier `/v1/status` (outbox, compteurs) et les
   statistiques d'ingestion du backend pour la séance.
4. Consigner les résultats (réussi / échec + diagnostic joint) dans le suivi de
   la feature P13.
