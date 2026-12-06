"""Tests WebSocket du consumer ``/ws/agent/`` (P19).

Même convention que ``apps/notifications/tests/test_ws.py`` : ``transaction=True``
(accès BDD via ``sync_to_async``) + factories construites SYNCHRONIQUEMENT.
"""

import asyncio
import json

import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.tests.factories import UserFactory
from apps.devices.tests.factories import DeviceFactory
from config.asgi import application


def access_token_for(user) -> str:
    return str(RefreshToken.for_user(user).access_token)


def _run(coro):
    return asyncio.run(coro)


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_connect_and_hello_and_register():
    user = UserFactory()
    device = DeviceFactory(owner=user)
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(application, f"/ws/agent/?token={token}")
        connected, _ = await communicator.connect()
        assert connected
        hello = json.loads(await communicator.receive_from())
        assert hello["type"] == "agent.hello"
        relay_id = hello["relay_id"]

        await communicator.send_to(
            text_data=json.dumps(
                {
                    "type": "agent.register",
                    "relay_label": "Test",
                    "devices": [{"device_id": str(device.pk), "identifier": "ble-1"}],
                }
            )
        )
        await communicator.send_to(text_data=json.dumps({"type": "ping"}))
        pong = json.loads(await communicator.receive_from())
        assert pong["type"] == "pong"

        from apps.agent.registry import get_registry

        registry = await sync_to_async(get_registry)()
        relay = await sync_to_async(registry.get_relay)(relay_id)
        assert relay.connected is True

        devices = await sync_to_async(lambda: list(get_registry().devices.values()))()
        assert [d.device_id for d in devices] == [str(device.pk)]

        await communicator.disconnect()

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_without_token_refused():
    UserFactory()

    async def _test():
        communicator = WebsocketCommunicator(application, "/ws/agent/?token=")
        connected, _ = await communicator.connect()
        assert not connected

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_status_registers_device_state():
    user = UserFactory()
    device = DeviceFactory(owner=user)
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(application, f"/ws/agent/?token={token}")
        connected, _ = await communicator.connect()
        assert connected
        await communicator.receive_from()  # hello

        await communicator.send_to(
            text_data=json.dumps(
                {
                    "type": "agent.status",
                    "devices": [
                        {"device_id": str(device.pk), "connected": True, "battery_level": 55}
                    ],
                    "session": {"session_id": "sid-1", "state": "recording"},
                }
            )
        )
        await communicator.send_to(text_data=json.dumps({"type": "ping"}))
        await communicator.receive_from()  # pong

        from apps.agent.registry import get_registry

        registry = await sync_to_async(get_registry)()
        st = await sync_to_async(registry.get_device)(str(device.pk))
        assert st is not None
        assert st.connected is True
        assert st.battery_level == 55
        assert st.session_id == "sid-1"

        await communicator.disconnect()

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_command_forwarded_via_group():
    user = UserFactory()
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(application, f"/ws/agent/?token={token}")
        connected, _ = await communicator.connect()
        assert connected
        hello = json.loads(await communicator.receive_from())
        relay_id = hello["relay_id"]

        # Le backend émet une commande dans le groupe agent-{relay_id}
        from channels.layers import get_channel_layer

        layer = get_channel_layer()
        await layer.group_send(
            f"agent-{relay_id}",
            {
                "type": "session.command",
                "payload": {"type": "session.start", "session_id": "sid-1", "device_id": "dev-1"},
            },
        )
        raw = await asyncio.wait_for(communicator.receive_from(), timeout=2.0)
        command = json.loads(raw)
        assert command["type"] == "session.start"
        assert command["session_id"] == "sid-1"

        await communicator.disconnect()

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_ack_resolves_pending():
    user = UserFactory()
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(application, f"/ws/agent/?token={token}")
        connected, _ = await communicator.connect()
        assert connected
        hello = json.loads(await communicator.receive_from())
        relay_id = hello["relay_id"]

        from apps.agent.registry import get_registry

        registry = await sync_to_async(get_registry)()
        await sync_to_async(registry.connect_relay)(relay_id, user.pk, "Test", "ch-x")
        pending = await sync_to_async(registry.register_pending_ack)(
            relay_id, "sid-1", "session.start"
        )

        await communicator.send_to(
            text_data=json.dumps(
                {
                    "type": "agent.ack",
                    "event": "session.start",
                    "session_id": "sid-1",
                    "pending_blocks": 3,
                }
            )
        )
        # Attendre que le consumer ait traité l'ack (il ne répond jamais).
        for _ in range(200):
            if pending.event_obj.is_set():
                break
            await asyncio.sleep(0.01)
        assert pending.event_obj.is_set()
        assert pending.payload["pending_blocks"] == 3
        ok, payload = pending.wait(0.0)
        assert ok is True
        assert payload["pending_blocks"] == 3

        await communicator.disconnect()

    _run(_test())


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_disconnect_marks_devices_offline():
    user = UserFactory()
    device = DeviceFactory(owner=user)
    token = access_token_for(user)

    async def _test():
        communicator = WebsocketCommunicator(application, f"/ws/agent/?token={token}")
        connected, _ = await communicator.connect()
        assert connected
        hello = json.loads(await communicator.receive_from())

        # Freshen registry state
        from apps.agent.registry import get_registry

        registry = await sync_to_async(get_registry)()
        await sync_to_async(registry.register_devices)(
            hello["relay_id"], [{"device_id": str(device.pk)}]
        )
        await sync_to_async(registry.update_status)(
            hello["relay_id"], [{"device_id": str(device.pk), "connected": True}], None
        )

        await communicator.disconnect()

        await asyncio.sleep(0.1)
        st = await sync_to_async(registry.get_device)(str(device.pk))
        assert st.connected is False
        assert st.last_status_at is None

    _run(_test())
