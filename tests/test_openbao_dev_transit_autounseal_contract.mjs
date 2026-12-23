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
const exactDocument = (yaml, kind, name) => yaml.split("\n---\n").find(item =>
  new RegExp(`^kind: ${kind}$`, "m").test(item)
  && new RegExp(`^  name: ${name}$`, "m").test(item));
const read = path => readFileSync(new URL(path, root), "utf8");

test("dev selects the sole bootstrap identity, memory token, and strict Transit configuration", () => {
  const yaml = render(`${canonical}/overlays/dev`);
  const serviceAccount = document(yaml, "ServiceAccount", "openbao-fabric-seal-bootstrap");
  const statefulSet = document(yaml, "StatefulSet", "openbao-fabric");
  const cilium = document(yaml, "CiliumNetworkPolicy", "openbao-fabric-infra-transit");
  const enrollmentEgress = document(yaml, "CiliumNetworkPolicy", "openbao-fabric-infra-kubernetes-enrollment-egress");
  const enrollmentSecret = document(yaml, "ExternalSecret", "openbao-fabric-infra-kubernetes-enrollment");
  const enrollment = document(yaml, "Job", "openbao-fabric-infra-kubernetes-enrollment");
  const auditPvc = document(yaml, "PersistentVolumeClaim", "openbao-fabric-audit");
  const selfSignedIssuer = exactDocument(yaml, "Issuer", "openbao-fabric-selfsigned");
  const caCertificate = exactDocument(yaml, "Certificate", "openbao-fabric-ca");
  const caIssuer = exactDocument(yaml, "Issuer", "openbao-fabric-ca-issuer");
  const tlsCertificate = exactDocument(yaml, "Certificate", "openbao-fabric-tls");
  const config = exactDocument(yaml, "ConfigMap", "openbao-fabric-config");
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
  const reviewerToken = document(yaml, "Secret", "openbao-fabric-kubernetes-reviewer-token");
  assert.ok(reviewerToken);
  assert.match(reviewerToken, /type: kubernetes.io\/service-account-token/);
  assert.match(reviewerToken, /kubernetes.io\/service-account.name: openbao-fabric-kubernetes-reviewer/);
  assert.doesNotMatch(reviewerToken, /^data:/m);
  assert.ok(auditPvc);
  assert.match(auditPvc, /storageClassName: storage-rwo-retain/);
  assert.match(auditPvc, /storage: 1Gi/);
  assert.match(auditPvc, /Prune=false,Delete=false/);
  assert.match(statefulSet, /claimName: openbao-fabric-audit/);
  assert.match(statefulSet, /mountPath: \/openbao\/audit/);
  assert.match(auditPvc, /argocd\.argoproj\.io\/sync-wave: "-4"/);
  assert.match(statefulSet, /argocd\.argoproj\.io\/sync-wave: "-4"/);
  assert.match(serviceAccount, /argocd\.argoproj\.io\/sync-wave: "-5"/);
  const syncWaveFor = resource => Number(resource.match(/argocd\.argoproj\.io\/sync-wave: "(-?\d+)"/)?.[1]);
  for (const resource of [selfSignedIssuer, caCertificate, caIssuer, tlsCertificate, config]) assert.ok(resource);
  assert.deepEqual([
    syncWaveFor(selfSignedIssuer), syncWaveFor(caCertificate), syncWaveFor(caIssuer),
    syncWaveFor(tlsCertificate), syncWaveFor(config), syncWaveFor(serviceAccount),
    syncWaveFor(auditPvc), syncWaveFor(statefulSet),
  ], [-9, -8, -7, -6, -6, -5, -4, -4]);
  assert.equal(syncWaveFor(serviceAccount), -5);
  assert.equal(syncWaveFor(auditPvc), -4);
  assert.equal(syncWaveFor(statefulSet), -4);
  assert.ok(syncWaveFor(serviceAccount) < syncWaveFor(statefulSet));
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
    'address            = "https://openbao.dev.truxonline.com:443"',
    'key_name           = "txo-fabric-seal"',
    'mount_path         = "transit/"',
    'tls_server_name    = "openbao.dev.truxonline.com"',
    'tls_skip_verify    = "false"',
    'disable_renewal    = "false"',
    "auth/kubernetes/login",
    "txo-fabric-seal-bootstrap",
    "kv/vixens/dev/fabric/vaults/openbao-fabric",
    "generation_path=\"$custody_root/generations/$generation\"",
    "index_path=\"$custody_root/index\"",
    "operator init -format=json -recovery-shares=5 -recovery-threshold=3",
    'BAO_ADDR="https://openbao.dev.truxonline.com:443"',
    'BAO_TLS_SERVER_NAME="openbao.dev.truxonline.com"',
  ]) assert.match(statefulSet, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [/tls_skip_verify\s*=\s*"true"/, /http:\/\//, /BAO_TOKEN\n/, /token = "s\./]) assert.doesNotMatch(yaml, forbidden);
  const tokenReviewRole = document(yaml, "ClusterRole", "openbao-fabric-seal-bootstrap-tokenreview");
  const tokenReviewBinding = document(yaml, "ClusterRoleBinding", "openbao-fabric-seal-bootstrap-tokenreview");
  assert.ok(cilium);
  assert.match(cilium, /toEntities:\n\s+- kube-apiserver/);
  assert.ok(enrollmentEgress);
  assert.ok(enrollmentSecret);
  for (const required of [
    "namespace: txo-fabric-system",
    'argocd.argoproj.io/sync-wave: "-6"',
    "name: openbao",
    "kind: ClusterSecretStore",
    "name: openbao-fabric-enrollment",
    "creationPolicy: Owner",
    "deletionPolicy: Delete",
    "key: vixens/dev/apps/60-services/txo-fabric/openbao-fabric/bootstrap",
    "property: infra_kubernetes_enrollment_token",
  ]) assert.match(enrollmentSecret, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [/terraform/i, /openbao_bootstrap_token_path/, /kind: Secret/, /argocd\.argoproj\.io\/hook/]) assert.doesNotMatch(enrollmentSecret, forbidden);
  assert.ok(enrollment);
  for (const required of [
    "namespace: txo-fabric-system",
    'argocd.argoproj.io/sync-wave: "-5"',
    "automountServiceAccountToken: false",
    "vixens.io/domain: fabric",
    "vixens.io/layer: service",
    "vixens.io/owner: txo-fabric",
    "fsGroup: 1000",
    "secretName: openbao-fabric-enrollment",
    "defaultMode: 288",
    "name: kube-root-ca.crt",
    "auth/kubernetes/config",
    "auth/kubernetes/role/txo-fabric-seal-bootstrap",
    "bound_service_account_names=openbao-fabric-seal-bootstrap",
    "bound_service_account_namespaces=txo-fabric-system",
    "policies=txo-fabric-seal-bootstrap",
    'audience="https://192.168.208.221:6443"',
    "token_ttl=10m",
    "token_max_ttl=30m",
    'argocd.argoproj.io/sync-options: Force=true,Replace=true',
    'kubernetes_host="https://192.168.208.221:6443"',
    'BAO_ADDR="https://openbao.dev.truxonline.com:443"',
    'BAO_TLS_SERVER_NAME="openbao.dev.truxonline.com"',
    "disable_local_ca_jwt=true",
    'token_reviewer_jwt="$reviewer_jwt"',
    "serviceAccountName: openbao-fabric-kubernetes-reviewer",
    'until reviewer_jwt="$(cat /reviewer-jwt/token 2>/dev/null)"',
    "secretName: openbao-fabric-kubernetes-reviewer-token",
  ]) assert.match(enrollment, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const forbidden of [/tls_skip_verify/, /http:\/\//, /transit\//, /kv\//, /argocd\.argoproj\.io\/hook/]) assert.doesNotMatch(enrollment, forbidden);
  assert.ok(tokenReviewRole);
  assert.ok(tokenReviewBinding);
  assert.match(tokenReviewRole, /resources:\n\s+- tokenreviews/);
  assert.match(tokenReviewRole, /verbs:\n\s+- create/);
  assert.match(tokenReviewRole, /argocd.argoproj.io\/sync-wave: "-5"/);
  assert.match(tokenReviewBinding, /argocd.argoproj.io\/sync-wave: "-5"/);
  assert.match(tokenReviewBinding, /name: openbao-fabric-seal-bootstrap/);
  assert.match(tokenReviewBinding, /namespace: txo-fabric-system/);
  assert.match(cilium, /matchName: openbao\.dev\.truxonline\.com/);
  assert.match(cilium, /port: "443"/);
  assert.match(cilium, /port: "53"/);
  assert.match(cilium, /rules:\n\s+dns:\n\s+- matchPattern: ['"]\*['"]/);
  assert.doesNotMatch(cilium, /toCIDR:/);
  for (const required of [
    "namespace: txo-fabric-system",
    'argocd.argoproj.io/sync-wave: "-7"',
    "app.kubernetes.io/name: openbao-fabric-infra-kubernetes-enrollment",
    "k8s:io.kubernetes.pod.namespace: kube-system",
    "k8s:k8s-app: kube-dns",
    "protocol: UDP",
    "protocol: TCP",
    "matchName: openbao.dev.truxonline.com",
    'port: "443"',
  ]) assert.match(enrollmentEgress, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(enrollmentEgress, /endpointSelector:\n\s+matchLabels:\n\s+app\.kubernetes\.io\/name: openbao-fabric-infra-kubernetes-enrollment/);
  assert.match(enrollmentEgress, /rules:\n\s+dns:\n\s+- matchPattern: ['"]\*['"]/);
  for (const forbidden of [/argocd\.argoproj\.io\/hook/, /toCIDR:/, /toEntities:/, /toServices:/, /0\.0\.0\.0\/0/, /matchPattern: [^"'](?!\*)/]) assert.doesNotMatch(enrollmentEgress, forbidden);
  const syncWave = resource => Number(resource.match(/argocd\.argoproj\.io\/sync-wave: "(-?\d+)"/)?.[1]);
  assert.deepEqual([syncWave(enrollmentEgress), syncWave(enrollmentSecret), syncWave(enrollment)], [-7, -6, -5]);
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
  for (const forbidden of ["openbao-fabric-seal-bootstrap", "openbao-fabric-seal-bootstrap-tokenreview", "openbao-fabric-infra-transit", "openbao-fabric-infra-kubernetes-enrollment-egress", "seal-runtime", "auth/kubernetes/login", 'seal "transit"']) assert.doesNotMatch(yaml, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});
