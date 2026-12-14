"""Protection des données seedées de la base de tests partagée (``--reuse-db``).

Les migrations de données seedées (devices, exercises, setups) peuplent la base
de tests une seule fois, à sa création. Les tests marqués ``django_db(transaction=True)``
tournent dans un vrai ``TransactionTestCase`` : Django *flush* l'intégralité de la
base au teardown, ce qui efface ces données seedées et casse tous les tests
non-transactionnels suivants de la session (ils s'appuient sur les catalogues
globaux — exercices, modèles de capteurs, guides de pose).

Après chaque test transactionnel, on restaure donc l'état seedé de la base. Le
flush se fait dans un finaliseur de fixture, après lequel pytest-django a
re-bloqué l'accès à la base : le hook wrapper sur ``pytest_runtest_teardown``
est exécuté *après* tous les finaliseurs, et on y réactive temporairement
l'accès réel via l'instance globale de ``DjangoDbBlocker`` (seule elle détient
la référence à l'implémentation réelle de ``ensure_connection``, capturée avant
le premier blocage).

La restauration préfère la désérialisation du snapshot
``_test_serialized_contents`` (pris par Django à la création de la base de
tests) : elle préserve les identifiants des lignes seedées, ce que le ré-apply
des migrations ne fait pas (nouveaux UUID). C'est INDISPENSABLE aux tests
``serialized_rollback=True`` : leur phase de setup désérialise le même snapshot,
et une ligne seedée au PK d'origine se met à jour silencieusement — alors qu'un
PK différent violerait l'unicité ``(manufacturer, name)``. Le ré-apply des
migrations reste en secours si le snapshot est indisponible.

Avec ``--reuse-db``, une session interrompue (Ctrl-C, crash, OOM kill) peut
laisser la base flushée SANS que la restauration post-test ait eu lieu. Chaque
session suivante reserialise alors cet état cassé dans
``_test_serialized_contents`` (Django le capture à chaque ``setup_databases``,
même en réutilisation), et la restauration comme les setups
``serialized_rollback=True`` le perpétuent indéfiniment — le secours par
migrations ne se déclenche jamais, car le snapshot est non vide. La fixture de
session ``_heal_seeded_test_db`` détecte donc ce cas au démarrage et ré-apply
les migrations idempotentes + rafraîchit le snapshot en mémoire.
"""

import contextlib
from collections.abc import Iterator

import pytest

#: Migrations de données seedées, idempotentes (``get_or_create``). Toute
#: migration de données ajoutée plus tard doit figurer ici.
_SEED_MIGRATIONS: tuple[tuple[str, str], ...] = (
    ("devices", "0002_seed_prototype_v1"),
    ("devices", "0003_seed_imu_model"),
    ("devices", "0004_seed_myoware_2_0"),
    ("devices", "0005_myoware_2_0_rate_331"),
    ("devices", "0006_device_model_temporary"),
    ("devices", "0008_seed_myox"),
    ("exercises", "0003_seed_library_v1"),
    ("exercises", "0004_seed_cycling_exercises"),
    ("exercises", "0006_seed_exercise_image_library"),
    ("exercises", "0007_replace_library_images_with_repdb"),
    ("exercises", "0008_expand_library_manifest"),
    ("setups", "0003_seed_placement_guides"),
    ("subscriptions", "0002_seed_plans"),
)

#: Lignes seedées attendues au minimum par table (le ré-apply est idempotent :
#: un faux positif se contente de ré-appliquer et de rafraîchir le snapshot).
_SEED_TABLES: tuple[tuple[str, int], ...] = (
    ("devices_devicemodel", 4),  # prototype_v1 + imu_v1 + MyoWare 2.0 + MyoX
    ("exercises_musclegroup", 10),
    ("setups_placementguide", 15),
    ("exercises_exercise", 18),  # 15 (migration 0003) + 3 cyclisme (migration 0004)
    ("exercises_exerciseimagelibrary", 1231),
    ("subscriptions_plan", 3),  # essential + athlete + coach
)


def _seed_state_ok() -> bool:
    """Vrai si les lignes seedées sont présentes dans la base courante."""
    from django.db import connection

    with connection.cursor() as cursor:
        for table, minimum in _SEED_TABLES:
            cursor.execute(f'SELECT count(*) FROM "{table}"')
            if (cursor.fetchone()[0] or 0) < minimum:
                return False
    return True


def _global_db_blocker(config):
    """L'instance globale de ``DjangoDbBlocker``, ou ``None`` si non configurée."""
    from pytest_django.plugin import DjangoDbBlocker, blocking_manager_key

    if blocking_manager_key not in config.stash:
        return None
    blocker = config.stash[blocking_manager_key]
    assert isinstance(blocker, DjangoDbBlocker)
    return blocker


@contextlib.contextmanager
def _unblocked_db(config) -> Iterator[None]:
    """Restaure temporairement l'accès réel à la base en dehors d'un test."""
    blocker = _global_db_blocker(config)
    if blocker is None:  # Django non configuré : rien à faire.
        yield
        return
    with blocker.unblock():
        yield


def _reapply_seed_migrations() -> None:
    """Ré-exécute les migrations de seed (``_SEED_MIGRATIONS``) en base de tests."""
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    # Sans effacer l'entrée ``django_migrations``, le migrateur considérerait
    # les migrations comme déjà appliquées et ne les ré-exécuterait pas.
    with connection.cursor() as cursor:
        for app_label, name in _SEED_MIGRATIONS:
            cursor.execute(
                "DELETE FROM django_migrations WHERE app = %s AND name = %s",
                [app_label, name],
            )

    executor = MigrationExecutor(connection)
    for app_label, name in _SEED_MIGRATIONS:
        key = (app_label, name)
        state = executor.loader.project_state(key, at_end=False)
        migration = executor.loader.graph.nodes[key]
        executor.apply_migration(state, migration)


def _restore_seeded_state() -> None:
    """Restaure l'état seedé de la base après le flush d'un test transactionnel.

    Préfère la désérialisation du snapshot ``_test_serialized_contents`` (PKs
    d'origine préservés — cf. docstring du module) ; en secours, ré-apply des
    migrations de seed idempotentes.
    """
    from django.db import connection

    contents = getattr(connection, "_test_serialized_contents", None)
    if contents:
        connection.creation.deserialize_db_from_string(contents)
        return
    _reapply_seed_migrations()


def _is_transactional_db_test(item) -> bool:
    """Vrai si le test tourne dans un ``TransactionTestCase`` (flush au teardown)."""
    from pytest_django.fixtures import validate_django_db

    marker = item.get_closest_marker("django_db")
    if marker is None:
        return False
    transaction, reset_sequences, _databases, _serialized_rollback, _available_apps = (
        validate_django_db(marker)
    )
    # ``reset_sequences`` impose aussi un TransactionTestCase → flush au teardown.
    return bool(transaction or reset_sequences)


@pytest.hookimpl(wrapper=True)
def pytest_runtest_teardown(item, nextitem):  # noqa: ARG001
    """Restaure l'état seedé après chaque test qui a flushé la base (transactionnel)."""
    try:
        yield
    finally:
        if _is_transactional_db_test(item):
            with _unblocked_db(item.config):
                _restore_seeded_state()


@pytest.fixture(scope="session", autouse=True)
def _heal_seeded_test_db(request: pytest.FixtureRequest, django_db_setup: None) -> None:
    """Garantit que les données seedées existent en base de tests au démarrage.

    Soigne l'état cassé décrit dans le docstring du module (session précédente
    interrompue après un flush transactionnel). Le ré-apply des migrations est
    idempotent, puis le snapshot ``_test_serialized_contents`` est rafraîchi pour
    que la restauration post-flush et les setups ``serialized_rollback=True``
    désérialisent un état cohérent (mêmes PKs) pendant toute la session.
    """
    from django.db import connection

    # Sans test ``django_db`` dans la session, ``setup_databases`` ne touche pas
    # l'alias par défaut : NAME pointe encore sur la base de dev — on ne fait rien.
    if not connection.settings_dict["NAME"].startswith("test_"):
        return
    with _unblocked_db(request.config):
        if _seed_state_ok():
            return
        _reapply_seed_migrations()
        connection._test_serialized_contents = connection.creation.serialize_db_to_string()
