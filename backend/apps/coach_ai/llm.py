"""Client LLM OpenAI-compatible (httpx) — échelle de compatibilité + fixture.

Un seul fournisseur : le LLM local de l'instance (``AI_COACH_*``). Le client :

- poste ``chat/completions`` avec ``temperature`` configurable (défaut 0) ;
- exige une sortie JSON via ``response_format`` avec **échelle de
  compatibilité** : ``json_schema`` → ``json_object`` → aucun. Les serveurs
  locaux ne supportent pas tous le même sous-ensemble : un 4xx sur la requête
  fait descendre l'échelle d'un cran (une passe par cran, jamais de boucle) ;
  les erreurs transitoires (429/5xx/transport) sont reprises UNE fois ;
- mode ``fixture`` : réponses déterministes par kind (démo + tests sans
  LLM — motif « fixture provider » d'OpenGym), jamais en production.

``extract_json`` tolère les trois sorties réalistes d'un modèle : JSON brut,
bloc ```` ```json ```` fenced, ou objet équilibré noyé dans du texte.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

import httpx

from apps.coach_ai.config import CoachAiConfig
from apps.coach_ai.errors import CoachAiError

#: Statuts transitoires : une reprise immédiate est autorisée.
_RETRYABLE_STATUS = {429, 500, 502, 503, 504}

#: Statuts « requête invalide » : l'échelle de compatibilité descend d'un cran.
_FORMAT_REJECTED = {400, 404, 415, 422}

_FENCE = re.compile(r"```(?:json)?\s*\n(.*?)```", re.DOTALL)


class LLMError(CoachAiError):
    """Erreur d'appel LLM (code stable : ``ai_*``)."""


class _Retryable(Exception):
    """Statut transitoire (429/5xx) : relance une fois."""

    def __init__(self, status_code: int, detail: str = ""):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class _FormatRejected(Exception):
    """4xx sur la requête : descendre l'échelle de compatibilité."""

    def __init__(self, status_code: int, detail: str = ""):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass
class LLMResult:
    """Réponse brute normalisée d'un appel chat."""

    content: str
    finish_reason: str
    model: str = ""
    usage: dict = field(default_factory=dict)


def extract_json(text: str) -> dict:
    """Extrait le premier objet JSON d'une réponse modèle.

    Trois formes tolérées : JSON brut, bloc ```` ```json ```` fenced, ou objet
    équilibré noyé dans du texte (chaînes et échappements gérés). Lève
    ``ValueError`` si rien d'exploitable.
    """
    stripped = (text or "").strip()
    if not stripped:
        raise ValueError("réponse vide")
    # 1. JSON brut.
    try:
        parsed = json.loads(stripped)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    # 2. Bloc fenced.
    match = _FENCE.search(stripped)
    if match:
        try:
            parsed = json.loads(match.group(1))
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass
    # 3. Premier objet équilibré.
    start = stripped.find("{")
    if start != -1:
        depth = 0
        in_string = False
        escaped = False
        for index in range(start, len(stripped)):
            char = stripped[index]
            if in_string:
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == '"':
                    in_string = False
                continue
            if char == '"':
                in_string = True
            elif char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    try:
                        parsed = json.loads(stripped[start : index + 1])
                        if isinstance(parsed, dict):
                            return parsed
                    except json.JSONDecodeError:
                        break
    raise ValueError("aucun objet JSON exploitable dans la réponse")


# --- Mode fixture ----------------------------------------------------------------------


def fixture_response(kind: str, payload: dict) -> str:
    """Réponse déterministe par kind (mode ``AI_COACH_FIXTURE``).

    Doit passer les validateurs : les ids d'exercices viennent de la tranche
    du payload ; une ``review`` sans changement est valide (rien à justifier) ;
    ``select`` renvoie des indices espacés de l'index (≥ 5 si possible).
    """
    if kind == "ask":
        return json.dumps(
            {
                "coach_contract": 1,
                "answer": (
                    "Réponse de démonstration (mode fixture) : le Coach IA est "
                    "configuré mais aucun modèle réel n'est interrogé. Les "
                    "données du payload sont bien reçues et structurées."
                ),
                "follow_ups": [
                    "Quels muscles ai-je le plus sollicités ?",
                    "Comment évolue ma régularité d'entraînement ?",
                ],
            },
            ensure_ascii=False,
        )
    if kind == "debrief":
        return json.dumps(
            {
                "coach_contract": 1,
                "score": 6,
                "summary": (
                    "Débrief de démonstration (mode fixture) : la séance est "
                    "réceptionnée ; aucun modèle réel n'est interrogé."
                ),
                "highlights": ["Séance terminée et analysée."],
                "watch_items": ["Vérifiez la suffisance des insights avant conclusion."],
                "next_time": ["Conservez une charge comparable."],
            },
            ensure_ascii=False,
        )
    if kind in ("plan", "refine"):
        items = (payload.get("exercises") or {}).get("items") or []
        picked = items[:2]
        routines = []
        if picked:
            routines.append(
                {
                    "name": "Séance A (fixture)",
                    "why": "Programme de démonstration : exercices de la tranche autorisée.",
                    "exercises": [
                        {
                            "exercise_id": item["id"],
                            "sets": 3,
                            "reps": 10,
                            "rest_seconds": 90,
                            "why": "Exercice principal de la tranche fournie (fixture).",
                        }
                        for item in picked
                    ],
                }
            )
        return json.dumps(
            {
                "coach_contract": 1,
                "name": "Programme de démonstration",
                "summary": (
                    "Plan de démonstration (mode fixture) : structure valide, "
                    "aucun modèle réel n'est interrogé."
                ),
                "routines": routines,
                "week_template": [
                    {"day": "monday", "routine": "Séance A (fixture)", "focus": "Plein corps"},
                    {"day": "wednesday", "routine": None, "focus": "Repos"},
                    {"day": "friday", "routine": "Séance A (fixture)", "focus": "Plein corps"},
                ],
                "progression": {
                    "policy": "Fixture : charges stables.",
                    "why": "Aucune donnée réelle exploitée en mode fixture.",
                },
            },
            ensure_ascii=False,
        )
    if kind == "select":
        count = int((payload.get("exercises") or {}).get("count") or 0)
        if count <= 0:
            selected: list[int] = []
        else:
            step = max(1, count // 30)
            selected = list(range(0, count, step))[:30]
            if len(selected) < 5:
                selected = list(range(min(count, 5)))
        return json.dumps({"coach_contract": 1, "selected": selected}, ensure_ascii=False)
    if kind == "review":
        return json.dumps(
            {
                "coach_contract": 1,
                "summary": (
                    "Revue de démonstration (mode fixture) : aucun changement "
                    "proposé, aucun modèle réel n'est interrogé."
                ),
                "changes": [],
            },
            ensure_ascii=False,
        )
    raise CoachAiError("invalid_input", f"Kind fixture inconnu : {kind}")


# --- Client HTTP -----------------------------------------------------------------------


class OpenAICompatClient:
    """Client ``chat/completions`` OpenAI-compatible (LLM local)."""

    def __init__(self, config: CoachAiConfig, *, transport: httpx.BaseTransport | None = None):
        self._config = config
        self._transport = transport

    def _url(self) -> str:
        return self._config.base_url.rstrip("/") + "/chat/completions"

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self._config.api_key:
            headers["Authorization"] = f"Bearer {self._config.api_key}"
        return headers

    def _post(self, body: dict) -> httpx.Response:
        """POST unique (la reprise transitoire est gérée par l'appelant)."""
        try:
            with httpx.Client(
                timeout=httpx.Timeout(self._config.timeout_seconds),
                transport=self._transport,
            ) as client:
                return client.post(self._url(), json=body, headers=self._headers())
        except httpx.TimeoutException as exc:
            raise LLMError(
                "ai_timeout", "Le modèle n'a pas répondu dans le délai imparti."
            ) from exc
        except httpx.HTTPError as exc:
            raise LLMError(
                "ai_upstream_unavailable", "Le service IA est momentanément injoignable."
            ) from exc

    @staticmethod
    def _classify(response: httpx.Response) -> LLMResult | Exception:
        """Classe une réponse HTTP : résultat, erreur transitoire ou refus de format."""
        if response.status_code in _RETRYABLE_STATUS:
            return _Retryable(response.status_code)
        if response.status_code >= 400:
            detail = ""
            try:
                detail = str(response.json().get("error", {}).get("message", ""))
            except (ValueError, AttributeError, KeyError):
                detail = response.text[:200]
            if response.status_code in _FORMAT_REJECTED:
                return _FormatRejected(response.status_code, detail)
            return LLMError(
                "ai_upstream_unavailable",
                f"Le service IA a répondu {response.status_code}. {detail}".strip(),
            )
        try:
            data = response.json()
            choice = data["choices"][0]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise LLMError(
                "ai_upstream_unavailable", "Réponse IA malformed (choices absents)."
            ) from exc
        message = choice.get("message") or {}
        return LLMResult(
            content=message.get("content") or "",
            finish_reason=choice.get("finish_reason") or "",
            model=data.get("model") or "",
            usage=data.get("usage") or {},
        )

    def _attempt(self, body: dict) -> LLMResult:
        """Tente l'appel ; les statuts transitoires sont repris UNE fois."""
        for attempt in range(2):
            classified = self._classify(self._post(body))
            if isinstance(classified, LLMResult):
                return classified
            if isinstance(classified, _Retryable):
                if attempt == 0:
                    continue
                raise LLMError(
                    "ai_upstream_unavailable",
                    f"Le service IA est momentanément injoignable ({classified.status_code}).",
                )
            raise classified  # _FormatRejected ou LLMError dure.
        raise LLMError("ai_upstream_unavailable", "Le service IA est injoignable.")

    def chat(
        self,
        *,
        messages: list[dict],
        schema: dict,
        schema_name: str,
        kind: str,
        payload: dict | None = None,
    ) -> LLMResult:
        """Appel chat avec exigence JSON + échelle de compatibilité.

        Échelle : ``json_schema`` → ``json_object`` → aucun. Un 4xx fait
        descendre d'un cran (une passe par cran) ; une erreur dure (timeout,
        401, 5xx après reprise) remonte immédiatement.

        Args:
            messages: conversation (system/user/repair — voir ``prompting``).
            schema: schéma JSON de sortie du kind.
            schema_name: nom du schéma (``json_schema`` strict).
            kind: kind de travail — utilisé par le mode fixture.
            payload: payload construit — utilisé par le mode fixture.
        """
        if self._config.fixture:
            return LLMResult(
                content=fixture_response(kind, payload or {}),
                finish_reason="stop",
                model="fixture",
                usage={},
            )
        if not self._config.configured:
            raise LLMError("ai_not_configured", "Le Coach IA n'est pas configuré.")

        base_body = {
            "model": self._config.model,
            "messages": messages,
            "temperature": self._config.temperature,
            "max_tokens": self._config.max_output_tokens,
            "stream": False,
        }
        formats: list[tuple[str, dict | None]] = [
            (
                "json_schema",
                {
                    "type": "json_schema",
                    "json_schema": {
                        "name": schema_name,
                        "schema": schema,
                        "strict": True,
                    },
                },
            ),
            ("json_object", {"type": "json_object"}),
            ("none", None),
        ]
        last_error: LLMError | None = None
        for name, response_format in formats:
            body = dict(base_body)
            if response_format is not None:
                body["response_format"] = response_format
            try:
                result = self._attempt(body)
            except _FormatRejected as exc:
                last_error = LLMError(
                    "ai_upstream_unavailable",
                    f"Le service IA refuse response_format={name} ({exc.status_code}).",
                )
                continue
            if result.finish_reason == "length":
                raise LLMError(
                    "ai_truncated",
                    "La réponse du modèle a été coupée (plafond de tokens atteint).",
                )
            return result
        raise last_error or LLMError(
            "ai_upstream_unavailable", "Le service IA n'a pas produit de réponse valide."
        )
