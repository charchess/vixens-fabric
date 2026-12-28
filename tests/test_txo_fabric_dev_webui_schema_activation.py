from pathlib import Path
import re
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]
OVERLAY = ROOT / "apps/60-services/txo-fabric/overlays/dev"


def documents(rendered):
    return [document for document in re.split(r"^---\s*$", rendered, flags=re.MULTILINE) if document.strip()]


def document(rendered, kind, name, namespace):
    for candidate in documents(rendered):
        if (
            re.search(rf"^kind: {re.escape(kind)}$", candidate, re.MULTILINE)
            and re.search(rf"^  name: {re.escape(name)}$", candidate, re.MULTILINE)
            and re.search(rf"^  namespace: {re.escape(namespace)}$", candidate, re.MULTILINE)
        ):
            return candidate
    raise AssertionError(f"missing {kind}/{namespace}/{name}")


def wave(resource):
    match = re.search(r'argocd\.argoproj\.io/sync-wave: "(-?\d+)"', resource)
    if not match:
        raise AssertionError("resource has no sync wave")
    return int(match.group(1))


class FabricDevWebuiSchemaActivationTest(unittest.TestCase):
    def test_empty_database_schema_job_is_activated_after_its_prerequisites(self):
        rendered = subprocess.run(
            ["kustomize", "build", str(OVERLAY)],
            text=True,
            capture_output=True,
            check=True,
        ).stdout

        migrator_secret = document(
            rendered,
            "ExternalSecret",
            "txo-fabric-webui-migrator-runtime",
            "txo-fabric-system",
        )
        role = document(rendered, "DatabaseRole", "txo-fabric-webui-migrator", "databases")
        database = document(rendered, "Database", "txo-fabric-webui", "databases")
        job = document(rendered, "Job", "txo-fabric-webui-schema-v1", "txo-fabric-system")
        bff = document(rendered, "Deployment", "txo-fabric-webui-bff", "txo-fabric-system")

        self.assertEqual([wave(item) for item in [migrator_secret, role, database, job, bff]], [7, 8, 9, 10, 11])
        self.assertRegex(job, r"(?m)^  suspend: false$")
        self.assertRegex(job, r"(?m)^  backoffLimit: 3$")
        self.assertRegex(job, r"(?m)^  activeDeadlineSeconds: 600$")
        self.assertRegex(job, r"(?m)^  ttlSecondsAfterFinished: 86400$")

        expected_sql = [
            "001_oidc_login_transactions.sql",
            "002_global_browser_sessions.sql",
            "003_oidc_global_session_binding.sql",
        ]
        positions = [job.index(f"-f /migrations/{filename}") for filename in expected_sql]
        self.assertEqual(positions, sorted(positions))
        self.assertRegex(job, r"secretKeyRef:\n\s+key: username\n\s+name: txo-fabric-webui-migrator-runtime")
        self.assertRegex(job, r"secretKeyRef:\n\s+key: password\n\s+name: txo-fabric-webui-migrator-runtime")
        self.assertNotRegex(job, r"(?im)^\s*(?:value|stringData):\s*[^\s].*(?:password|postgres)")


if __name__ == "__main__":
    unittest.main()
