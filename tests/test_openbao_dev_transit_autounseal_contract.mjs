import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const root = new URL("../", import.meta.url);
const canonical = "apps/60-services/txo-fabric/openbao-fabric";
const render = overlay => {
  const result = spawnSync("kustomize", ["build", overlay], { cwd: new URL(".", root).pathname, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
const document = (yaml, kind, name) => yaml.split("\n---\n").find(item => item.includes(`kind: ${kind}\n`) && item.includes(`  name: ${name}\n`));
const read = path => readFileSync(new URL(path, root), "utf8");

test("dev selects the sole bootstrap identity, memory token, and strict Transit configuration", () => {
  const yaml = render(`${canonical}/overlays/dev`);
  const serviceAccount = document(yaml, "ServiceAccount", "openbao-fabric-seal-bootstrap");
  const statefulSet = document(yaml, "StatefulSet", "openbao-fabric");
  const cilium = document(yaml, "CiliumNetworkPolicy", "openbao-fabric-infra-transit");
  const enrollmentSecret = document(yaml, "ExternalSecret", "openbao-fabric-infra-kubernetes-enrollment");
  const enrollment = document(yaml, "Job", "openbao-fabric-infra-kubernetes-enrollment");
  const trustAnchorRequest = document(yaml, "ConfigMap", "openbao-fabric-cluster-trust-anchor-request");
  const auditPvc = document(yaml, "PersistentVolumeClaim", "openbao-fabric-audit");
  assert.ok(serviceAccount);
  assert.match(serviceAccount, /automountServiceAccountToken: false/);
  for (const requiredDevSecretPlaneIdentity of [
    "name: txo-fabric-eso",
    "name: txo-fabric-eso-tokenrequest",
    "resourceNames:\n  - txo-fabric-eso",
    "name: openbao-fabric-kubernetes-reviewer",
    "resources:\n  - tokenreviews",
    "name: openbao-fabric-eso-clients",
  ]) assert.match(yaml, new RegExp(requiredDevSecretPlaneIdentity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.ok(statefulSet);
  assert.ok(auditPvc);
  assert.match(auditPvc, /storageClassName: storage-rwo-retain/);
  assert.match(auditPvc, /storage: 1Gi/);
  assert.match(auditPvc, /Prune=false,Delete=false/);
  assert.match(statefulSet, /claimName: openbao-fabric-audit/);
  assert.match(statefulSet, /mountPath: \/openbao\/audit/);
  assert.doesNotMatch(statefulSet, /argocd\.argoproj\.io\/sync-wave/);
  for (const required of [
    "serviceAccountName: openbao-fabric-seal-bootstrap",
    "automountServiceAccountToken: false",
    "name: infra-seal-jwt",
    "audience: https://192.168.208.221:6443",
    "expirationSeconds: 600",
    "name: seal-runtime",
    "medium: Memory",
    "chmod 0600 /openbao/config/server.hcl",
    "chmod 0600 /openbao/config/server.hcl /seal-runtime/transit-token",
    'address            = "https://openbao.truxonline.com:443"',
    'key_name           = "txo-fabric-seal"',
    'mount_path         = "transit/"',
    'tls_server_name    = "openbao.truxonline.com"',
    'tls_skip_verify    = "false"',
    'disable_renewal    = "false"',
    "auth/kubernetes/login",
    "txo-fabric-seal-bootstrap",
    "kv/vixens/dev/fabric/vaults/openbao-fabric",
    "generation_path=\"$custody_root/generations/$generation\"",
    "index_path=\"$custody_root/index\"",
    "operator init -format=json -recovery-shares=5 -recovery-threshold=3",
    'BAO_ADDR="https://openbao.truxonline.com:443"',
    'BAO_TLS_SERVER_NAME="openbao.truxonline.com"',
  ]) assert.match(statefulSet, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [/tls_skip_verify\s*=\s*"true"/, /http:\/\//, /^kind: Secret$/m, /BAO_TOKEN\n/, /token = "s\./]) assert.doesNotMatch(yaml, forbidden);
  const tokenReviewRole = document(yaml, "ClusterRole", "openbao-fabric-seal-bootstrap-tokenreview");
  const tokenReviewBinding = document(yaml, "ClusterRoleBinding", "openbao-fabric-seal-bootstrap-tokenreview");
  assert.ok(cilium);
  assert.ok(enrollmentSecret);
  for (const required of [
    "namespace: txo-fabric-system",
    "argocd.argoproj.io/hook: PreSync",
    'argocd.argoproj.io/sync-wave: "-7"',
    "name: openbao",
    "kind: ClusterSecretStore",
    "name: openbao-fabric-enrollment",
    "creationPolicy: Owner",
    "deletionPolicy: Delete",
    "key: vixens/dev/apps/60-services/txo-fabric/openbao-fabric/bootstrap",
    "property: infra_kubernetes_enrollment_token",
  ]) assert.match(enrollmentSecret, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [/terraform/i, /openbao_bootstrap_token_path/, /kind: Secret/]) assert.doesNotMatch(enrollmentSecret, forbidden);
  assert.ok(enrollment);
  for (const required of [
    "namespace: txo-fabric-system",
    "argocd.argoproj.io/hook: PreSync",
    'argocd.argoproj.io/sync-wave: "-6"',
    "HookSucceeded,BeforeHookCreation",
    "automountServiceAccountToken: false",
    "vixens.io/domain: fabric",
    "vixens.io/layer: service",
    "vixens.io/owner: txo-fabric",
    "fsGroup: 1000",
    "secretName: openbao-fabric-enrollment",
    "defaultMode: 288",
    "name: kube-root-ca.crt",
    "auth/kubernetes/config",
    'kubernetes_host="https://192.168.208.221:6443"',
    'BAO_ADDR="https://openbao.truxonline.com:443"',
    'BAO_TLS_SERVER_NAME="openbao.truxonline.com"',
    "disable_local_ca_jwt=true",
  ]) assert.match(enrollment, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [/tls_skip_verify/, /http:\/\//, /transit\//, /kv\//, /token_reviewer_jwt/, /serviceAccountName:/]) assert.doesNotMatch(enrollment, forbidden);
  assert.ok(trustAnchorRequest);
  for (const required of [
    "namespace: txo-fabric-system",
    "app.kubernetes.io/name: openbao-fabric-cluster-trust-anchor-request",
    "app.kubernetes.io/component: cluster-trust-anchor-request",
    "app.kubernetes.io/part-of: txo-fabric",
    "vixens.io/domain: fabric",
    "vixens.io/layer: service",
    "vixens.io/owner: txo-fabric",
    "vixens.io/environment: dev",
    "vixens.io/contract: openbao-cluster-trust-anchor-v1",
    "vixens.io/reconciled-by: infra",
    "contractVersion: v1",
    "lifecycle: Ensure",
    "clusterIdentity: vixens-dev",
    "kubernetesHost: https://192.168.208.221:6443",
    "kubernetesCAConfigMapNamespace: txo-fabric-system",
    "kubernetesCAConfigMapName: kube-root-ca.crt",
    "kubernetesCAConfigMapKey: ca.crt",
  ]) assert.match(trustAnchorRequest, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [
    /argocd\.argoproj\.io\/hook/,
    /argocd\.argoproj\.io\/sync-wave/,
    /token/i,
    /remoteRef/,
    /ExternalSecret/,
    /auth\/kubernetes/,
    /openbao\.truxonline\.com/,
    /tls_skip_verify/,
  ]) assert.doesNotMatch(trustAnchorRequest, forbidden);
  assert.ok(tokenReviewRole);
  assert.ok(tokenReviewBinding);
  assert.match(tokenReviewRole, /resources:\n\s+- tokenreviews/);
  assert.match(tokenReviewRole, /verbs:\n\s+- create/);
  assert.match(tokenReviewBinding, /name: openbao-fabric-seal-bootstrap/);
  assert.match(tokenReviewBinding, /namespace: txo-fabric-system/);
  assert.match(cilium, /matchName: openbao\.truxonline\.com/);
  assert.match(cilium, /port: "443"/);
  assert.match(cilium, /port: "53"/);
  assert.match(cilium, /rules:\n\s+dns:\n\s+- matchPattern: ['"]\*['"]/);
  assert.doesNotMatch(cilium, /toCIDR:/);
});

test("bootstrap script treats existing state as restart-only and custody write as one-time", () => {
  const source = read(`${canonical}/overlays/dev/transit-bootstrap-statefulset.yaml`);
  for (const required of [
    "status_file=\"/tmp/openbao-status.json\"",
    '"initialized"[[:space:]]*:[[:space:]]*true',
    "operator init -format=json -recovery-shares=5 -recovery-threshold=3",
    "-cas=0",
    '"cluster_id"',
    "kv metadata get \"$generation_path\"",
    "kv metadata get -field=current_version \"$index_path\"",
    "active_generation=\"$generation\"",
    "active_vault_id=\"$generation\"",
    "schema_version=2",
    "vault_id=openbao-fabric",
    "environment=dev",
    "seal_type=transit",
    "transit_key_ref=txo-fabric-seal",
    "custody_class=break-glass-only",
    "recovery.json=-",
  ]) assert.match(source, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [/operator unseal/, /operator rekey/, /kv get .*generation_path/, /tls_skip_verify\s*=\s*"true"/, /BAO_SKIP_VERIFY/, /kubectl/, /curl/]) assert.doesNotMatch(source, forbidden);
});

test("production remains Shamir-only and does not select dev bootstrap authority", () => {
  const yaml = render(`${canonical}/overlays/prod`);
  for (const forbidden of ["openbao-fabric-seal-bootstrap", "openbao-fabric-seal-bootstrap-tokenreview", "openbao-fabric-infra-transit", "openbao-fabric-cluster-trust-anchor-request", "seal-runtime", "auth/kubernetes/login", 'seal "transit"']) assert.doesNotMatch(yaml, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});
