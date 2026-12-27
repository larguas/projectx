"""Couche de services de la feature 06 (app ``sessions``).

Règles :
- le statut suit UNIQUEMENT la machine à états du modèle (``created →
  recording → completed | cancelled | failed``) ; chaque transition passe par
  un service dédié avec verrouillage ``select_for_update``, jamais par un
  serializer — toute autre transition est refusée (``invalid_transition``,
  409) ;
- la création vérifie le droit d'écriture du créateur sur le sportif
  (``core.access``, scope ``sessions:write``), l'accessibilité de chaque
  appareil utilisé et la compatibilité des canaux avec les capacités du modèle
  d'appareil (``DeviceModel.capabilities``) ;
- si un ``setup`` est fourni, ses ``SetupChannel`` sont copiés en
  ``SessionChannel`` (muscle/côté figés) et le setup devient immuable : le
  marqueur ``used_at`` est posé par une mise à jour EN BASE ciblée (jamais de
  ``save()`` — point d'extension du doc 05b, fermé ici) ; sans setup, la
  séance est acceptée avec ``setup_declared = False`` et un avertissement
  ``setup_not_declared`` (renvoyé par la vue dans la réponse ET le détail) ;
- une séance ``calibration`` exige un ``setup`` ET un ``calibration_type``
  (validation croisée du sérialiseur de création — erreur de forme, 400) ;
- les annotations sont autorisées pendant ``recording`` et après ``completed``,
  jamais sur ``created`` / ``cancelled`` / ``failed`` (``annotation_blocked``,
  409) ;
- canaux et appareils d'une séance ne sont modifiables QUE pendant ``created``
  (``locked``, 409) : une fois l'enregistrement démarré, le jeu de canaux est
  figé car les données ingérées (feature 07) s'y rattachent ;
- la suppression (``delete_session``) refuse une séance portant au moins un
  run d'analyse (``has_analysis_runs``, 409 — ``AnalysisRun.session`` est en
  PROTECT), nettoie les signaux bruts via ``RawStore``, supprime la séance
  (CASCADE sur canaux / appareils / annotations / blocs) et DÉFIGE le setup
  rattaché si plus aucune autre séance ne le référence (mise à jour en base
  ciblée — jamais de ``save()``).

Les erreurs lèvent ``SessionsServiceError`` avec un code stable mappé en HTTP
par les vues (``forbidden`` -> 403 ; ``not_found`` -> 404 ;
``invalid_transition`` / ``capability_exceeded`` / ``annotation_blocked`` /
``setup_incomplete`` / ``locked`` / ``device_not_in_session`` /
``channels_reference_device`` / ``has_analysis_runs`` / ``setlog_blocked`` /
``plan_required`` / ``set_index_invalid`` / ``duplicate_set_log`` -> 409).

Hook : ``on_session_completed(session)`` est appelé APRÈS le commit de la
transition vers ``completed`` — vide en feature 06, branché en features 07 et
09 (il reçoit la séance dont le champ ``session_type`` permet à la feature 09
de créer la calibration correspondante via ``Calibration.source_session``).
Un échec du hook ne doit pas casser l'état de la séance.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

import structlog
from django.db import transaction
from django.utils import timezone

from apps.agent import services as agent_services

if TYPE_CHECKING:  # pragma: no cover — annotations uniquement (imports locaux au runtime)
    from apps.sessions.models import Session, SessionAnnotation, SessionSetLog

logger = structlog.get_logger(__name__)

# --- Commandes WebSocket du relay (P19) -----------------------------------
# Les commandes de cycle d'acquisition passent par /ws/agent/ : le backend
# valide (machine à états + capteur en ligne) puis attend l'accusé du relay
# avant de valider la transition. Toute commande non acquittée est refusée.
# (import `agent_services` en tête de fichier — pas de cycle : `apps.agent`
# n'importe pas `apps.sessions` au niveau module.)


def _agent_device_id(session):
    from apps.agent.registry import get_registry

    return get_registry().device_for_session(session)


def _agent_command(session, event_type: str, timeout: float, extra: dict | None = None):
    """Envoie une commande au relay et attend l'accusé ; lève sinon.

    Aucun changement de statut ici — c'est l'appelant qui valide la transition
    après le succès (idempotent sur le relay).

    Séance SANS capteur (séance guidée sans acquisition) : la commande est
    IGNORÉE (retour ``None``) — la transition passe sans relay. Une séance qui
    PORTE un capteur exige toujours le relay en ligne (``sensor_offline``,
    409) : jamais de commande silencieusement perdue pour un capteur réel.
    """
    device_id = _agent_device_id(session)
    if not device_id:
        logger.info(
            "session.agent_command_skipped_no_device",
            command=event_type,
            session_id=str(session.pk),
        )
        return None
    relay_id = agent_services.device_relay_id(device_id)
    if not relay_id:
        raise SessionsServiceError(
            "sensor_offline",
            "Le capteur de cette séance n'est pas en ligne — démarrez d'abord le relay "
            "et connectez le capteur.",
        )
    result = agent_services.send_session_command(
        device_id, event_type, str(session.pk), relay_id, timeout, extra
    )
    if not result.ok:
        raise SessionsServiceError(
            "sensor_offline",
            "Le relay n'a pas répondu. Vérifiez la connexion du relay et réessayez.",
        )
    return result


class SessionsServiceError(Exception):
    """Erreur métier des services sessions ; ``code`` est le code stable de l'API."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _assert_write_access(user, athlete) -> None:
    """Écriture sur les données d'un sportif : scope ``sessions:write`` requis.

    Le propriétaire du profil et un superutilisateur passent toujours ; un
    coach / membre d'équipe exige un grant actif portant le scope (vérifié par
    ``core.access.can_access_athlete`` — point de contrôle unique).
    """
    from core import access, scopes

    if not access.can_access_athlete(user, athlete, scopes.SESSIONS_WRITE.name):
        raise SessionsServiceError(
            "forbidden",
            "Vous n'avez pas le droit de modifier les séances de ce sportif.",
        )


def _assert_annotation_allowed(session) -> None:
    """Annotations autorisées pendant ``recording`` et après ``completed``.

    Jamais sur une séance ``created`` (pas encore d'acquisition, donc pas
    d'horloge de référence pour ``offset_ms``), ``cancelled`` ni ``failed``
    (données non exploitables) — cf. doc 06 « Règles métier ».
    """
    from apps.sessions.models import Session

    if session.status not in (Session.Status.RECORDING, Session.Status.COMPLETED):
        raise SessionsServiceError(
            "annotation_blocked",
            "Les annotations ne sont autorisées que pendant l'enregistrement "
            "ou après la fin de la séance.",
        )


def _check_device_capabilities(device, channel_entries: list[dict]) -> None:
    """Les canaux déclarés pour ``device`` respectent-ils les capacités du modèle ?

    Deux règles issues de ``DeviceModel.capabilities`` (JSON) :

    - ``emg_channels_max`` : nombre maximal de canaux EMG par appareil
      (types ``emg_raw`` / ``emg_envelope``) ;
    - ``imu`` : si ``False``, aucun canal IMU (``imu_*``) n'est autorisé.

    Une capacité absente du JSON n'est pas contrôlée (modèle non documenté —
    on ne bloque jamais l'acquisition sur une donnée manquante).
    """
    from apps.sessions.models import SessionChannel

    capabilities = device.device_model.capabilities or {}
    emg_types = (
        SessionChannel.DataType.EMG_RAW,
        SessionChannel.DataType.EMG_RECTIFIED,
        SessionChannel.DataType.EMG_ENVELOPE,
    )
    emg_count = sum(1 for entry in channel_entries if entry["data_type"] in emg_types)
    max_emg = capabilities.get("emg_channels_max")
    if max_emg is not None and emg_count > int(max_emg):
        raise SessionsServiceError(
            "capability_exceeded",
            f"Le capteur {device.id} ne supporte que {max_emg} canaux EMG ; "
            f"{emg_count} sont déclarés pour cette séance.",
        )
    if capabilities.get("imu") is False and any(
        str(entry["data_type"]).startswith("imu_") for entry in channel_entries
    ):
        raise SessionsServiceError(
            "capability_exceeded",
            f"Le capteur {device.id} ne dispose pas de capteurs IMU ; des canaux "
            "IMU sont déclarés pour cette séance.",
        )


def _assert_device_accessible(user, device) -> None:
    """L'appareil doit être ACCESSIBLE au demandeur (propriétaire ou grant).

    « Accessible » = même règle que la lecture d'un capteur en feature 04
    (``apps.devices.selectors.can_read_device``) : un coach qui crée une séance
    pour son sportif doit pouvoir lire les capteurs de ce sportif.
    """
    from apps.devices.selectors import can_read_device

    if not can_read_device(user, device):
        raise SessionsServiceError(
            "forbidden",
            f"Le capteur {device.id} n'est pas accessible pour cette séance.",
        )


def _group_by_device(channel_entries: list[dict]) -> dict:
    """Regroupe des entrées de canaux par appareil (ordre d'apparition conservé)."""
    grouped: dict = {}
    for entry in channel_entries:
        grouped.setdefault(entry["device"].pk, []).append(entry)
    return grouped


def _frozen_calibrations_by_channel(setup) -> dict:
    """Copies FIGÉES des calibrations applicables du setup, par canal de setup.

    Utilise ``applicable_calibrations`` (feature 05b) : non invalidées, non
    expirées ET rattachées à cette version précise du setup. La copie gelée ne
    porte que les informations utiles au traitement des signaux (type, valeurs,
    version d'algorithme) — jamais l'identifiant de la calibration, qui reste
    une entité vivante gérée par la feature 05b/09.
    """
    from apps.setups.services import applicable_calibrations

    frozen: dict = {}
    for calibration in applicable_calibrations(setup):
        frozen.setdefault(calibration.setup_channel_id, []).append(
            {
                "type": calibration.type,
                "values": calibration.values,
                "algorithm_version": calibration.algorithm_version,
            }
        )
    return frozen


def create_session(user, data: dict) -> tuple[Session, list[str]]:
    """Crée une séance au statut ``created`` ; retourne ``(session, warnings)``.

    ``data`` contient les champs validés par ``SessionCreateSerializer`` :
    ``athlete``, ``session_type``, ``setup`` (nullable), ``calibration_type``
    (nullable), ``exercise`` / ``workout`` (nullable), ``source``,
    ``protocol_version``, ``notes``, ``acquisition_config`` et ``channels``
    (déclaration manuelle — acceptée avec un setup : chaque canal explicite
    remplace le capteur du placement ; le setup reste la référence de placement).

    Avec un setup : les ``SetupChannel`` sont copiés en ``SessionChannel``
    (muscle/côté figés, ``setup_channel`` garde la référence d'origine) et les
    calibrations applicables du setup sont gelées dans le champ ``calibration``
    de chaque canal. Le setup devient IMMUEABLE : le marqueur ``used_at`` est
    posé par une mise à jour en base ciblée (jamais de ``save()`` — un setup
    figé refuse d'être sauvegardé au niveau modèle, cf. doc 05b).

    Sans setup : ``setup_declared = False`` et l'avertissement
    ``setup_not_declared`` est retourné à la vue (réponse ET détail de la
    séance). Les appareils des canaux deviennent des ``SessionDevice`` : le
    premier appareil distinct (ordre de déclaration) prend le rôle ``primary``,
    les autres ``secondary``.
    """
    from apps.sessions.models import Session, SessionChannel, SessionDevice
    from apps.setups.models import SensorSetup

    athlete = data["athlete"]
    _assert_write_access(user, athlete)

    setup: SensorSetup | None = data.get("setup")
    warnings: list[str] = [] if setup is not None else ["setup_not_declared"]

    # --- Canaux : copiés depuis le setup, ou déclarés à la main (sans setup).
    if setup is not None:
        frozen_by_channel = _frozen_calibrations_by_channel(setup)
        setup_channels = list(setup.channels.all())
        explicit = data.get("channels") or []
        if explicit:
            # Setup = placement (muscle/side/channel_id/calibrations figées) ;
            # canaux explicites = le matériel (``device``). Le setup est la
            # référence de placement, les canaux sont la référence de capteur.
            explicit_by_id = {ch["channel_id"]: ch for ch in explicit}
            channel_entries = []
            for sc in setup_channels:
                exp = explicit_by_id.get(sc.channel_id)
                if exp is None:
                    continue  # le client a choisi une sous-liste de canaux
                channel_entries.append(
                    {
                        "device": exp["device"],
                        "channel_id": sc.channel_id,
                        "muscle": sc.muscle,
                        "side": sc.side,
                        "data_type": SessionChannel.DataType.EMG_RAW,
                        "units": "",
                        "setup_channel": sc,
                        "calibration": frozen_by_channel.get(sc.pk),
                    }
                )
        else:
            channel_entries = []
            for setup_channel in setup_channels:
                if setup_channel.device_id is None:
                    raise SessionsServiceError(
                        "setup_incomplete",
                        "Ce setup contient des canaux sans capteur ; fournissez un "
                        "capteur explicite pour créer la séance, ou complétez le "
                        "placement (nouvelle version du setup) avant de créer la séance.",
                    )
                channel_entries.append(
                    {
                        "device": setup_channel.device,
                        "channel_id": setup_channel.channel_id,
                        "muscle": setup_channel.muscle,
                        "side": setup_channel.side,
                        "data_type": SessionChannel.DataType.EMG_RAW,
                        "units": "",
                        "setup_channel": setup_channel,
                        "calibration": frozen_by_channel.get(setup_channel.pk),
                    }
                )
    else:
        channel_entries = [
            {**entry, "setup_channel": None, "calibration": None}
            for entry in data.get("channels", [])
        ]

    # --- Appareils : accessibilité du demandeur + capacités du modèle.
    # (les clés du dictionnaire sont des pks — l'appareil est repris de la
    # première entrée du groupe).
    devices_grouped = _group_by_device(channel_entries)
    for entries in devices_grouped.values():
        device = entries[0]["device"]
        _assert_device_accessible(user, device)
        _check_device_capabilities(device, entries)

    with transaction.atomic():
        session = Session.objects.create(
            athlete=athlete,
            created_by=user,
            session_type=data["session_type"],
            setup=setup,
            setup_declared=setup is not None,
            exercise=data.get("exercise"),
            workout=data.get("workout"),
            source=data.get("source", Session.Source.PC),
            protocol_version=data.get("protocol_version", 1),
            notes=data.get("notes", ""),
            acquisition_config=data.get("acquisition_config") or {},
            calibration_type=data.get("calibration_type"),
        )
        if channel_entries:
            SessionChannel.objects.bulk_create(
                SessionChannel(session=session, **entry) for entry in channel_entries
            )
            # Premier appareil distinct (ordre de déclaration) = primaire :
            # son horloge fait référence pour les ``offset_ms`` des annotations.
            session_devices = [entries[0]["device"] for entries in devices_grouped.values()]
            roles = iter(
                [SessionDevice.Role.PRIMARY]
                + [SessionDevice.Role.SECONDARY] * (len(session_devices) - 1)
            )
            SessionDevice.objects.bulk_create(
                SessionDevice(session=session, device=device, role=next(roles))
                for device in session_devices
            )
        if setup is not None:
            # Point d'extension du doc 05b, fermé ici : mise à jour EN BASE
            # ciblée (jamais de ``save()`` — qui déclencherait
            # ``assert_editable`` sur un setup déjà figé). Ne pose le marqueur
            # qu'à la PREMIÈRE utilisation ; une séance peut réutiliser un
            # setup déjà utilisé.
            SensorSetup.objects.filter(pk=setup.pk, used_at__isnull=True).update(
                used_at=timezone.now()
            )

    return session, warnings


def _assert_editable_session(locked) -> None:
    """Canaux et appareils ne sont modifiables QUE pendant ``created``.

    Une fois l'enregistrement démarré, le jeu de canaux est figé : les données
    ingérées (feature 07) s'y rattachent par ``(session, device, channel_id)``.
    """
    from apps.sessions.models import Session

    if locked.status != Session.Status.CREATED:
        raise SessionsServiceError(
            "locked",
            "Canaux et appareils ne sont modifiables que tant que la séance est "
            "au statut « créée ».",
        )


def replace_channels(user, session_pk: str, channel_entries: list[dict]) -> Session:
    """Remplacement INTÉGRAL des canaux (``PUT /sessions/{id}/channels/``).

    Uniquement pendant ``created`` (``locked``, 409). Les mêmes contrôles que
    la création s'appliquent : accessibilité de chaque appareil au demandeur,
    compatibilité avec les capacités du modèle d'appareil. Les lignes
    ``SessionDevice`` sont re-dérivées des nouveaux canaux (premier appareil
    distinct en ordre de déclaration = primaire) — l'invariant « ensemble des
    appareils == ensemble des appareils référencés par les canaux » est ainsi
    conservé par construction.

    ``channel_entries`` : entrées validées par ``SessionChannelInputSerializer``
    (``device``, ``channel_id``, ``muscle``, ``side``, ``data_type``, ``units``).
    """
    from apps.sessions.models import Session, SessionChannel, SessionDevice

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        _assert_editable_session(locked)

        for entry in channel_entries:
            _assert_device_accessible(user, entry["device"])
        devices_grouped = _group_by_device(channel_entries)
        for entries in devices_grouped.values():
            _check_device_capabilities(entries[0]["device"], entries)

        SessionChannel.objects.filter(session=locked).delete()
        if channel_entries:
            SessionChannel.objects.bulk_create(
                SessionChannel(session=locked, setup_channel=None, calibration=None, **entry)
                for entry in channel_entries
            )
        SessionDevice.objects.filter(session=locked).delete()
        if devices_grouped:
            roles = iter(
                [SessionDevice.Role.PRIMARY]
                + [SessionDevice.Role.SECONDARY] * (len(devices_grouped) - 1)
            )
            SessionDevice.objects.bulk_create(
                SessionDevice(session=locked, device=entries[0]["device"], role=next(roles))
                for entries in devices_grouped.values()
            )
    return locked


def replace_devices(user, session_pk: str, device_entries: list[dict]) -> Session:
    """Remplacement INTÉGRAL des rôles d'appareils (``PUT /sessions/{id}/devices/``).

    Uniquement pendant ``created`` (``locked``, 409). L'ensemble des appareils
    fournis doit être EXACTEMENT celui référencé par les canaux de la séance —
    on ne gère ici que les RÔLES (primaire / secondaires), jamais l'ajout ou le
    retrait d'un appareil, qui passe par ``replace_channels``. Au plus un
    appareil primaire (son horloge fait référence pour les ``offset_ms``).

    ``device_entries`` : ``{"device": Device, "role": "primary"|"secondary"}``.
    """
    from apps.sessions.models import Session, SessionDevice

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        _assert_editable_session(locked)

        provided = {entry["device"].pk: entry["role"] for entry in device_entries}
        referenced = set(locked.channels.values_list("device_id", flat=True))
        missing = referenced - provided.keys()
        if missing:
            raise SessionsServiceError(
                "channels_reference_device",
                "Des canaux de la séance référencent des appareils absents de la liste fournie.",
            )
        extra = provided.keys() - referenced
        if extra:
            raise SessionsServiceError(
                "device_not_in_session",
                "La liste fournie contient des appareils qui ne sont pas utilisés "
                "par les canaux de la séance.",
            )
        primaries = [pk for pk, role in provided.items() if role == SessionDevice.Role.PRIMARY]
        if len(primaries) > 1:
            raise SessionsServiceError(
                "device_not_in_session",
                "Au plus un appareil primaire par séance.",
            )
        for entry in device_entries:
            _assert_device_accessible(user, entry["device"])

        SessionDevice.objects.filter(session=locked).delete()
        if device_entries:
            SessionDevice.objects.bulk_create(
                SessionDevice(session=locked, **entry) for entry in device_entries
            )
    return locked


def update_session(user, session_pk: str, data: dict) -> Session:
    """Met à jour ``notes`` / ``acquisition_config`` d'une séance.

    Uniquement pendant ``created`` (``locked``, 409) : une fois l'enregistrement
    démarré, la configuration d'acquisition est figée car les données ingérées
    (feature 07) s'y rattachent. Le statut ne passe JAMAIS par ici — voir les
    transitions dédiées (``start_session`` / ``complete_session`` /
    ``cancel_session``).
    """
    from apps.sessions.models import Session

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        _assert_editable_session(locked)
        for field, value in data.items():
            setattr(locked, field, value)
        locked.save()
    return locked


def _transition(user, session_pk: str, target_status: str, **extra_fields) -> Session:
    """Transition verrouillée de la machine à états vers ``target_status``.

    La ligne est relue sous ``select_for_update`` : deux transitions
    concurrentes (ex. ``complete`` et ``cancel`` simultanés) sont sérialisées —
    seule la première passe, la seconde voit l'état déjà changé et reçoit
    ``invalid_transition`` (409). Le contrôle d'accès en écriture est refait ICI
    (après le verrou) : c'est le filet de sécurité ; la vue a déjà filtré la
    lecture (404 si la séance n'est pas visible par l'utilisateur).
    """
    from apps.sessions.models import Session

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        if not locked.can_transition_to(target_status):
            raise SessionsServiceError(
                "invalid_transition",
                f"Transition refusée : « {locked.status} » → « {target_status} » "
                "n'est pas autorisée par la machine à états.",
            )
        previous_status = locked.status
        locked.status = target_status
        for field, value in extra_fields.items():
            setattr(locked, field, value)
        locked.save()
        _request_transition_events(locked, previous_status)
    return locked


def _request_transition_events(session, previous_status: str) -> None:
    """Diffuse ``session.status_changed`` après commit (best-effort)."""
    from django.db import transaction

    from apps.notifications.services import emit_session_event

    session_id = str(session.pk)

    def _emit():
        emit_session_event(
            session_id,
            "session.status_changed",
            {"previous_status": previous_status, "status": session.status},
        )

    transaction.on_commit(_emit)


def start_session(user, session_pk: str, *, relay_required: bool = True) -> Session:
    """``created → recording`` ; pose ``started_at``.

    Commande WebSocket ``session.start`` envoyée au relay (P19) AVANT la
    transition : le capteur doit être en ligne et acquiescer sinon l'opération
    est refusée (``sensor_offline``, 409) — jamais de transition silencieusement
    fausse. Une séance SANS capteur (séance guidée sans acquisition) démarre
    sans commande relay : la transition passe directement.

    ``relay_required=False`` est réservé aux appelants internes qui ne
    représentent aucune acquisition vivante (import historique de données) —
    la transition passe sans commande relay.
    """
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_pk).first()
    if session is None:
        raise SessionsServiceError("not_found", "Séance introuvable.")
    _assert_write_access(user, session.athlete)
    if session.status != Session.Status.CREATED:
        raise SessionsServiceError(
            "invalid_transition",
            f"Transition refusée : « {session.status} » → « recording » n'est pas autorisée.",
        )
    if relay_required:
        _agent_command(session, "session.start", agent_services.START_TIMEOUT)
    return _transition(user, session_pk, Session.Status.RECORDING, started_at=timezone.now())


def complete_session(user, session_pk: str) -> Session:
    """``recording → completed`` ; pose ``ended_at`` puis appelle le hook.

    Commande WebSocket ``session.stop`` envoyée au relay AVANT la transition
    (P19) : le relay arrête la capture, vide son tampon et acquiert le flux.
    Si le relay n'a pas répondu (coupure prolongée), la séance est quand même
    complétée honnêtement — les blocs en attente restent dans le tampon du
    relay et la vue d'ingestion affiche les lacunes (jamais de données inventées).
    """
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_pk).first()
    if session is None:
        raise SessionsServiceError("not_found", "Séance introuvable.")
    _assert_write_access(user, session.athlete)
    if session.status != Session.Status.RECORDING:
        raise SessionsServiceError(
            "invalid_transition",
            f"Transition refusée : « {session.status} » → « completed » n'est pas autorisée.",
        )
    device_id = _agent_device_id(session)
    pending_blocks = None
    flush_ok = False
    if device_id:
        relay_id = agent_services.device_relay_id(device_id)
        if relay_id:
            result = agent_services.send_session_command(
                device_id, "session.stop", str(session.pk), relay_id, agent_services.STOP_TIMEOUT
            )
            flush_ok = result.ok
            if result.ok:
                pending_blocks = result.pending_blocks
        else:
            logger.warning("session.complete_relay_offline", session_id=session.pk)
    else:
        logger.warning("session.complete_no_device", session_id=session.pk)

    from apps.agent.services import emit_session_acquisition_event

    emit_session_acquisition_event(
        session.pk,
        "session.acquisition_stopped",
        {"flushed": flush_ok, "pending_blocks": pending_blocks},
    )

    session = _transition(user, session_pk, Session.Status.COMPLETED, ended_at=timezone.now())
    try:
        on_session_completed(session)
    except Exception:  # noqa: BLE001 — le hook est un point d'extension, jamais bloquant
        logger.exception("session.completed_hook_failed", session_id=session.pk)
    return session


def cancel_session(user, session_pk: str) -> Session:
    """``created | recording → cancelled`` ; pose ``ended_at``.

    Pendant ``recording``, le relay reçoit aussi ``session.stop`` (best-effort) :
    la capture repart de zéro. Sans accusé, la transition passe quand même.
    """
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_pk).first()
    if session is None:
        raise SessionsServiceError("not_found", "Séance introuvable.")
    _assert_write_access(user, session.athlete)
    if session.status == Session.Status.RECORDING:
        device_id = _agent_device_id(session)
        if device_id:
            relay_id = agent_services.device_relay_id(device_id)
            if relay_id:
                agent_services.send_session_command(
                    device_id,
                    "session.stop",
                    str(session.pk),
                    relay_id,
                    agent_services.CANCEL_TIMEOUT,
                    {"reason": "cancel"},
                )
    return _transition(user, session_pk, Session.Status.CANCELLED, ended_at=timezone.now())


def pause_session(user, session_pk: str) -> Session:
    """Met l'acquisition en pause (``recording`` inchangé).

    Commande ``session.pause`` au relay ; émet ``session.acquisition_paused``.
    Séance sans capteur : la commande est ignorée (pas d'acquisition à
    mettre en pause), la séance reste ``recording``.
    """
    from apps.agent.services import emit_session_acquisition_event
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_pk).first()
    if session is None:
        raise SessionsServiceError("not_found", "Séance introuvable.")
    _assert_write_access(user, session.athlete)
    if session.status != Session.Status.RECORDING:
        raise SessionsServiceError(
            "invalid_transition",
            f"Pause refusée : la séance est en état « {session.status} ».",
        )
    _agent_command(session, "session.pause", agent_services.PAUSE_TIMEOUT)
    emit_session_acquisition_event(session.pk, "session.acquisition_paused", {"state": "paused"})
    return session


def resume_session(user, session_pk: str) -> Session:
    """Reprend une acquisition en pause (``recording`` inchangé).

    Commande ``session.resume`` au relay ; émet ``session.acquisition_resumed``.
    Séance sans capteur : la commande est ignorée (pas d'acquisition à
    reprendre), la séance reste ``recording``.
    """
    from apps.agent.services import emit_session_acquisition_event
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_pk).first()
    if session is None:
        raise SessionsServiceError("not_found", "Séance introuvable.")
    _assert_write_access(user, session.athlete)
    if session.status != Session.Status.RECORDING:
        raise SessionsServiceError(
            "invalid_transition",
            f"Reprise refusée : la séance est en état « {session.status} ».",
        )
    _agent_command(session, "session.resume", agent_services.RESUME_TIMEOUT)
    emit_session_acquisition_event(
        session.pk, "session.acquisition_resumed", {"state": "recording"}
    )
    return session


def fail_session(user, session_pk: str) -> Session:
    """``recording → failed`` ; pose ``ended_at``.

    Pas d'endpoint public en feature 06 : la transition est déclenchée par la
    feature 07 (échec de réception des blocs de données).
    """
    from apps.sessions.models import Session

    return _transition(user, session_pk, Session.Status.FAILED, ended_at=timezone.now())


def delete_session(user, session_pk: str) -> None:
    """Supprime une séance et son environnement (``DELETE /sessions/{id}/``).

    Contrôlés sous verrouillage ``select_for_update`` (même convention que les
    transitions) :

    - droit d'écriture du demandeur sur le sportif (scope ``sessions:write`` —
      ``forbidden``, 403) ;
    - AU MOINS un run d'analyse rattaché → refus propre (``has_analysis_runs``,
      409) : ``AnalysisRun.session`` est en PROTECT, sans ce précontrôle la
      collecte de suppressions lèverait ``ProtectedError`` (500) au lieu d'un
      code stable. Le verrou ligne rend le précontrôle fiable — une création de
      run concurrente sur cette séance est bloquée par la contrainte FK
      (KEY SHARE) tant que le verrou est tenu ;
    - nettoyage des signaux bruts (segments + fichiers consolidés) via
      ``RawStore.delete`` AVANT la suppression DB : un échec disque propage et
      annule toute l'opération ;
    - suppression MANUELLE des lignes de données brutes, DANS L'ORDRE de
      dépendance (``DataBlock`` → ``RawSegment`` → ``RawFile`` →
      ``IngestionStats``), AVANT ``session.delete()`` : ``DataBlock.segment``
      est en PROTECT, et le CASCADE de la séance lèverait ``ProtectedError``
      (500) au lieu d'un 204 ;
    - ``session.delete()`` : CASCADE sur canaux / appareils / annotations
      (SET_NULL sur ``Calibration.source_session``) ;
    - DÉFIGE du setup rattaché si AUCUNE autre séance ne le référence : mise à
      jour EN BASE ciblée (jamais de ``save()`` — un setup figé refuse d'être
      sauvegardé au niveau modèle, cf. doc 05b). Le setup reste figé tant qu'une
      autre séance l'utilise.
    """
    from apps.analytics.models import AnalysisRun
    from apps.measurements.models import DataBlock, IngestionStats, RawFile, RawSegment
    from apps.sessions.models import Session
    from apps.setups.models import SensorSetup
    from core.storage import get_raw_store

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        if AnalysisRun.objects.filter(session=locked).exists():
            raise SessionsServiceError(
                "has_analysis_runs",
                "Cette séance porte des runs d'analyse et ne peut pas être supprimée ; "
                "supprimez d'abord les runs concernés.",
            )
        setup_pk = locked.setup_id
        get_raw_store().delete(str(locked.pk))
        # Lignes de données brutes (feature 07), supprimées MANUELLEMENT dans
        # l'ordre des dépendances (``DataBlock.segment`` est en PROTECT — le
        # CASCADE de ``session.delete()`` lèverait ``ProtectedError``).
        DataBlock.objects.filter(session=locked).delete()
        RawSegment.objects.filter(session=locked).delete()
        RawFile.objects.filter(session=locked).delete()
        IngestionStats.objects.filter(session=locked).delete()
        locked.delete()
        if (
            setup_pk is not None
            and not Session.objects.exclude(pk=session_pk).filter(setup_id=setup_pk).exists()
        ):
            SensorSetup.objects.filter(pk=setup_pk, used_at__isnull=False).update(used_at=None)


def on_session_completed(session) -> None:
    """Hook appelé après ``complete_session`` (APRÈS commit de la transition).

    Feature 07 : déclenche la tâche Celery ``finalize_session_data``
    (consolidation des segments en fichiers bruts, scellement, vérification des
    séquences manquantes, recalcul final de l'horloge). L'identifiant de
    requête est propagé dans les headers de tâche pour la corrélation des logs.

    Feature 09 : chaînage Celery (finalisation → ``dispatch_analysis_after_
    finalize``) — la finalisation réussie crée le run d'analyse automatique
    (toutes séances confondues ; une séance ``calibration`` y crée ses
    ``setups.Calibration`` via ``Calibration.source_session``). Si la
    finalisation échoue, la chaîne s'arrête : aucun run sans fichiers bruts.

    Un échec du hook ne doit JAMAIS casser l'état de la séance : le point
    d'appel logge et continue ; un simple échec d'ENVOI (broker indisponible)
    est loggé ici — la finalisation pourra être relancée manuellement (tâche
    idempotente).
    """
    import structlog
    from celery import chain

    from apps.analytics.tasks import dispatch_analysis_after_finalize
    from apps.measurements.tasks import finalize_session_data

    context = structlog.contextvars.get_contextvars()
    headers = {"request_id": context["request_id"]} if context.get("request_id") else None
    try:
        # Chaînage Celery : la tâche de finalisation est suivie du dispatch du
        # run automatique. Le second maillon reçoit en argument positionnel le
        # RÉSULTAT du premier (dict avec ``session_id``) ; les headers
        # (corrélation des logs) se propagent sur toute la chaîne.
        workflow = chain(
            finalize_session_data.s(str(session.pk)),
            dispatch_analysis_after_finalize.s(),
        )
        workflow.apply_async(headers=headers)
    except Exception:  # noqa: BLE001 — l'envoi est un best-effort observé, jamais bloquant
        logger.exception("session.completed_finalize_dispatch_failed", session_id=session.pk)


def create_annotation(user, session_pk: str, data: dict) -> SessionAnnotation:
    """Crée une annotation sur la séance.

    ``data`` contient les champs validés par ``AnnotationSerializer`` (``kind``,
    ``offset_ms``, ``text``, ``metadata``). La séance doit être en
    ``recording`` ou ``completed`` (jamais ``created`` / ``cancelled`` /
    ``failed`` — ``annotation_blocked``, 409).
    """
    from apps.sessions.models import Session, SessionAnnotation

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        _assert_annotation_allowed(locked)
        return SessionAnnotation.objects.create(session=locked, author=user, **data)


def update_annotation(user, annotation_pk: str, data: dict) -> SessionAnnotation:
    """Met à jour une annotation (mêmes règles de statut que la création).

    ``session`` et ``author`` ne sont jamais modifiables par l'API.
    """
    from apps.sessions.models import SessionAnnotation

    with transaction.atomic():
        locked = SessionAnnotation.objects.select_for_update().filter(pk=annotation_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Annotation introuvable.")
        _assert_write_access(user, locked.session.athlete)
        _assert_annotation_allowed(locked.session)
        for field, value in data.items():
            setattr(locked, field, value)
        locked.save()
    return locked


def delete_annotation(user, annotation_pk: str) -> None:
    """Supprime une annotation (mêmes règles de statut que la création)."""
    from apps.sessions.models import SessionAnnotation

    with transaction.atomic():
        locked = SessionAnnotation.objects.select_for_update().filter(pk=annotation_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Annotation introuvable.")
        _assert_write_access(user, locked.session.athlete)
        _assert_annotation_allowed(locked.session)
        locked.delete()


# --- Séance guidée : plan résolu + journal de séries -------------------------
#
# Une séance rattachée à un plan (``Session.workout``) peut être exécutée série
# par série dans le lecteur guidé : le backend expose le plan RÉSOLU (cibles
# par série, pyramide repliée, repos par défaut), journalise chaque série
# validée avec un SNAPSHOT des cibles (les lignes de plan sont remplacées
# atomiquement avec de nouveaux UUID — cf. ``SessionSetLog``) et calcule le
# récapitulatif « déclaré vs fait ». Toute la résolution vit ICI : le frontend
# n'invente aucune cible.

#: Repos par défaut d'une série quand le plan ne prescrit rien (standard
#: openGym — ``rest_seconds`` NULL de ligne).
DEFAULT_REST_SECONDS = 90


def _pyramid_cell(values, index: int):
    """Cellule pyramide à l'index 0-based ; ``None`` si 0 / vide / absente.

    Convention openGym (``pyramidWeightAt``) : une cellule 0 ou vide signifie
    « pas de plan pour cette série » → repli sur la valeur uniforme de la
    ligne, jamais de valeur inventée.
    """
    if not values or index >= len(values):
        return None
    cell = values[index]
    if cell is None or cell == 0:
        return None
    return cell


def _resolved_set_targets(line, set_number: int) -> dict:
    """Cibles résolues d'une série (1-based), pyramide incluse.

    Retourne ``target_reps`` / ``target_seconds`` / ``target_weight`` /
    ``rest_seconds`` (défaut plateforme résolu) / ``target_reps_max`` (cellule
    « max » de pyramide : pas de nombre à comparer).
    """
    reps = line.target_reps
    seconds = line.target_seconds
    weight = line.target_weight
    rest = line.rest_seconds
    reps_max = False
    if line.pyramid:
        cell = _pyramid_cell(line.pyramid, set_number - 1)
        if cell == "max":
            reps = None
            reps_max = True
        elif cell is not None:
            reps = int(cell)
    weight_cell = _pyramid_cell(line.pyramid_weight, set_number - 1)
    if weight_cell is not None:
        weight = weight_cell
    rest_cell = _pyramid_cell(line.pyramid_rest, set_number - 1)
    if rest_cell is not None:
        rest = rest_cell
    if rest is None:
        rest = DEFAULT_REST_SECONDS
    return {
        "target_reps": reps,
        "target_seconds": seconds,
        "target_weight": weight,
        "rest_seconds": rest,
        "target_reps_max": reps_max,
    }


def _circuit_info(line) -> dict | None:
    """Configuration du circuit dont la ligne est membre (``None`` hors circuit).

    Tous les membres d'un groupe portent la même configuration : la première
    ligne non nulle de chaque champ fait foi.
    """
    if not line.circuit:
        return None
    return {
        "token": line.circuit,
        "mode": line.circuit_mode,
        "rounds": line.circuit_rounds,
        "gap": line.circuit_gap,
        "rest": line.circuit_rest,
        "every": line.circuit_every,
        "count": line.circuit_count,
        "cap": line.circuit_cap,
    }


def _exercise_reference(exercise) -> dict:
    """Référence compacte d'un exercice pour le lecteur (id, nom, médias).

    Les médias passent par ``ExerciseMediaURLMixin`` — même construction
    d'URL que les sérialiseurs (photo / boucle d'animation sous ``/media/``).
    """
    from apps.exercises.serializers import ExerciseMediaURLMixin

    media = ExerciseMediaURLMixin()
    return {
        "id": str(exercise.pk),
        "name": exercise.name,
        "image_url": media.get_image_url(exercise),
        "animation_url": media.get_animation_url(exercise),
    }


def _set_log_reference(log) -> dict:
    """Résumé compact d'un journal de série (réel validé + horodatage)."""
    return {
        "id": str(log.pk),
        "actual_reps": log.actual_reps,
        "actual_seconds": log.actual_seconds,
        "actual_weight": log.actual_weight,
        "duration_seconds": log.duration_seconds,
        "rest_taken_seconds": log.rest_taken_seconds,
        "notes": log.notes,
        "logged_at": log.created_at,
    }


def get_workout_plan(user, session_pk: str) -> dict:
    """Plan RÉSOLU d'une séance (``GET /sessions/{id}/workout-plan/``).

    Lignes ordonnées avec cibles PAR série (pyramide replie, repos par défaut
    90 s résolu) et journaux déjà validés rattachés par position. Séance sans
    plan : ``{"workout": null, "rows": []}`` — le lecteur propose alors un
    suivi libre (pas de cibles à comparer). La visibilité de la séance est
    contrôlée par la vue (404 sinon) ; le plan suit la séance.
    """
    from apps.sessions.models import Session

    session = (
        Session.objects.select_related("workout").filter(pk=session_pk).prefetch_related("set_logs")
    ).first()
    if session is None:
        raise SessionsServiceError("not_found", "Séance introuvable.")
    workout = session.workout
    if workout is None:
        return {"workout": None, "rows": []}
    logs_by_position = {(log.line_order, log.set_number): log for log in session.set_logs.all()}
    rows = []
    for line in workout.exercises.select_related("exercise").order_by("order"):
        sets = []
        for set_number in range(1, line.target_sets + 1):
            targets = _resolved_set_targets(line, set_number)
            log = logs_by_position.get((line.order, set_number))
            sets.append(
                {
                    "set_number": set_number,
                    **targets,
                    "log": _set_log_reference(log) if log else None,
                }
            )
        rows.append(
            {
                "order": line.order,
                "exercise": _exercise_reference(line.exercise),
                "target_sets": line.target_sets,
                "circuit": _circuit_info(line),
                "sets": sets,
            }
        )
    return {"workout": {"id": str(workout.pk), "name": workout.name}, "rows": rows}


def _create_set_log(session, user, line, data: dict, targets: dict) -> SessionSetLog:
    """Crée un journal de série avec le snapshot des cibles résolues.

    Factorisé entre la validation unitaire et la validation groupée : même
    snapshot (pyramide replie, repos résolu) figé au moment de la validation.
    """
    from apps.sessions.models import SessionSetLog

    return SessionSetLog.objects.create(
        session=session,
        exercise=line.exercise,
        logged_by=user,
        line_order=line.order,
        set_number=data["set_number"],
        actual_reps=data.get("actual_reps"),
        actual_seconds=data.get("actual_seconds"),
        actual_weight=data.get("actual_weight"),
        duration_seconds=data.get("duration_seconds"),
        rest_taken_seconds=data.get("rest_taken_seconds"),
        notes=data.get("notes", ""),
        target_reps=targets["target_reps"],
        target_seconds=targets["target_seconds"],
        target_weight=targets["target_weight"],
        rest_seconds=targets["rest_seconds"],
        target_reps_max=targets["target_reps_max"],
    )


def log_set(user, session_pk: str, data: dict) -> SessionSetLog:
    """Journalise une série validée pendant une séance guidée.

    ``data`` : ``line_order`` / ``set_number`` (position 1-based dans le plan)
    et le réel (``actual_reps`` XOR ``actual_seconds``, ``actual_weight`` /
    ``notes`` optionnels). Contrôles sous verrouillage : séance ``recording``
    uniquement (``setlog_blocked``, 409), plan rattaché obligatoire
    (``plan_required``, 409), position existante et série dans la plage
    (``set_index_invalid``, 409), unicité par position
    (``duplicate_set_log``, 409). Les cibles sont FIGÉES au snapshot à la
    validation (pyramide replie, repos résolu).
    """
    from apps.sessions.models import Session, SessionSetLog

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        if locked.status != Session.Status.RECORDING:
            raise SessionsServiceError(
                "setlog_blocked",
                "Le journal de séries n'est ouvert que pendant l'enregistrement de la séance.",
            )
        workout = locked.workout
        if workout is None:
            raise SessionsServiceError(
                "plan_required",
                "Cette séance n'est rattachée à aucun plan d'entraînement.",
            )
        line_order = data["line_order"]
        set_number = data["set_number"]
        line = workout.exercises.filter(order=line_order).first()
        if line is None or set_number > line.target_sets:
            raise SessionsServiceError(
                "set_index_invalid",
                f"Série {set_number} hors de la ligne {line_order} du plan.",
            )
        if SessionSetLog.objects.filter(
            session=locked, line_order=line_order, set_number=set_number
        ).exists():
            raise SessionsServiceError(
                "duplicate_set_log",
                "Cette série est déjà journalisée.",
            )
        return _create_set_log(
            locked, user, line, data, _resolved_set_targets(line, set_number)
        )


def log_set_bulk(
    user, session_pk: str, entries: list[dict], *, replace: bool = False
) -> list[SessionSetLog]:
    """Valide plusieurs séries d'un coup (fin d'exercice, fin de circuit).

    Toutes les positions sont contrôlées sous UN verrouillage et UNE
    transaction : soit tous les journaux sont créés, soit aucun (mêmes codes
    409 que la validation unitaire — une entrée invalide annule tout le lot).
    ``replace=True`` supprime au préalable les journaux déjà présents aux
    positions données (correction d'une validation groupée).
    """
    from apps.sessions.models import Session, SessionSetLog

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        if locked.status != Session.Status.RECORDING:
            raise SessionsServiceError(
                "setlog_blocked",
                "Le journal de séries n'est ouvert que pendant l'enregistrement de la séance.",
            )
        workout = locked.workout
        if workout is None:
            raise SessionsServiceError(
                "plan_required", "Cette séance n'est rattachée à aucun plan d'entraînement."
            )
        created = []
        for data in entries:
            line_order = data["line_order"]
            set_number = data["set_number"]
            line = workout.exercises.filter(order=line_order).first()
            if line is None or set_number > line.target_sets:
                raise SessionsServiceError(
                    "set_index_invalid",
                    f"Série {set_number} hors de la ligne {line_order} du plan.",
                )
            existing = SessionSetLog.objects.filter(
                session=locked, line_order=line_order, set_number=set_number
            ).first()
            if existing is not None:
                if not replace:
                    raise SessionsServiceError(
                        "duplicate_set_log", "Cette série est déjà journalisée."
                    )
                existing.delete()
            created.append(
                _create_set_log(locked, user, line, data, _resolved_set_targets(line, set_number))
            )
        return created


def delete_set_log(user, session_pk: str, log_pk: str) -> None:
    """Supprime un journal de série (même fenêtre d'écriture que ``log_set``)."""
    from apps.sessions.models import Session, SessionSetLog

    with transaction.atomic():
        locked = Session.objects.select_for_update().filter(pk=session_pk).first()
        if locked is None:
            raise SessionsServiceError("not_found", "Séance introuvable.")
        _assert_write_access(user, locked.athlete)
        if locked.status != Session.Status.RECORDING:
            raise SessionsServiceError(
                "setlog_blocked",
                "Le journal de séries n'est modifiable que pendant l'enregistrement.",
            )
        deleted, _ = SessionSetLog.objects.filter(pk=log_pk, session=locked).delete()
        if not deleted:
            raise SessionsServiceError("not_found", "Journal de série introuvable.")


def _compliance(actual, target) -> str | None:
    """Conformité d'une métrique : ``above`` / ``met`` / ``below`` / ``None``.

    ``None`` quand il n'y a rien à comparer (pas de cible, ou réel absent).
    """
    if actual is None or target is None:
        return None
    if actual > target:
        return "above"
    if actual == target:
        return "met"
    return "below"


#: Sévérité des conformité pour l'écart global d'une série (le pire l'emporte).
_COMPLIANCE_SEVERITY = {"below": 0, "met": 1, "above": 2}


def _overall_compliance(*compliance_values) -> str | None:
    """Écart global d'une série : la conformité la moins favorable l'emporte."""
    present = [value for value in compliance_values if value is not None]
    if not present:
        return None
    return min(present, key=lambda value: _COMPLIANCE_SEVERITY[value])


# Tolérance (s) d'un « repos tenu » : |pris − prescrit| ≤ tolérance. Alignée
# sur le pas d'ajustement ±15 s du minuteur de repos du lecteur guidé.
REST_ON_TARGET_TOLERANCE_SECONDS = 15


def get_workout_summary(user, session_pk: str) -> dict:
    """Récapitulatif « déclaré vs fait » d'une séance guidée.

    Recalle les journaux sur les lignes COURANTES du plan par
    ``(exercice, set_number)`` : une série journalisée dont la ligne a disparu
    du plan (édition en cours de séance) remonte dans ``extra_logs`` — rien
    n'est perdu, rien n'est inventé. Les totaux comparent séries, reps,
    secondes tenues et volume (Σ reps × poids, kg) — les séries « durée »
    contribuent aux secondes, pas au volume.

    ``segments`` : une entrée par série/tour MESURÉ (analyse du temps —
    travail, repos prescrit/pris/écart, reps ou secondes réels vs cibles).
    En circuit, les stations partagent le chrono et le repos du tour : UN
    segment par tour (dédoublonné par ``(circuit, set_number)``), jamais un
    par station — sinon les graphes compteraient N fois le temps d'un tour.
    Les champs temps sont NULLABLES = non mesurés (rechargement, validation
    sans « Début ») : le frontend affiche « non mesuré », jamais zéro inventé.
    Les totaux « temps » somment par segment dédupliqué.
    """
    from apps.sessions.models import Session, SessionSetLog

    session = (
        Session.objects.select_related("workout").filter(pk=session_pk).prefetch_related("set_logs")
    ).first()
    if session is None:
        raise SessionsServiceError("not_found", "Séance introuvable.")
    workout = session.workout
    if workout is None:
        return {
            "workout": None,
            "rows": [],
            "extra_logs": [],
            "segments": [],
            "totals": _empty_totals(),
        }

    logs = list(
        SessionSetLog.objects.filter(session=session)
        .select_related("exercise")
        .order_by("line_order", "set_number")
    )
    logs_by_exercise_set = {(log.exercise_id, log.set_number): log for log in logs}
    matched_log_ids: set = set()

    rows = []
    segments = []
    circuit_rounds_seen: set = set()
    declared_sets = logged_sets = 0
    declared_reps = actual_reps = 0
    declared_seconds = actual_seconds = 0
    declared_volume = actual_volume = 0.0
    for line in workout.exercises.select_related("exercise").order_by("order"):
        sets = []
        for set_number in range(1, line.target_sets + 1):
            targets = _resolved_set_targets(line, set_number)
            log = logs_by_exercise_set.get((line.exercise_id, set_number))
            if log is not None:
                matched_log_ids.add(log.pk)
                logged_sets += 1
                # Cibles affichées : le snapshot validé (ce que l'athlète a
                # confirmé), sinon les cibles courantes du plan.
                target_reps = (
                    log.target_reps if log.target_reps is not None else targets["target_reps"]
                )
                target_seconds = (
                    log.target_seconds
                    if log.target_seconds is not None
                    else targets["target_seconds"]
                )
                target_weight = (
                    log.target_weight if log.target_weight is not None else targets["target_weight"]
                )
                reps_compliance = _compliance(log.actual_reps, target_reps)
                seconds_compliance = _compliance(log.actual_seconds, target_seconds)
                weight_compliance = _compliance(log.actual_weight, target_weight)
                actual_reps += log.actual_reps or 0
                actual_seconds += log.actual_seconds or 0
                if log.actual_weight is not None and log.actual_reps is not None:
                    actual_volume += float(log.actual_weight) * log.actual_reps
                sets.append(
                    {
                        "set_number": set_number,
                        "target": {
                            "reps": target_reps,
                            "seconds": target_seconds,
                            "weight": target_weight,
                            "rest_seconds": targets["rest_seconds"],
                            "reps_max": targets["target_reps_max"],
                        },
                        "actual": {
                            "reps": log.actual_reps,
                            "seconds": log.actual_seconds,
                            "weight": log.actual_weight,
                        },
                        "compliance": {
                            "reps": reps_compliance,
                            "seconds": seconds_compliance,
                            "weight": weight_compliance,
                            "overall": _overall_compliance(
                                reps_compliance, seconds_compliance, weight_compliance
                            ),
                        },
                        "log_id": str(log.pk),
                    }
                )
                # Segment « temps » (analyse) : UNE entrée par série mesurée
                # (exercice isolé) ou par tour (circuit). Les stations d'un
                # circuit partagent le chrono et le repos du tour : seule la
                # PREMIÈRE station vue par tour fait foi (dédoublonnage par
                # (circuit, set_number)).
                round_key = (line.circuit, set_number) if line.circuit else None
                if round_key is None or round_key not in circuit_rounds_seen:
                    if round_key is not None:
                        circuit_rounds_seen.add(round_key)
                    # Écart repos : réellement pris − prescrit (snapshot du
                    # journal). « tenu » = dans la tolérance ±15 s.
                    gap = (
                        log.rest_taken_seconds - log.rest_seconds
                        if log.rest_taken_seconds is not None
                        else None
                    )
                    segments.append(
                        {
                            "kind": "round" if line.circuit else "set",
                            "number": set_number,
                            "line_order": line.order,
                            "work_seconds": log.duration_seconds,
                            "rest_taken_seconds": log.rest_taken_seconds,
                            "rest_prescribed_seconds": log.rest_seconds,
                            "rest_gap_seconds": gap,
                            "rest_on_target": (
                                None
                                if gap is None
                                else abs(gap) <= REST_ON_TARGET_TOLERANCE_SECONDS
                            ),
                            "reps_actual": log.actual_reps,
                            "reps_target": target_reps,
                            "seconds_actual": log.actual_seconds,
                            "seconds_target": target_seconds,
                        }
                    )
            else:
                sets.append(
                    {
                        "set_number": set_number,
                        "target": {
                            "reps": targets["target_reps"],
                            "seconds": targets["target_seconds"],
                            "weight": targets["target_weight"],
                            "rest_seconds": targets["rest_seconds"],
                            "reps_max": targets["target_reps_max"],
                        },
                        "actual": None,
                        "compliance": None,
                        "log_id": None,
                    }
                )
            declared_sets += 1
            declared_reps += targets["target_reps"] or 0
            declared_seconds += targets["target_seconds"] or 0
            if targets["target_weight"] is not None and targets["target_reps"] is not None:
                declared_volume += float(targets["target_weight"]) * (targets["target_reps"] or 0)
        rows.append(
            {
                "order": line.order,
                "exercise": _exercise_reference(line.exercise),
                "circuit": _circuit_info(line),
                "sets": sets,
            }
        )

    extra_logs = [
        {
            "id": str(log.pk),
            "exercise_id": str(log.exercise_id) if log.exercise_id else None,
            "line_order": log.line_order,
            "set_number": log.set_number,
            "actual_reps": log.actual_reps,
            "actual_seconds": log.actual_seconds,
            "actual_weight": log.actual_weight,
        }
        for log in logs
        if log.pk not in matched_log_ids
    ]
    # Totaux « temps » (analyse) : somme par SEGMENT dédupliqué — un tour de
    # circuit compte UNE fois, pas une fois par station. Ratio travail:repos
    # NULL si aucun chrono mesuré (sinon 0 mensonger) ou aucun repos mesuré
    # (division impossible).
    work_total = sum(segment["work_seconds"] or 0 for segment in segments)
    rest_total = sum(segment["rest_taken_seconds"] or 0 for segment in segments)
    work_measured = any(segment["work_seconds"] is not None for segment in segments)
    totals = {
        "declared_sets": declared_sets,
        "logged_sets": logged_sets,
        "declared_reps": declared_reps,
        "actual_reps": actual_reps,
        "declared_seconds": declared_seconds,
        "actual_seconds": actual_seconds,
        "declared_volume_kg": round(declared_volume, 2),
        "actual_volume_kg": round(actual_volume, 2),
        "work_seconds_total": work_total,
        "rest_seconds_total": rest_total,
        "work_rest_ratio": round(work_total / rest_total, 2) if rest_total > 0 and work_measured else None,
        "rest_measured_segments": sum(
            1 for segment in segments if segment["rest_taken_seconds"] is not None
        ),
        "rest_on_target_segments": sum(
            1 for segment in segments if segment["rest_on_target"] is True
        ),
    }
    return {
        "workout": {"id": str(workout.pk), "name": workout.name},
        "rows": rows,
        "extra_logs": extra_logs,
        "segments": segments,
        "totals": totals,
    }


def _empty_totals() -> dict:
    """Totaux à zéro d'une séance sans plan (récapitulatif vide mais lisible)."""
    return {
        "declared_sets": 0,
        "logged_sets": 0,
        "declared_reps": 0,
        "actual_reps": 0,
        "declared_seconds": 0,
        "actual_seconds": 0,
        "declared_volume_kg": 0.0,
        "actual_volume_kg": 0.0,
        "work_seconds_total": 0,
        "rest_seconds_total": 0,
        "work_rest_ratio": None,
        "rest_measured_segments": 0,
        "rest_on_target_segments": 0,
    }


# --- Route dev-only ``POST /sessions/simulate/`` ---------------------------------


def _ensure_sim_device(user):
    """Capteur démo du propriétaire : modèle du catalogue + série STABLE par utilisateur.

    Même pattern que le seed d'accounts (``_ensure_demo_device``) ; la série est
    dérivée de l'identifiant de l'utilisateur (stable entre relances, distincte
    d'un utilisateur à l'autre — ``unique_serial_per_device_model``).
    """
    from apps.devices.models import Device, DeviceModel

    model, _created = DeviceModel.objects.get_or_create(
        manufacturer="EMG Labs",
        name="FlexiPatch 8",
        defaults={
            "protocol_version": 1,
            "connection_types": ["ble"],
            "capabilities": {
                "emg_channels_max": 8,
                "imu": False,
                "sample_rates": [250, 500, 1000],
                "resolution_bits": 16,
            },
        },
    )
    device, _created = Device.objects.get_or_create(
        device_model=model,
        serial_number=f"FP8-{user.pk.hex[:8].upper()}",
        defaults={
            "owner": user,
            "name": "FlexiPatch démo",
            "firmware_version": "1.4.2",
        },
    )
    return device


def simulate_sessions(
    user,
    count: int,
    span_days: int,
    *,
    setup_id=None,
    exercise_names=None,
    notes: str = "",
) -> list[Session]:
    """Génère ``count`` séances TERMINÉES ET ANALYSÉES pour l'athlète de ``user`` (dev-only).

    Cible : le profil sportif rattaché au compte appelant (404 sinon — aucune
    autre cible n'est autorisée, même avec un grant). Pour chaque séance,
    horodatage passé réparti uniformément sur ``[now - span_days jours,
    now - 1 h]``, rejouée sur le VRAI pipeline d'acquisition (mêmes services
    que la production, exécutés SYNCHRONEMENT — même approche que la séance
    analysée du seed d'accounts) :

    1. capteur démo du propriétaire + ``SessionDevice`` primaire + canaux
       EMG_RAW : par défaut 2 canaux biceps gauche/droite (muscle de la
       bibliothèque seedée), ou les canaux du setup quand ``setup_id`` est
       fourni (muscle/côté par canal, tous rejoués sur le capteur démo) ;
    2. ``Session`` créée en ``recording`` (l'ingestion l'exige), rattachée au
       setup si fourni (``setup_declared=True``), ``created_at`` et
       ``started_at`` backdatés par mise à jour ciblée (``auto_now_add``) ;
    3. blocs du protocole v1.0 DÉTERMINISTES ingérés via ``ingest_block``
       (``apps.sessions.simulator`` — variation d'amplitude DÉTERMINISTE par
       index de séance : intensité, progression, asymétrie du côté gauche) ;
       un bloc rejeté échoue la génération ;
    4. statut ``completed`` + ``ended_at`` (durée 30–60 min déterministe),
       puis ``finalize_session`` (consolidation des fichiers bruts) ;
    5. run d'analyse automatique (``PENDING`` → ``execute_run`` synchrone →
       ``record_run_completion``) — un run non ``succeeded`` échoue la
       génération.

    Exercice : sans ``exercise_names``, le premier exercice global par nom
    pour toutes les séances ; sinon rotation des exercices demandés (dans
    l'ordre, en boucle) sur les index de séance. ``notes`` est posé sur
    chaque séance générée.

    Chaque séance vit dans sa PROPRE transaction : un échec ne casse que la
    séance en cours, les précédentes restent valides. Les erreurs lèvent
    ``SessionsServiceError`` : ``not_found`` (404 — profil absent, setup
    inconnu ou rattaché à un autre sportif) ou ``simulation_failed`` (500 —
    ingestion rejetée, muscle absent de la bibliothèque, analyse en échec).
    """
    from datetime import timedelta

    from apps.athletes.models import AthleteProfile
    from apps.exercises.models import Exercise, Muscle
    from apps.sessions.models import Session, SessionChannel, SessionDevice
    from apps.sessions.simulator import SIM_CHANNELS, build_demo_blocks
    from apps.setups.models import SensorSetup

    profile = AthleteProfile.objects.filter(user=user).first()
    if profile is None:
        raise SessionsServiceError("not_found", "Aucun profil sportif rattaché à ce compte.")

    # --- Placement : setup déclaré du profil (404 s'il n'existe pas pour lui),
    # sinon le placement démo par défaut (biceps gauche/droite).
    setup: SensorSetup | None = None
    if setup_id is not None:
        setup = SensorSetup.objects.filter(pk=setup_id, athlete=profile).first()
        if setup is None:
            raise SessionsServiceError(
                "not_found", "Setup de placement introuvable pour ce sportif."
            )

    # --- Canaux à rejouer : dérivés du setup (muscle/côté par canal) ou
    # placement démo biceps bilatéral. Tous sont rejoués sur le capteur démo
    # — un même numéro de canal déclaré deux fois y serait en conflit.
    if setup is not None:
        channel_specs = []
        seen_channel_ids = set()
        for setup_channel in setup.channels.select_related("muscle").order_by("channel_id", "pk"):
            if setup_channel.channel_id in seen_channel_ids:
                raise SessionsServiceError(
                    "simulation_failed",
                    "Ce setup déclare plusieurs canaux au même numéro ; la simulation "
                    "rejoue tout sur un seul capteur démo.",
                )
            seen_channel_ids.add(setup_channel.channel_id)
            channel_specs.append(
                (setup_channel.channel_id, setup_channel.muscle, setup_channel.side)
            )
    else:
        muscle = Muscle.objects.filter(code=SIM_CHANNELS[0][1]).first()
        if muscle is None:
            raise SessionsServiceError(
                "simulation_failed",
                f"Muscle « {SIM_CHANNELS[0][1]} » absent de la bibliothèque seedée — "
                "migrations non appliquées ?",
            )
        channel_specs = [(channel_id, muscle, side) for channel_id, _code, side in SIM_CHANNELS]

    # --- Exercice : rotation des exercices globaux demandés (déjà validés par
    # le sérialiseur), sinon le premier global par nom (comportement d'origine).
    exercise: Exercise | None = None
    exercises: list[Exercise] = []
    if exercise_names:
        by_name = {
            item.name: item
            for item in Exercise.objects.filter(is_global=True, name__in=exercise_names)
        }
        missing = [name for name in dict.fromkeys(exercise_names) if name not in by_name]
        if missing:
            raise SessionsServiceError(
                "simulation_failed", f"Exercices globaux introuvables : {', '.join(missing)}."
            )
        exercises = [by_name[name] for name in exercise_names]
    else:
        exercise = Exercise.objects.filter(is_global=True).order_by("name").first()

    device = _ensure_sim_device(user)

    now = timezone.now()
    window_start = now - timedelta(days=span_days)
    window_end = now - timedelta(hours=1)
    if count == 1:
        # Point médian de la fenêtre (on ne peut pas additionner deux instants).
        start_times = [window_start + (window_end - window_start) / 2]
    else:
        step = (window_end - window_start) / (count - 1)
        start_times = [window_start + step * i for i in range(count)]

    sim_channels = tuple(
        (channel_id, muscle.code, side) for channel_id, muscle, side in channel_specs
    )

    sessions: list[Session] = []
    for index, started_at in enumerate(start_times):
        # Durée déterministe dans la fourchette exigée (30–60 min).
        duration_min = 30 + (index * 7) % 31
        session_exercise = exercises[index % len(exercises)] if exercises else exercise
        progress = index / (count - 1) if count > 1 else 0.0
        with transaction.atomic():
            session = Session.objects.create(
                athlete=profile,
                created_by=user,
                session_type=Session.SessionType.TRAINING,
                setup=setup,
                setup_declared=setup is not None,
                exercise=session_exercise,
                source=Session.Source.MOBILE,
                status=Session.Status.RECORDING,
                notes=notes,
                started_at=started_at,
            )
            # ``created_at`` est ``auto_now_add`` : la valeur posée à la création
            # serait écrasée — mise à jour EN BASE ciblée (même pattern que le
            # seed d'accounts pour ses transitions de statut).
            Session.objects.filter(pk=session.pk).update(
                created_at=started_at, updated_at=started_at
            )
            session.refresh_from_db()

            # Appareil + canaux déclarés (invariant « appareils == canaux »).
            SessionDevice.objects.create(
                session=session, device=device, role=SessionDevice.Role.PRIMARY
            )
            for channel_id, muscle, side in channel_specs:
                SessionChannel.objects.create(
                    session=session,
                    device=device,
                    channel_id=channel_id,
                    data_type=SessionChannel.DataType.EMG_RAW,
                    muscle=muscle,
                    side=side,
                )

            from apps.measurements.services import IngestError, ingest_block

            try:
                report = ingest_block(
                    session,
                    build_demo_blocks(
                        session,
                        str(device.pk),
                        now,
                        channels=sim_channels,
                        session_index=index,
                        progress=progress,
                    ),
                    user,
                )
            except IngestError as exc:
                raise SessionsServiceError(
                    "simulation_failed", f"Ingestion démo impossible : {exc.message}"
                ) from None
            if report["rejected"]:
                raise SessionsServiceError(
                    "simulation_failed", f"Blocs démo rejetés à l'ingestion : {report['rejected']}"
                )

            # Retour au statut « completed » (en production : POST /complete/ +
            # chaîne Celery — rejouée ci-dessous en synchrone).
            ended_at = started_at + timedelta(minutes=duration_min)
            Session.objects.filter(pk=session.pk).update(
                status=Session.Status.COMPLETED, ended_at=ended_at
            )
            session.refresh_from_db()

            # Finalisation + run automatique : mêmes services que la tâche Celery.
            from apps.analytics.models import AnalysisRun
            from apps.analytics.services import execute_run, record_run_completion
            from apps.measurements.services import finalize_session
            from apps.signal_processing.engine.types import ALGORITHM_VERSION

            finalize_session(session)
            run = AnalysisRun.objects.create(
                session=session,
                status=AnalysisRun.Status.PENDING,
                algorithm_version=ALGORITHM_VERSION,
                params={},
                triggered_by=AnalysisRun.TriggeredBy.AUTO,
            )
            execute_run(run)
            record_run_completion(run)
            if run.status != AnalysisRun.Status.SUCCEEDED:
                raise SessionsServiceError(
                    "simulation_failed",
                    f"Analyse en échec sur la séance {session.pk} : {run.error}",
                )

            if setup is not None and index == 0:
                # Première utilisation : le setup devient immuable (même
                # pattern que ``create_session`` — mise à jour EN BASE ciblée,
                # jamais de ``save()`` ; idempotent via le filtre).
                SensorSetup.objects.filter(pk=setup.pk, used_at__isnull=True).update(
                    used_at=timezone.now()
                )
        sessions.append(session)
    return sessions
