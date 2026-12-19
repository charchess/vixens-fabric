from __future__ import annotations

import json
from pathlib import Path
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = ROOT / "apps/60-services/txo-fabric/contracts/fabric-cell-t0-contract.json"


def load_yaml(path: Path) -> dict:
    return yaml.safe_load(path.read_text(encoding="utf-8"))


class FabricCellT0ContractTest(unittest.TestCase):
    def test_contract_is_cell_ready_and_denies_human_admission(self) -> None:
        contract = json.loads(CONTRACT.read_text(encoding="utf-8"))
        self.assertEqual(contract, {
            "schemaVersion": 1,
            "status": "CellContractReady",
            "scope": "T0/T0.5",
            "humanAdmission": "denied",
            "identityBindings": [],
            "selectedApplications": ["txo-fabric", "txo-fabric-openfga-database"],
        })

    def test_dev_root_has_unique_fabric_applications_and_no_v2_selection(self) -> None:
        root = load_yaml(ROOT / "argocd/overlays/dev/kustomization.yaml")
        self.assertEqual(root["resources"], ["apps/txo-fabric.yaml", "apps/txo-fabric-openfga-database.yaml"])
        applications = [
            load_yaml(ROOT / "argocd/overlays/dev" / resource)
            for resource in root["resources"]
        ]
        self.assertEqual([item["metadata"]["name"] for item in applications], ["txo-fabric", "txo-fabric-openfga-database"])
        self.assertEqual(sum(item["metadata"]["name"] == "txo-fabric" for item in applications), 1)
        for item in applications:
            source = item["spec"]["source"]
            self.assertEqual(source["repoURL"], "https://github.com/charchess/vixens-fabric.git")
            self.assertEqual(source["targetRevision"], "main")
            self.assertNotIn("v2", source["path"].lower())

    def test_database_provider_store_external_secret_consumer_contract_is_present(self) -> None:
        database = list(yaml.safe_load_all((ROOT / "apps/60-services/txo-fabric/openfga/database/overlays/dev/database.yaml").read_text()))
        self.assertEqual([item["kind"] for item in database], ["DatabaseRole", "Database"])
        self.assertEqual([item["metadata"]["annotations"]["argocd.argoproj.io/sync-wave"] for item in database], ["-8", "-6"])
        store = load_yaml(ROOT / "apps/60-services/txo-fabric/webui/runtime/bff-runtime-credentials.secretstore.yaml")
        self.assertEqual((store["kind"], store["metadata"]["name"]), ("SecretStore", "openbao-fabric-webui-bff-runtime-store"))
        external_secret = load_yaml(ROOT / "apps/60-services/txo-fabric/webui/runtime/bff-runtime-credentials.externalsecret.yaml")
        self.assertEqual(external_secret["kind"], "ExternalSecret")
        self.assertEqual(external_secret["spec"]["secretStoreRef"]["name"], "openbao-fabric-webui-bff-runtime-store")
        deployment = load_yaml(ROOT / "apps/60-services/txo-fabric/webui/runtime/deployment.yaml")
        names = {ref["name"] for container in deployment["spec"]["template"]["spec"]["containers"] for ref in container.get("env", []) if "valueFrom" in ref for ref in [ref["valueFrom"]["secretKeyRef"]]}
        self.assertIn("txo-fabric-webui-bff-runtime", names)


if __name__ == "__main__":
    unittest.main()
