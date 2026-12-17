from pathlib import Path
import re
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
OVERLAY = ROOT / "apps/60-services/txo-fabric/overlays/dev"
STORE = ROOT / "apps/60-services/txo-fabric/openbao-fabric/overlays/dev/secret-plane/openbao-fabric-store.yaml"


def documents(rendered):
    return [document for document in re.split(r"^---\s*$", rendered, flags=re.MULTILINE) if document.strip()]


def document(rendered, kind, name, namespace=None):
    for candidate in documents(rendered):
        if re.search(rf"^kind: {re.escape(kind)}$", candidate, re.MULTILINE) and re.search(rf"^  name: {re.escape(name)}$", candidate, re.MULTILINE):
            if namespace is None or re.search(rf"^  namespace: {re.escape(namespace)}$", candidate, re.MULTILINE):
                return candidate
    raise AssertionError(f"missing {kind}/{name} in {namespace or 'cluster'} scope")


def wave(resource):
    match = re.search(r'argocd\.argoproj\.io/sync-wave: "(-?\d+)"', resource)
    if not match:
        raise AssertionError("resource has no sync wave")
    return int(match.group(1))


class FabricDevEsoOrderingContractTest(unittest.TestCase):
    def test_dev_cluster_store_is_cross_namespace_safe_and_ordered(self):
        source = STORE.read_text()
        self.assertIn("kind: ClusterSecretStore", source)
        self.assertNotIn("kind: SecretStore", source)
        self.assertNotRegex(source, r"metadata:\n  name: openbao-fabric-store\n  namespace:")
        self.assertRegex(source, r"caProvider:\n        type: Secret\n        name: openbao-fabric-ca\n        namespace: txo-fabric-system")
        self.assertRegex(source, r"serviceAccountRef:\n            name: txo-fabric-eso\n            namespace: txo-fabric-system")

        rendered = subprocess.run(["kustomize", "build", str(OVERLAY)], text=True, capture_output=True, check=True).stdout
        store = document(rendered, "ClusterSecretStore", "openbao-fabric-store")
        self.assertEqual(wave(store), 6)
        with self.assertRaises(AssertionError):
            document(rendered, "SecretStore", "openbao-fabric-store", "txo-fabric-system")

        consumers = [
            ("txo-fabric-webui-migrator-postgresql", "databases"),
            ("txo-fabric-webui-runtime-postgresql", "databases"),
            ("txo-fabric-webui-bff-runtime", "txo-fabric-system"),
            ("txo-fabric-webui-migrator-runtime", "txo-fabric-system"),
            ("txo-ai-gateway-postgresql", "databases"),
            ("txo-ai-gateway-runtime", "txo-fabric-system"),
            ("txo-ai-gateway-admin", "txo-fabric-system"),
        ]
        for name, namespace in consumers:
            external_secret = document(rendered, "ExternalSecret", name, namespace)
            self.assertEqual(wave(external_secret), 7)
            self.assertRegex(external_secret, r"secretStoreRef:")
            self.assertRegex(external_secret, r"    name: openbao-fabric-store")
            self.assertRegex(external_secret, r"    kind: ClusterSecretStore")

        chain = [
            document(rendered, "Job", "txo-fabric-dev-app-bootstrap", "txo-fabric-system"),
            store,
            document(rendered, "ExternalSecret", "txo-fabric-webui-migrator-postgresql", "databases"),
            document(rendered, "DatabaseRole", "txo-fabric-webui-migrator", "databases"),
            document(rendered, "Database", "txo-fabric-webui", "databases"),
            document(rendered, "Job", "txo-fabric-webui-schema-v1", "txo-fabric-system"),
            document(rendered, "Deployment", "txo-fabric-webui-bff", "txo-fabric-system"),
        ]
        self.assertEqual([wave(item) for item in chain], [5, 6, 7, 8, 9, 10, 11])
        bootstrap = chain[0]
        self.assertRegex(bootstrap, r"argocd.argoproj.io/hook: Sync")
        self.assertRegex(bootstrap, r"argocd.argoproj.io/hook-delete-policy: BeforeHookCreation,HookSucceeded")
        self.assertRegex(bootstrap, r"activeDeadlineSeconds: 300")
        gateway_chain = [
            document(rendered, "DatabaseRole", "txo-ai-gateway-role", "databases"),
            document(rendered, "Database", "txo-ai-gateway-database", "databases"),
            document(rendered, "Job", "txo-ai-gateway-schema-upgrade", "txo-fabric-system"),
            document(rendered, "Deployment", "txo-ai-gateway", "txo-fabric-system"),
        ]
        self.assertEqual([wave(item) for item in gateway_chain], [8, 9, 10, 11])


if __name__ == "__main__":
    unittest.main()
