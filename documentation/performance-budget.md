# Budget de performance — module PC (P13)

Charge de référence (doc P13, spec §13.4/§14.3) : **8 canaux EMG à 1 kHz + IMU
100 Hz**, enregistrement continu, envoi au backend (JSON + gzip), outbox SQLite
locale. Cible matérielle : Mac Apple Silicon (M1 ou supérieur).

## Charge de référence — ordres de grandeur

| Flux | Taux | Blocs (200 ms) | Volume JSON/h (brut) |
|---|---|---|---|
| EMG 8 ch @ 1 kHz | 8 000 échantillons/s | 5 blocs/s (1 600 éch./bloc) | ≈ 173 Mo |
| IMU 6 ch @ 100 Hz | 600 échantillons/s | 5 blocs/s (20 éch./ch) | ≈ 13 Mo |

Sur le fil, gzip (niveau 9) compresse typiquement 3 à 5× ces volumes
(≈ 40–55 Mo/h EMG). Le coût CPU dominant est la compression gzip par bloc,
puis la sérialisation JSON ; l'écriture SQLite (WAL) et le réseau in-process
sont négligeables.

## Budgets (cibles à respecter)

| Ressource | Budget en enregistrement continu | Justification |
|---|---|---|
| CPU | ≤ 15 % d'un cœur (processeur complet, charge moyenne sur 10 min) | L'agent cohabite avec l'UI locale et le tray ; une machine M1 doit rester fluide. gzip n9 ≈ 4–8 ms/bloc × 5 blocs/s ≈ 4 % d'un cœur, le reste (numpy, JSON, SQLite, event loop) tient dans la marge. |
| Mémoire résidente | ≤ 300 Mo (pic sur 1 h) | Baseline Python + numpy + FastAPI ≈ 120–150 Mo ; buffers de signal et outbox bornés ; aucune croissance linéaire dans le temps (pas de fuite). |
| Latence d'envoi | p95 < 2 s entre bloc prêt et accusé, réseau nominal | L'outbox absorbe les à-coups ; le budget garantit que la profondeur d'outbox reste bornée en régime nominal. |

## Méthode de mesure

1. Mac Apple Silicon, agent installé (`.app` ou `emg-agent daemon`), capteur
   réel **ou** adaptateur synthétique calé sur la charge de référence
   (`realtime=True`, 8 ch EMG @ 1 kHz + IMU 6 ch @ 100 Hz).
2. Lancer une séance d'enregistrement d'au moins 30 min, backend nominal.
3. Mesurer sur les 10 dernières minutes :
   - CPU : `%CPU` du processus (Activity Monitor ou `top -pid`), moyenne et pic ;
   - Mémoire : « Memory » résidente (ou `ps -o rss= -p <pid>`), valeur finale et
     tendance (plateau attendu, pas de rampement) ;
   - Latence d'envoi : métriques agent (`status` → `metrics`, p50/p95).
4. Consigner : machine exacte (puce, RAM, macOS), version de l'agent, capteur
   réel ou synthétique, valeurs mesurées vs budgets ci-dessus.

## Mesures

### Référence Linux x86_64 (environnement de développement)

Mesure de référence uniquement (ne remplace pas la mesure cible sur Mac) :
charge de référence en mode temps réel via l'adaptateur synthétique, 90 s,
envoi vers un faux backend in-process.

| Métrique | Valeur |
|---|---|
| Machine | Intel Celeron J4125 @ 2 GHz (3 vCPU), 10 Go RAM, Linux 5.15 — poste de développement, CPU nettement plus lent qu'un M1 |
| Charge effective | 8 ch EMG @ 1 kHz + IMU 6 ch **à 1 kHz** (l'adaptateur synthétique impose un taux unique : plus lourd que la référence de 100 Hz) ; coût du générateur synthétique inclus |
| CPU moyen / pic | 49 % d'un cœur en moyenne (pic non mesuré, échantillonnage 5 s) — hors budget sur ce poste x86 faible ; à re-vérifier sur la cible M1 |
| RSS finale | 107 Mo (pic `ru_maxrss` 107,5 Mo) — dans le budget de 300 Mo, sans rampement visible |
| Latence d'envoi p50/p95 | 101 / 140 ms (backend in-process, réseau nominal simulé) — dans le budget p95 < 2 s |

Lecture : sur ce poste, le coût dominant est la compression gzip + sérialisation
JSON par bloc (≈ 30 ms de CPU/trame pour 14 voies à 1 kHz). Le budget CPU de
15 % reste à valider sur la cible M1 avec la charge exacte de référence ; c'est
un point ouvert du compte rendu P13.

### Mac Apple Silicon (cible)

À réaliser sur machine dédiée (point ouvert — voir compte rendu P13).

| Métrique | Valeur |
|---|---|
| Machine (puce, RAM, macOS) | _à compléter_ |
| CPU moyen / pic | _à compléter_ |
| RSS finale | _à compléter_ |
| Latence d'envoi p50/p95 | _à compléter_ |
