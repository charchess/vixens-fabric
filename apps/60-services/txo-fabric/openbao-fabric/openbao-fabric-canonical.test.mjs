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
