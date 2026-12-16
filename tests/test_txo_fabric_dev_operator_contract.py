from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
OVERLAY = ROOT / "apps/60-services/txo-fabric/overlays/dev"


class FabricDevOperatorContractTest(unittest.TestCase):
    def test_operator_is_rendered_fail_closed_without_prod_consumers(self):
        rendered = subprocess.run(
            ["kustomize", "build", str(OVERLAY)], text=True, capture_output=True, check=True
        ).stdout
        for required in (
            "name: txo-fabric-operator",
            "TXO_FABRIC_OPENFGA_STORES_ENABLED\n          value: \"false\"",
            "TXO_FABRIC_PRIVATE_BRIDGE_ENABLED\n          value: \"false\"",
            "name: txo-fabric-operator-egress",
            "name: txo-fabric-operator-kubernetes-api-egress",
            "- kube-apiserver",
        ):
            self.assertIn(required, rendered)
        self.assertNotIn("name: txo-ai-gateway-admin", rendered)
        self.assertIn("name: openbao-fabric-seal-bootstrap", rendered)
        self.assertIn("name: openbao-fabric-infra-kubernetes-enrollment", rendered)
        self.assertIn("kind: PostgreSQLProfile", rendered)
        self.assertIn("name: postgresql-shared", rendered)
        self.assertIn("namespace: databases", rendered)
        self.assertNotIn("name: fabric-smoke", rendered)


if __name__ == "__main__":
    unittest.main()
