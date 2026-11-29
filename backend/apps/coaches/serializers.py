"""Sérialiseurs de la feature 03 (app ``coaches``).

Le profil coach est une identité professionnelle : l'annuaire
(``GET /api/v1/coaches/``) le rend consultable par tout utilisateur
authentifié afin qu'un sportif puisse choisir à qui accorder l'accès. L'email
n'est jamais exposé (donnée personnelle).
"""

from rest_framework import serializers

from apps.coaches.models import CoachProfile


class CoachProfileSerializer(serializers.ModelSerializer):
    """Profil coach (annuaire + détail).

    ``is_owner`` indique si le profil appartient à l'utilisateur de la
    requête : c'est ce qui permet au frontend de repérer « soi » dans
    l'annuaire sans stocker d'identifiant localement.
    """

    is_owner = serializers.SerializerMethodField()
    photo = serializers.SerializerMethodField()

    class Meta:
        model = CoachProfile
        fields = ("id", "organization_name", "bio", "photo", "created_at", "updated_at", "is_owner")
        read_only_fields = ("id", "created_at", "updated_at", "photo")

    def get_is_owner(self, obj) -> bool:
        """Vrai si ce profil appartient à l'utilisateur de la requête."""
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return bool(user is not None and user.is_authenticated and obj.user_id == user.pk)

    def get_photo(self, obj) -> str | None:
        """URL de la photo de profil du compte owner servie sous ``/media/``.

        Comme le ``display_name`` côté sportif, la photo est une identité
        professionnelle (organisation + bio) visible par tout utilisateur
        authentifié — aucune donnée personnelle n'y est attachée.
        """
        user = obj.user
        if not user or not user.photo:
            return None
        return f"/media/{str(user.photo.name).lstrip('/')}"


class CreateCoachSerializer(serializers.Serializer):
    """Création à la demande du profil coach de l'utilisateur connecté."""

    organization_name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    bio = serializers.CharField(required=False, allow_blank=True)
