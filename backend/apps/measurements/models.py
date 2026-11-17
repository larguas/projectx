"""Modèles de la feature 07 (app ``measurements``).

Principe directeur (décisions d'architecture n°3 et 5) : **aucun échantillon
n'est stocké en lignes PostgreSQL** — les signaux passent par ``core.storage``
en segments binaires ; ces modèles ne portent que les MÉTADonnées :

- ``RawSegment`` : un segment de stockage, UN PAR ``(session, device,
  data_type)``, fermé (scellé) tous les N blocs ou à une taille limite. Les
  blocs s'y ajoutent en append ; la base garde l'offset et la longueur de
  chaque bloc. Unique ``(session, device, data_type, index)``.
- ``DataBlock`` : la métadonnée d'un bloc reçu (numéro de séquence, checksum
  d'idempotence, position dans le segment…). Unique ``(session, device,
  data_type, sequence_number)`` — c'est LA contrainte qui rend l'ingestion
  idempotente sous concurrence.
- ``RawFile`` : le fichier consolidé par ``(device, data_type)`` produit par
  la tâche de finalisation (``.npz`` / Parquet), avec checksum et taille.
- ``IngestionStats`` : compteurs agrégés par ``(session, device, data_type)``
  (blocs reçus, dernière séquence, échantillons déclarés perdus, dernier
  ``received_at``). Les SÉQUENCES MANQUANTES ne sont pas stockées ici : elles
  se calculent à la lecture depuis les lignes ``DataBlock`` (source de vérité,
  robuste à l'arrivée hors ordre).

Les FK inter-apps pointent vers ``"training_sessions.Session"`` (label de
l'app ``sessions``, décision n°2) et ``"devices.Device"``.
"""

from django.db import models

from core.models import UUIDModel


class RawSegment(UUIDModel):
    """Segment de stockage brut d'un flux ``(session, device, data_type)``.

    ``storage_path`` est la clé RELATIVE du fichier (racine locale ou objet
    S3/MinIO — jamais une chemin absolu en base). ``sealed = True`` dès que le
    segment est fermé : plus aucun append, l'objet est définitif (S3 : un
    objet par segment scellé).
    """

    session = models.ForeignKey(
        "training_sessions.Session",
        verbose_name="séance",
        on_delete=models.CASCADE,
        related_name="raw_segments",
    )
    device = models.ForeignKey(
        "devices.Device",
        verbose_name="capteur",
        on_delete=models.PROTECT,
        related_name="raw_segments",
    )
    data_type = models.CharField("type de donnée", max_length=16)
    index = models.PositiveIntegerField("index du segment")
    storage_path = models.CharField(
        "clé de stockage (relative)",
        max_length=500,
        help_text="Chemin relatif à la racine du RawStore (fichier local ou objet S3).",
    )
    n_blocks = models.PositiveIntegerField("nombre de blocs", default=0)
    size_bytes = models.BigIntegerField("taille (octets)", default=0)
    sealed = models.BooleanField("scellé", default=False)

    created_at = models.DateTimeField("créé le", auto_now_add=True)

    class Meta:
        verbose_name = "segment brut"
        verbose_name_plural = "segments bruts"
        ordering = ("session", "device_id", "data_type", "index")
        constraints = [
            models.UniqueConstraint(
                fields=("session", "device", "data_type", "index"),
                name="unique_segment_per_stream_index",
            )
        ]

    def __str__(self) -> str:
        sealé = "scellé" if self.sealed else "ouvert"
        return f"{self.session_id} / {self.device_id} / {self.data_type} — segment {self.index} ({sealé})"


class DataBlock(UUIDModel):
    """Métadonnée d'un bloc de données reçu (jamais les échantillons eux-mêmes).

    ``checksum`` est le SHA-256 de la forme canonique du bloc validé (champs de
    données — cf. ``apps.measurements.blocks.block_checksum``) : c'est lui qui
    distingue un DOUBLON (même séquence + même checksum → accusé sans réécriture)
    d'un CONFLIT (même séquence + checksum différent → 409).
    ``offset`` / ``length`` localisent le bloc dans son ``segment`` ; la
    relecture passe par ``RawStore.open(segment.storage_path)``.
    """

    class Status(models.TextChoices):
        RECEIVED = "received", "Reçu"

    session = models.ForeignKey(
        "training_sessions.Session",
        verbose_name="séance",
        on_delete=models.CASCADE,
        related_name="data_blocks",
    )
    device = models.ForeignKey(
        "devices.Device",
        verbose_name="capteur",
        on_delete=models.PROTECT,
        related_name="data_blocks",
    )
    sequence_number = models.BigIntegerField("numéro de séquence")
    data_type = models.CharField("type de donnée", max_length=16)
    sample_rate = models.FloatField("fréquence d'échantillonnage (Hz)")
    acquired_at = models.DateTimeField(
        "acquis le", help_text="``acquisition_timestamp`` du bloc (horloge appareil/client)."
    )
    client_sent_at = models.DateTimeField(
        "envoyé par le client le",
        help_text=(
            "``client_sent_at`` du bloc (horloge client) — conservé pour recalculer "
            "l'estimation de ``SessionDevice.clock_offset_ms`` à la finalisation."
        ),
    )
    received_at = models.DateTimeField("reçu le")
    n_samples = models.PositiveIntegerField("nombre d'échantillons par canal")
    channel_ids = models.JSONField(
        "canaux", help_text="Liste ordonnée des ``channel_id`` du bloc (format de stockage)."
    )
    checksum = models.CharField("checksum SHA-256 (JSON canonique)", max_length=64)
    segment = models.ForeignKey(
        RawSegment,
        verbose_name="segment",
        on_delete=models.PROTECT,
        related_name="blocks",
    )
    offset = models.BigIntegerField("offset dans le segment")
    length = models.PositiveIntegerField("longueur dans le segment (octets)")
    encoding = models.CharField(
        "encodage du bloc dans le segment",
        max_length=32,
        default="emgb/float64",
        help_text="Format binaire compact du bloc dans le segment (cf. apps.measurements.blocks).",
    )
    status = models.CharField(
        "statut", max_length=16, choices=Status.choices, default=Status.RECEIVED
    )

    class Meta:
        verbose_name = "bloc de données"
        verbose_name_plural = "blocs de données"
        ordering = ("session", "device_id", "data_type", "sequence_number")
        constraints = [
            models.UniqueConstraint(
                fields=("session", "device", "data_type", "sequence_number"),
                name="unique_block_per_stream_sequence",
            )
        ]

    def __str__(self) -> str:
        return (
            f"{self.session_id} / {self.device_id} / {self.data_type} — séq. {self.sequence_number}"
        )


class RawFile(UUIDModel):
    """Fichier consolidé par ``(device, data_type)`` à la fin de séance.

    Produit par la tâche Celery ``finalize_session_data`` : tous les blocs du
    flux sont relus depuis leurs segments et écrits dans UN fichier compact
    (``npz`` aujourd'hui, Parquet plus tard). La consolidation est idempotente
    (unique ``(session, device, data_type)`` ; re-finalisation = mise à jour).
    """

    class Format(models.TextChoices):
        NPZ = "npz", "NumPy .npz"
        PARQUET = "parquet", "Parquet"

    session = models.ForeignKey(
        "training_sessions.Session",
        verbose_name="séance",
        on_delete=models.CASCADE,
        related_name="raw_files",
    )
    device = models.ForeignKey(
        "devices.Device",
        verbose_name="capteur",
        on_delete=models.PROTECT,
        related_name="raw_files",
    )
    data_type = models.CharField("type de donnée", max_length=16)
    storage_path = models.CharField("clé de stockage (relative)", max_length=500)
    size_bytes = models.BigIntegerField("taille (octets)")
    checksum = models.CharField("checksum SHA-256 du fichier", max_length=64)
    n_samples = models.PositiveIntegerField(
        "nombre d'échantillons", help_text="Colonnes de la matrice consolidée (par canal)."
    )
    sample_rate = models.FloatField("fréquence d'échantillonnage (Hz)")
    format = models.CharField("format", max_length=16, choices=Format.choices)
    finalized_at = models.DateTimeField("finalisé le", null=True, blank=True)

    class Meta:
        verbose_name = "fichier brut consolidé"
        verbose_name_plural = "fichiers bruts consolidés"
        ordering = ("session", "device_id", "data_type")
        constraints = [
            models.UniqueConstraint(
                fields=("session", "device", "data_type"),
                name="unique_raw_file_per_stream",
            )
        ]

    def __str__(self) -> str:
        return f"{self.session_id} / {self.device_id} / {self.data_type} — {self.format}"


class IngestionStats(UUIDModel):
    """Compteurs d'ingestion par ``(session, device, data_type)``.

    Mis à jour de façon ATOMIQUE (expressions ``F()``) à chaque bloc accepté :
    - ``blocks_received`` : blocs nouveaux reçus (les doublons ne comptent pas) ;
    - ``last_sequence`` : plus grand numéro de séquence observé ;
    - ``declared_dropped_samples`` : somme des pertes DÉCLARÉES par le client
      (champ ``dropped_samples`` du protocole — jamais devinées côté serveur) ;
    - ``last_received_at`` : dernier bloc reçu.

    Les séquences manquantes ne sont PAS stockées ici : calculées à la lecture
    depuis ``DataBlock`` (cf. ``apps.measurements.services.missing_sequences``).
    """

    session = models.ForeignKey(
        "training_sessions.Session",
        verbose_name="séance",
        on_delete=models.CASCADE,
        related_name="ingestion_stats",
    )
    device = models.ForeignKey(
        "devices.Device",
        verbose_name="capteur",
        on_delete=models.PROTECT,
        related_name="ingestion_stats",
    )
    data_type = models.CharField("type de donnée", max_length=16)
    blocks_received = models.PositiveIntegerField("blocs reçus", default=0)
    last_sequence = models.BigIntegerField("dernière séquence", null=True, blank=True)
    declared_dropped_samples = models.PositiveIntegerField(
        "échantillons déclarés perdus", default=0
    )
    last_received_at = models.DateTimeField("dernier bloc reçu le", null=True, blank=True)

    class Meta:
        verbose_name = "statistiques d'ingestion"
        verbose_name_plural = "statistiques d'ingestion"
        ordering = ("session", "device_id", "data_type")
        constraints = [
            models.UniqueConstraint(
                fields=("session", "device", "data_type"),
                name="unique_ingestion_stats_per_stream",
            )
        ]

    def __str__(self) -> str:
        return f"{self.session_id} / {self.device_id} / {self.data_type} — {self.blocks_received} blocs"
