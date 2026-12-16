from pathlib import Path
import subprocess
import unittest
import yaml

ROOT = Path(__file__).resolve().parents[1]


def render(path: Path):
    output = subprocess.run(["kustomize", "build", str(path)], text=True, capture_output=True, check=True).stdout
    return [item for item in yaml.safe_load_all(output) if item]


class OpenFGADatabaseBoundaryTest(unittest.TestCase):
    def test_dev_database_application_is_least_privilege(self):
        app = next(item for item in render(ROOT / "argocd/overlays/dev")
                   if item["kind"] == "Application" and item["metadata"]["name"] == "txo-fabric-openfga-database")
        self.assertEqual(app["spec"]["project"], "shared-databases")
        self.assertEqual(app["spec"]["source"]["path"], "apps/60-services/txo-fabric/openfga/database/overlays/dev")
        objects = render(ROOT / app["spec"]["source"]["path"])
        self.assertEqual({item["kind"] for item in objects}, {"ExternalSecret", "DatabaseRole", "Database"})
        secret = next(item for item in objects if item["kind"] == "ExternalSecret")
        self.assertEqual({item["remoteRef"]["key"] for item in secret["spec"]["data"]}, {"vixens/dev/apps/60-services/txo-fabric/openfga"})


if __name__ == "__main__":
    unittest.main()
