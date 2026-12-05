"""Agent WS (relay → backend) : présence des capteurs et commandes.

Le relay (desktop) initie une WebSocket ``/ws/agent/?token=<access_token>``.
Il envoie ``agent.register`` (capteurs connus) puis ``agent.status``
(battement périodique) ; le backend répond ``agent.hello`` et reçoit
``agent.ack``. Les commandes ``session.start|pause|resume|stop`` sont envoyées
par le backend au relay via la ``channel_layer`` (group ``agent-{relay_id}``).

La présence est centralisée dans ``registry`` (mémoire du processus) : jamais
d'état de « connecté » déduit de ``last_seen_at`` — seuls les battements du
relay font foi.
"""
