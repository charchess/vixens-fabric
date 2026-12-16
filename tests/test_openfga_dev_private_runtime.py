#!/usr/bin/env python3
"""Contract for the private OpenFGA runtime in the Fabric dev root."""
from __future__ import annotations

import pathlib
import subprocess
import unittest

import yaml

ROOT = pathlib.Path(__file__).resolve().parents[1]
OVERLAY = ROOT / "apps/60-services/txo-fabric/overlays/dev"


def render(path: pathlib.Path) -> list[dict]:
    raw = subprocess.check_output(["kustomize", "build", str(path)], text=True)
    return [item for item in yaml.safe_load_all(raw) if item]


class OpenFgaDevRuntimeContract(unittest.TestCase):
    def test_private_runtime_is_rendered_without_data_plane_duplication(self) -> None:
        docs = render(OVERLAY)
        by_id = {(x["kind"], x.get("metadata", {}).get("namespace"), x["metadata"]["name"]): x for x in docs}
        deployment = by_id[("Deployment", "txo-fabric-system", "txo-fabric-openfga")]
        service = by_id[("Service", "txo-fabric-system", "txo-fabric-openfga")]
        secret = by_id[("ExternalSecret", "txo-fabric-system", "txo-openfga-runtime-credentials")]
        policy = by_id[("NetworkPolicy", "txo-fabric-system", "txo-fabric-openfga")]

        self.assertEqual(service["spec"]["type"], "ClusterIP")
        self.assertEqual(deployment["spec"]["replicas"], 1)
        env = {entry["name"]: entry for entry in deployment["spec"]["template"]["spec"]["containers"][0]["env"]}
        self.assertEqual(env["OPENFGA_DATASTORE_URI"]["value"], "postgres://postgresql-shared-rw.databases.svc.cluster.local:5432/txo_fabric_openfga?sslmode=require")
        self.assertEqual(env["OPENFGA_AUTHN_METHOD"]["value"], "preshared")
        self.assertFalse(deployment["spec"]["template"]["spec"]["automountServiceAccountToken"])
        self.assertEqual(secret["spec"]["target"]["name"], "txo-openfga-runtime")
        refs = {item["remoteRef"]["property"]: item["remoteRef"]["key"] for item in secret["spec"]["data"]}
        self.assertEqual(set(refs), {"username", "password", "presharedKeys"})
        self.assertEqual(set(refs.values()), {"vixens/dev/apps/60-services/txo-fabric/openfga"})
        self.assertIn("Ingress", policy["spec"]["policyTypes"])
        self.assertIn("Egress", policy["spec"]["policyTypes"])
        self.assertFalse(any(x["kind"] in {"Database", "DatabaseRole"} and "openfga" in x["metadata"]["name"] for x in docs))
        self.assertFalse(any("vixens/prod/" in str(x) for x in docs))


if __name__ == "__main__":
    unittest.main()
