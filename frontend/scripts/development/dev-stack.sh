#!/usr/bin/env bash
# Pile de développement F02 : orchestre Postgres/Redis (compose), l'API Django,
# le worker Celery, celery-beat et Vite — en arrière-plan, avec PID et logs
# dans `.dev/`.
#
# Usage (via la Makefile du frontend) :
#   make dev-bg      -> dev-stack.sh start
#   make dev-stop    -> dev-stack.sh stop          (processus uniquement)
#   make dev-stop ALL=1  -> dev-stack.sh stop all  (+ conteneurs compose)
#   make dev-logs    -> dev-stack.sh logs
#   make dev-status  -> dev-stack.sh status
set -euo pipefail

FRONTEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKEND_DIR="$FRONTEND_DIR/../backend"
DEV_DIR="$FRONTEND_DIR/.dev"
LOG_DIR="$DEV_DIR/logs"
PID_DIR="$DEV_DIR/pids"

# API_HOST surchargeable via l'environnement : `API_HOST=0.0.0.0` expose l'API
# sur le réseau (même approche que VITE_DEV_HOST, voir docs/DEV.md). Loopback
# par défaut — l'exposition reste une option explicite.
API_HOST="${API_HOST:-127.0.0.1}"
API_PORT=8000
VITE_HOST=127.0.0.1
VITE_PORT=5173
HEALTH_URL="http://$VITE_HOST:$VITE_PORT/api/v1/health/"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-90}"

# Identifiants de démonstration (définis dans seed_demo.py) — affichés à la fin
# du démarrage pour le confort ; jamais utilisés ici.
DEMO_ATHLETE_EMAIL="athlete@demo.local"
DEMO_ATHLETE_PASSWORD="Demo-Sportif-2026"
DEMO_COACH_EMAIL="coach@demo.local"
DEMO_COACH_PASSWORD="Demo-Coach-2026"

log() { printf '\033[36m[dev]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[dev] ATTENTION :\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[31m[dev] ERREUR :\033[0m %s\n' "$*" >&2
  exit 1
}

# --- Détection de docker (sudo si l'utilisateur n'est pas dans le groupe) ----
DOCKER_CMD=""
pick_docker() {
  command -v docker >/dev/null 2>&1 || die "docker n'est pas installé."
  if docker info >/dev/null 2>&1; then
    DOCKER_CMD="docker"
  elif command -v sudo >/dev/null 2>&1 && sudo -n docker info >/dev/null 2>&1; then
    DOCKER_CMD="sudo docker"
    log "docker accessible via sudo (utilisateur hors groupe docker)."
  else
    die "docker n'est pas accessible (et sudo non interactif refusé). Démarrez Postgres/Redis manuellement puis relancez."
  fi
}

# --- État des services ---------------------------------------------------------
is_running() { # <nom> -> 0 si le PID du fichier existe et est vivant
  local pidfile="$PID_DIR/$1.pid"
  [[ -f "$pidfile" ]] || return 1
  local pid
  pid="$(cat "$pidfile")"
  kill -0 "$pid" 2>/dev/null
}

port_in_use() { # <port> -> 0 si quelque chose écoute sur 127.0.0.1:<port>
  (exec 3<>"/dev/tcp/$VITE_HOST/$1") 2>/dev/null && { exec 3>&- 3<&-; return 0; } || return 1
}

require_dirs() {
  mkdir -p "$LOG_DIR" "$PID_DIR"
}

start_service() { # <nom> <port_attendu|0> <fonction_cmd>
  local name="$1" port="$2" fn="$3"
  if is_running "$name"; then
    log "$name : déjà démarré (PID $(cat "$PID_DIR/$name.pid")) — rien à faire."
    return 0
  fi
  rm -f "$PID_DIR/$name.pid"
  if [[ "$port" != "0" ]] && port_in_use "$port"; then
    die "le port $port est déjà occupé mais aucun PID connu : libérez-le (ou 'make dev-stop') avant de relancer '$name'."
  fi
  log "$name : démarrage."
  # La fonction se termine par `exec` : le sous-shell en arrière-plan est
  # remplacé par le processus final, donc le PID enregistré est exact.
  ( "$fn" ) >"$LOG_DIR/$name.log" 2>&1 &
  local pid=$!
  echo "$pid" >"$PID_DIR/$name.pid"
  # Vérification de survie courte : un échec immédiat (port, import…) est
  # signalé tout de suite avec la fin du log.
  sleep 2
  if ! kill -0 "$pid" 2>/dev/null; then
    warn "$name : le processus est mort au démarrage. Fin du log :"
    tail -n 15 "$LOG_DIR/$name.log" >&2 || true
    die "démarrage de $name en échec — voir $LOG_DIR/$name.log (make dev-logs)."
  fi
}

# Commandes des services : `exec` remplace le sous-shell par le processus final.
run_api() {
  # ASGI via daphne (feature 10) : `runserver` ne sert qu'un applicatif WSGI —
  # il faut daphne pour le protocole websocket. Loopback uniquement (cohérent
  # avec les bindings compose) : le navigateur ne parle qu'à Vite, jamais
  # directement au port 8000.
  cd "$BACKEND_DIR" && exec uv run daphne -b "$API_HOST" -p "$API_PORT" config.asgi:application
}

run_worker() {
  cd "$BACKEND_DIR" && exec uv run celery -A config worker --loglevel=info
}

run_beat() {
  # Feature 15 : celery-beat (rappels de pesée périodiques). Un seul beat ne
  # doit jamais tourner à la fois (doublons d'ordonnancement) — la pile de dev
  # en tient exactement un.
  cd "$BACKEND_DIR" && exec uv run celery -A config beat --loglevel=info
}

run_vite() {
  cd "$FRONTEND_DIR" && exec pnpm dev
}

# Descendants complets d'un PID, parents avant enfants. La collecte doit
# précéder tout signal : un enfant tué serait ré-attribué à init et échapperait
# à la recherche par --ppid.
descendants_of() { # <pid>
  local pid="$1" child
  for child in $(ps -o pid= --ppid "$pid" 2>/dev/null); do
    printf '%s\n' "$child"
    descendants_of "$child"
  done
}

kill_tree() { # <pid> : SIGTERM à tout l'arbre, puis SIGKILL des survivants.
  local pid="$1"
  local -a tree=()
  local d p i alive
  while IFS= read -r d; do
    [[ -n "$d" ]] && tree+=("$d")
  done < <(descendants_of "$pid")
  for p in "${tree[@]}" "$pid"; do
    kill -TERM "$p" 2>/dev/null || true
  done
  alive=1
  for i in $(seq 1 20); do
    alive=0
    for p in "${tree[@]}" "$pid"; do
      if kill -0 "$p" 2>/dev/null; then
        alive=1
        break
      fi
    done
    ((alive)) || break
    sleep 0.25
  done
  if ((alive)); then
    warn "arrêt forcé (SIGKILL) de l'arbre PID $pid."
    for p in "${tree[@]}" "$pid"; do
      kill -KILL "$p" 2>/dev/null || true
    done
  fi
}

stop_service() { # <nom>
  local name="$1"
  local pidfile="$PID_DIR/$name.pid"
  if [[ ! -f "$pidfile" ]]; then
    log "$name : pas de PID connu — rien à arrêter."
    return 0
  fi
  local pid
  pid="$(cat "$pidfile")"
  if kill -0 "$pid" 2>/dev/null; then
    # L'arbre complet (pnpm -> sh -> node, uv run -> python) : un pkill des
    # seuls enfants directs laissait survivre les petits-enfants orphelins,
    # qui gardaient le port occupé et bloquaient le redémarrage.
    kill_tree "$pid"
    log "$name : arrêté (PID $pid)."
  else
    log "$name : processus déjà mort — fichier PID obsolète supprimé."
  fi
  rm -f "$pidfile"
}

# --- Étapes du démarrage --------------------------------------------------------
ensure_backend_env() {
  if [[ ! -f "$BACKEND_DIR/.env" ]]; then
    cp "$BACKEND_DIR/.env.example" "$BACKEND_DIR/.env"
    log "backend/.env créé depuis .env.example (valeurs de développement)."
  fi
}

start_containers() {
  pick_docker
  log "Postgres + Redis : $DOCKER_CMD compose up -d --wait."
  make -C "$BACKEND_DIR" up DOCKER="$DOCKER_CMD"
}

start_api() {
  start_service api "$API_PORT" run_api
}

start_worker() {
  start_service worker 0 run_worker
}

start_beat() {
  start_service beat 0 run_beat
}

start_vite() {
  start_service vite "$VITE_PORT" run_vite
}

wait_for_health() {
  log "Attente active de $HEALTH_URL (timeout ${HEALTH_TIMEOUT}s)…"
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  while ((SECONDS < deadline)); do
    if curl -fsS -o /dev/null "$HEALTH_URL"; then
      log "API répond 200 via le proxy Vite."
      return 0
    fi
    sleep 1
  done
  warn "L'API ne répond pas via le proxy. Fins des logs :"
  for f in api vite; do
    if [[ -f "$LOG_DIR/$f.log" ]]; then
      printf -- '--- %s.log ---\n' "$f" >&2
      tail -n 15 "$LOG_DIR/$f.log" >&2 || true
    fi
  done
  die "délai dépassé (${HEALTH_TIMEOUT}s) — voir make dev-logs."
}

print_summary() {
  cat <<EOF

La pile de développement est prête.

  Application     : http://$VITE_HOST:$VITE_PORT
  État de dev     : http://$VITE_HOST:$VITE_PORT/_dev/status
  API (via proxy) : http://$VITE_HOST:$VITE_PORT/api/v1/health/
  OpenAPI         : http://$VITE_HOST:$VITE_PORT/api/docs/

Comptes de démonstration (après 'make demo-data') :
  Sportif : $DEMO_ATHLETE_EMAIL / $DEMO_ATHLETE_PASSWORD
  Coach   : $DEMO_COACH_EMAIL / $DEMO_COACH_PASSWORD

Logs    : make dev-logs   ($LOG_DIR)
Arrêter : make dev-stop   (conteneurs : make dev-stop ALL=1)
EOF
}

cmd_start() {
  require_dirs
  ensure_backend_env
  start_containers
  log "Migrations."
  make -C "$BACKEND_DIR" migrate
  start_api
  start_worker
  start_beat
  start_vite
  wait_for_health
  print_summary
}

cmd_stop() {
  local with_containers="${1:-}"
  stop_service api
  stop_service worker
  stop_service beat
  stop_service vite
  if [[ "$with_containers" == "all" ]]; then
    pick_docker
    log "Conteneurs : $DOCKER_CMD compose down."
    make -C "$BACKEND_DIR" down DOCKER="$DOCKER_CMD"
  else
    log "Conteneurs Postgres/Redis laissés en place (make dev-stop ALL=1 pour les arrêter)."
  fi
}

cmd_status() {
  pick_docker
  local containers
  containers="$($DOCKER_CMD ps --format '{{.Names}}' | grep -c '^emg-' || true)"
  if [[ "$containers" -gt 0 ]]; then
    log "Conteneurs : $containers service(s) emg-* en cours (docker ps)."
  else
    log "Conteneurs : aucun service emg-* démarré."
  fi
  local name
  for name in api worker beat vite; do
    if is_running "$name"; then
      log "$name : démarré (PID $(cat "$PID_DIR/$name.pid"))."
    else
      log "$name : arrêté."
    fi
  done
  if curl -fsS -o /dev/null "$HEALTH_URL" 2>/dev/null; then
    log "Santé via le proxy Vite : OK (HTTP 200)."
  elif port_in_use "$VITE_PORT"; then
    warn "Santé via le proxy Vite : Vite répond mais l'API ne passe pas (make dev-logs)."
  else
    log "Santé via le proxy Vite : inaccessible (Vite arrêté ?)."
  fi
}

cmd_logs() {
  require_dirs
  local logs=()
  local f
  for f in api worker beat vite; do
    [[ -f "$LOG_DIR/$f.log" ]] && logs+=("$LOG_DIR/$f.log")
  done
  if [[ ${#logs[@]} -eq 0 ]]; then
    die "aucun log pour l'instant — lancez d'abord 'make dev-bg'."
  fi
  exec tail -n 50 -F "${logs[@]}"
}

usage() {
  cat <<EOF
Usage : dev-stack.sh <start|stop [all]|status|logs>
  start       démarre la pile (idempotent) et attend la santé de l'API
  stop        arrête API, worker, beat et Vite (les conteneurs restent)
  stop all    idem + conteneurs compose
  status      état des services
  logs        suivi des logs (Ctrl-C pour quitter)
EOF
}

main() {
  local cmd="${1:-}"
  case "$cmd" in
    start) cmd_start ;;
    stop) cmd_stop "${2:-}" ;;
    status) cmd_status ;;
    logs) cmd_logs ;;
    *) usage; exit 1 ;;
  esac
}

main "$@"
