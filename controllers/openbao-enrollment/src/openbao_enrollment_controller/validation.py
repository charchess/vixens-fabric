"""Pure validation for token-free enrollment requests.

The Kubernetes adapter must compare request fields to controller-only profiles before
any OpenBao or Secret API call. A ConfigMap is not evidence of its creator.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
import re
from typing import Any

_NAME = re.compile(r"^[a-z0-9]([-a-z0-9]*[a-z0-9])?$")
_REQUIRED = {"apiVersion", "kind", "profile", "target", "rotation"}
_TARGET_REQUIRED = {"serviceAccountName", "secretName"}
_ROTATION_REQUIRED = {"generation"}


class ValidationError(ValueError):
    """A permanent request/configuration validation failure."""


@dataclass(frozen=True)
class EnrollmentProfile:
    name: str
    request_namespace: str
    request_name: str
    service_account_name: str
    secret_name: str
    token_role: str
    token_ttl_seconds: int
    rotate_before_seconds: int

    def __post_init__(self) -> None:
        for value in (self.name, self.request_namespace, self.request_name,
                      self.service_account_name, self.secret_name, self.token_role):
            if not _NAME.fullmatch(value):
                raise ValidationError("profile contains an invalid Kubernetes-style name")
        if not 1 <= self.token_ttl_seconds <= 3600:
            raise ValidationError("token TTL must be between 1 and 3600 seconds")
        if not 0 <= self.rotate_before_seconds < self.token_ttl_seconds:
            raise ValidationError("rotation window must be smaller than token TTL")


@dataclass(frozen=True)
class EnrollmentRequest:
    profile: str
    namespace: str
    name: str
    service_account_name: str
    secret_name: str
    rotation_generation: int


def _object(value: Any, expected: set[str], required: set[str], label: str) -> dict[str, Any]:
    if not isinstance(value, dict) or set(value) != expected or not required.issubset(value):
        raise ValidationError(f"{label} schema is invalid")
    return value


def validate_request(configmap: dict[str, Any], profiles: dict[str, EnrollmentProfile]) -> EnrollmentRequest:
    metadata = configmap.get("metadata")
    if not isinstance(metadata, dict):
        raise ValidationError("metadata is required")
    namespace, name = metadata.get("namespace"), metadata.get("name")
    if not isinstance(namespace, str) or not isinstance(name, str):
        raise ValidationError("request namespace and name are required")
    labels = metadata.get("labels", {})
    if labels.get("enrollment.openbao.io/request") != "true" or labels.get("enrollment.openbao.io/version") != "v1":
        raise ValidationError("request labels are invalid")
    raw = configmap.get("data", {}).get("request.json")
    if not isinstance(raw, str):
        raise ValidationError("data.request.json is required")
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValidationError("request JSON is invalid") from exc
    payload = _object(payload, _REQUIRED, _REQUIRED, "request")
    if payload["apiVersion"] != "enrollment.openbao.io/v1" or payload["kind"] != "OpenBaoEnrollmentRequest":
        raise ValidationError("request API version or kind is invalid")
    profile_name = payload["profile"]
    if not isinstance(profile_name, str) or profile_name not in profiles:
        raise ValidationError("profile is not allowed")
    target = _object(payload["target"], _TARGET_REQUIRED, _TARGET_REQUIRED, "target")
    rotation = _object(payload["rotation"], _ROTATION_REQUIRED, _ROTATION_REQUIRED, "rotation")
    generation = rotation["generation"]
    if not isinstance(generation, int) or isinstance(generation, bool) or not 1 <= generation <= 2_147_483_647:
        raise ValidationError("rotation generation is invalid")
    profile = profiles[profile_name]
    if (namespace, name, target["serviceAccountName"], target["secretName"]) != (
        profile.request_namespace, profile.request_name, profile.service_account_name, profile.secret_name
    ):
        raise ValidationError("request does not match the protected profile")
    return EnrollmentRequest(profile_name, namespace, name, target["serviceAccountName"], target["secretName"], generation)
