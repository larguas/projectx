"""Tests WebSocket de la feature 10 (WS /ws/notifications/ + /ws/sessions/<id>/).

L'accès BDD des consumers passe par ``sync_to_async`` dans un thread séparé :
la transaction de test n'y serait pas visible, d'où ``transaction=True`` —
même convention que ``test_services_transitions.py``. Les factories sont
construits SYNCHRONIQUEMENT avant l'entrée en async.
"""

import asyncio
import json

import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from rest_framework_simplejwt.tokens import RefreshToken

from config.asgi import application
from apps.accounts.tests.factories import UserFactory
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.notifications.services import emit_session_event, notify_session_audience
from apps.sessions.tests.factories import SessionFactory


def access_token_for(user) -> str:
    return str(RefreshToken.for_user(user).access_token)


def _run(coro):
    return asyncio.run(coro)


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_notifications_ws_connect_and_heartbeat():
    user = UserFactory()
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(
            application, f"/ws/notifications/?token={token}"
        )
        connected, _ = await communicator.connect()
        assert connected
        await communicator.send_to(text_data=json.dumps({"type": "ping"}))
        raw = await communicator.receive_from()
        pong = json.loads(raw)
        assert pong["type"] == "pong"
        await communicator.disconnect()

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_notifications_ws_without_token_refused():
    UserFactory()

    async def _test():
        communicator = WebsocketCommunicator(application, "/ws/notifications/?token=")
        connected, _ = await communicator.connect()
        assert not connected

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_session_ws_connect_and_status_event():
    user = UserFactory()
    profile = AthleteProfileFactory(user=user)
    session = SessionFactory(athlete=profile)
    session_pk = str(session.pk)
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(
            application, f"/ws/sessions/{session_pk}/?token={token}"
        )
        connected, _ = await communicator.connect()
        assert connected
        # L'émission appelle async_to_sync : l'appeler depuis l'async via sync_to_async.
        await sync_to_async(emit_session_event)(
            session_pk,
            "session.status_changed",
            {"previous_status": "created", "status": "recording"},
        )
        raw = await communicator.receive_from()
        message = json.loads(raw)
        assert message["type"] == "session.status_changed"
        assert message["session_id"] == session_pk
        assert message["status"] == "recording"
        await communicator.disconnect()

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_session_ws_denied_for_inaccessible_session():
    owner = UserFactory()
    intruder = UserFactory()
    profile = AthleteProfileFactory(user=owner)
    session = SessionFactory(athlete=profile)
    session_pk = str(session.pk)
    token = access_token_for(intruder)

    async def _test():
        communicator = WebsocketCommunicator(
            application, f"/ws/sessions/{session_pk}/?token={token}"
        )
        connected, _ = await communicator.connect()
        assert not connected

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_notification_created_event_delivered_to_room():
    user = UserFactory()
    profile = AthleteProfileFactory(user=user)
    session = SessionFactory(athlete=profile)
    session_pk = str(session.pk)
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(
            application, f"/ws/notifications/?token={token}"
        )
        connected, _ = await communicator.connect()
        assert connected
        session_obj = await sync_to_async(_session_by_id)(session_pk)
        await sync_to_async(notify_session_audience)(
            session_obj, type="analysis", title="Test notification", message="hi"
        )
        raw = await communicator.receive_from()
        message = json.loads(raw)
        assert message["type"] == "notification.created"
        assert message["notification"]["title"] == "Test notification"
        await communicator.disconnect()

    _run(_test())


def _session_by_id(session_pk):
    from apps.sessions.models import Session

    return Session.objects.select_related("athlete").get(pk=session_pk)
