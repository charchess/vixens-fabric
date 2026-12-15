"""Pure reconciliation decisions; adapters perform all Kubernetes/OpenBao writes."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
from typing import Any

from .validation import EnrollmentProfile, EnrollmentRequest, ValidationError, validate_request


class Action(str, Enum):
    ISSUE = "issue"
    ROTATE = "rotate"
    NOOP = "noop"
    REVOKE = "revoke"
    DENY = "deny"


@dataclass(frozen=True)
class Plan:
    action: Action
    request: EnrollmentRequest | None
    reason: str


def _expires_at(secret: dict[str, Any]) -> datetime | None:
    raw = secret.get("metadata", {}).get("annotations", {}).get("enrollment.openbao.io/expires-at")
    if not isinstance(raw, str):
        return None
    try:
        value = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    return value.astimezone(timezone.utc)


def plan_reconciliation(configmap: dict[str, Any], secret: dict[str, Any] | None,
                       profiles: dict[str, EnrollmentProfile], now: datetime) -> Plan:
    """Return a side-effect-free decision for one protected request."""
    try:
        request = validate_request(configmap, profiles)
    except ValidationError as exc:
        return Plan(Action.DENY, None, str(exc))
    metadata = configmap.get("metadata", {})
    if metadata.get("deletionTimestamp"):
        return Plan(Action.REVOKE, request, "request is deleting")
    if secret is None:
        return Plan(Action.ISSUE, request, "managed secret is absent")
    secret_metadata = secret.get("metadata", {})
    labels = secret_metadata.get("labels", {})
    annotations = secret_metadata.get("annotations", {})
    if labels.get("enrollment.openbao.io/managed") != "true" or annotations.get("enrollment.openbao.io/request-uid") != metadata.get("uid"):
        return Plan(Action.DENY, request, "target secret is not owned by this request")
    if annotations.get("enrollment.openbao.io/rotation-generation") != str(request.rotation_generation):
        return Plan(Action.ROTATE, request, "requested rotation generation changed")
    expires_at = _expires_at(secret)
    profile = profiles[request.profile]
    if expires_at is None or (expires_at - now.astimezone(timezone.utc)).total_seconds() <= profile.rotate_before_seconds:
        return Plan(Action.ROTATE, request, "managed token is near expiry")
    return Plan(Action.NOOP, request, "managed secret is current")
