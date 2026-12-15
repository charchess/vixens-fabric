"""Fail-closed startup entrypoint; reconciliation adapter is intentionally not enabled yet."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from .validation import EnrollmentProfile, ValidationError


def load_profiles(path: Path) -> dict[str, EnrollmentProfile]:
    data = json.loads(path.read_text(encoding="utf-8"))
    profiles = data.get("profiles") if isinstance(data, dict) else None
    if not isinstance(profiles, dict) or not profiles:
        raise ValidationError("controller configuration requires profiles")
    result: dict[str, EnrollmentProfile] = {}
    roles: set[str] = set()
    for name, value in profiles.items():
        if not isinstance(value, dict):
            raise ValidationError("profile configuration is invalid")
        profile = EnrollmentProfile(name=name, **value)
        if profile.token_role in roles:
            raise ValidationError("token roles must be dedicated to one profile")
        roles.add(profile.token_role)
        result[name] = profile
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="OpenBao enrollment controller core")
    parser.add_argument("--check-config", type=Path, required=True)
    args = parser.parse_args()
    load_profiles(args.check_config)
    print("configuration valid")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
