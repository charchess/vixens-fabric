import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const root = new URL("../../../../", import.meta.url);
const canonical = "apps/60-services/txo-fabric/openbao-fabric";
const compatibilityEntrypoints = new Map([
  ["apps/60-services/txo-fabric/openbao-fabric-v2-phase0", "openbao-fabric-v2-phase0.test.mjs"],
  ["apps/60-services/txo-fabric/openbao-fabric-v2-phase1", "openbao-fabric-v2-phase1.test.mjs"],
]);
const read = file => readFile(new URL(file, root), "utf8");
const render = overlay => {
  const result = spawnSync("kustomize", ["build", overlay], { cwd: new URL(".", root).pathname, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
const countNamedKind = (yaml, kind, name) => yaml.split("\n---\n").filter(document => document.includes(`kind: ${kind}\n`) && document.includes(`  name: ${name}\n`)).length;

test("canonical OpenBao desired state has no parallel v2 authority", async () => {
  for (const [tree, entrypoint] of compatibilityEntrypoints) {
    const entries = await readdir(new URL(tree, root));
    assert.deepEqual(entries, [entrypoint], `v2 path must retain only its CI compatibility entrypoint: ${tree}`);
    assert.equal(await read(`${tree}/${entrypoint}`), 'import "../openbao-fabric/openbao-fabric-canonical.test.mjs";\n');
  }
});

test("canonical OpenBao renders one stable service and statefulset without generated aliases", async () => {
  for (const overlay of [`${canonical}/overlays/dev`, `${canonical}/overlays/prod`]) {
    const yaml = render(overlay);
    assert.equal(countNamedKind(yaml, "Service", "openbao-fabric"), 1, `${overlay} must render exactly one canonical Service`);
    assert.equal(countNamedKind(yaml, "StatefulSet", "openbao-fabric"), 1, `${overlay} must render exactly one canonical StatefulSet`);
    assert.doesNotMatch(yaml, /\bopenbao-fabric-v[0-9]+\b/);
  }
});

test("canonical OpenBao retention is explicit and never enables PVC deletion", async () => {
  const storage = await Promise.all([
    read(`${canonical}/overlays/prod/storage/retained-pvc.yaml`),
    read(`${canonical}/overlays/prod/storage/audit-pvc.yaml`),
  ]);
  for (const pvc of storage) {
    assert.match(pvc, /argocd\.argoproj\.io\/sync-options: Prune=false,Delete=false/);
    assert.match(pvc, /app\.kubernetes\.io\/name: openbao-fabric/);
    assert.doesNotMatch(pvc, /openbao-fabric-v[0-9]+/);
  }
});

test("legacy desired-state retirement is source-only and reserved for Electra destructive recreation", async () => {
  const retirement = await read(`${canonical}/RETIREMENT.md`);
  assert.match(retirement, /source-only retirement/i);
  assert.match(retirement, /Electra destructive-recreation phase/);
  assert.match(retirement, /No PVC\/PV prune or deletion/);
  assert.match(retirement, /No migration or preservation/);
});

test("dev first-boot config installs only the fixed application bootstrap boundary", async () => {
  const source = await read(`${canonical}/overlays/dev/transit-bootstrap-statefulset.yaml`);
  assert.match(source, /secrets enable -path=fabric -version=2 kv/);
  assert.match(source, /auth enable kubernetes/);
  assert.match(source, /policy write txo-fabric-dev-app-seeder/);
  assert.match(source, /policy write txo-fabric-dev-app-eso/);
  assert.match(source, /auth\/kubernetes\/role\/txo-fabric-dev-app-seeder/);
  assert.match(source, /auth\/kubernetes\/role\/txo-fabric-dev-app-eso/);
  const paths = [...source.matchAll(/path "([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(paths, [
    "fabric/data/vixens/dev/apps/60-services/txo-fabric/webui-bff",
    "fabric/data/vixens/dev/apps/60-services/txo-ai-gateway",
    "fabric/data/vixens/dev/apps/60-services/txo-fabric/openfga",
    "fabric/data/vixens/dev/apps/60-services/txo-fabric/webui-bff",
    "fabric/data/vixens/dev/apps/60-services/txo-ai-gateway",
    "fabric/data/vixens/dev/apps/60-services/txo-fabric/openfga",
  ]);
  assert.doesNotMatch(source, /fabric\/data\/vixens\/dev\/\*|sys\/\*|capabilities = \[\"\*\"\]/);
  assert.match(source, /unset root_token/);
  assert.doesNotMatch(source, /root_token.*(Secret|ConfigMap|PVC|volumeMount)/i);
});

test("dev first-boot waits for OpenBao API readiness before configuring the boundary", async () => {
  const source = await read(`${canonical}/overlays/dev/transit-bootstrap-statefulset.yaml`);
  const readiness = source.indexOf('until mounts="$(fabric_bao secrets list -format=json 2>/dev/null)"; do sleep 2; done');
  const configuration = source.indexOf("if ! printf '%s' \"$mounts\" | grep -q '\"fabric/\"'; then");
  assert.ok(readiness >= 0, "first boot must retry sys/mounts until OpenBao is active");
  assert.ok(configuration >= 0, "first boot must consume the successful sys/mounts response");
  assert.ok(readiness < configuration, "readiness must precede boundary configuration");
});

test("dev Fabric application wrappers stay private and consume only Fabric OpenBao records", async () => {
  const yaml = render("apps/60-services/txo-fabric/overlays/dev");
  assert.equal(countNamedKind(yaml, "Ingress", "txo-fabric-webui-bff"), 0);
  assert.equal(countNamedKind(yaml, "Database", "txo-ai-gateway-database"), 1);
  assert.equal(countNamedKind(yaml, "Database", "txo-fabric-webui"), 1);
  assert.doesNotMatch(yaml, /vixens\/prod\/|OPENROUTER_API_KEY|fabric\.truxonline\.com|fabrik\.truxonline\.com/);
  assert.match(yaml, /name: openbao-fabric-store/);
  assert.match(yaml, /key: vixens\/dev\/apps\/60-services\/txo-fabric\/webui-bff/);
  assert.match(yaml, /key: vixens\/dev\/apps\/60-services\/txo-ai-gateway/);
  const deployment = yaml.split("\n---\n").find(document => document.includes("kind: Deployment\n") && document.includes("  name: txo-fabric-webui-bff\n"));
  assert.ok(deployment);
  assert.match(deployment, /name: TXO_WEBUI_BFF_BROWSER_ENABLED\n\s+value: "false"/);
  assert.match(deployment, /name: TXO_FABRIC_PRIVATE_BRIDGE_ENABLED\n\s+value: "false"/);
  assert.match(yaml, /model_list: \[\]/);
});
