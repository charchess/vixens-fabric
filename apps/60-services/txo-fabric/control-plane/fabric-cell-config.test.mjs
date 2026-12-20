import test from "node:test";
import assert from "node:assert/strict";
import canonicalCellConfig from "./fabric-cell-config.json" with { type: "json" };
import {
  parseFabricCellConfig,
  projectFabricCellConfig,
  replayFabricCellConfig,
  tenantConfigurationRevisionControl,
  forbiddenFabricCellConfigFields,
} from "./fabric-cell-config.mjs";

const valid = () => ({
  schemaVersion: "v1alpha1",
  declaredState: "Installed",
  fabricAPI: "fabric.truxonline.io/v1alpha1",
});

test("canonical cell source declares Installed without runtime evidence", () => {
  assert.deepEqual(parseFabricCellConfig(canonicalCellConfig), valid());
});

test("FabricCellConfig accepts only the versioned source-only cell declaration", () => {
  const config = parseFabricCellConfig(valid());
  assert.deepEqual(config, valid());
  assert.equal(Object.isFrozen(config), true);
});

test("FabricCellConfig permits CellReady only as declared intent", () => {
  const config = parseFabricCellConfig({ ...valid(), declaredState: "CellReady" });
  assert.equal(config.declaredState, "CellReady");
  assert.equal("runtimeReady" in config, false);
});

test("FabricCellConfig has one explicit schema and declared-state vocabulary", () => {
  for (const config of [
    { ...valid(), schemaVersion: "v2" },
    { ...valid(), schemaVersion: 1 },
    { ...valid(), declaredState: "Ready" },
    { ...valid(), declaredState: "runtime-ready" },
    { ...valid(), fabricAPI: "fabric.truxonline.io/v1beta1" },
  ]) assert.throws(() => parseFabricCellConfig(config), /FabricCellConfig invalid/);
});

test("FabricCellConfig rejects unknown and forbidden cell fields fail closed", () => {
  assert.deepEqual(forbiddenFabricCellConfigFields, [
    "tenant", "identity", "issuer", "sub", "uuid", "fabricUserId",
    "secret", "credential", "endpoint", "publicRoute", "openfga",
  ]);
  for (const field of [...forbiddenFabricCellConfigFields, "unknown"]) {
    assert.throws(() => parseFabricCellConfig({ ...valid(), [field]: "forbidden" }), /FabricCellConfig invalid/);
  }
});

test("FabricCellConfig rejects inherited and accessor properties", () => {
  const inherited = Object.create({ tenant: "forbidden" });
  Object.assign(inherited, valid());
  assert.throws(() => parseFabricCellConfig(inherited), /FabricCellConfig invalid/);

  const accessor = valid();
  Object.defineProperty(accessor, "declaredState", { enumerable: true, get: () => "Installed" });
  assert.throws(() => parseFabricCellConfig(accessor), /FabricCellConfig invalid/);
});

test("control-plane projection is deterministic, idempotent, and source-only", () => {
  const first = projectFabricCellConfig(valid());
  const second = projectFabricCellConfig(valid());
  assert.deepEqual(first, second);
  assert.equal(Object.isFrozen(first), true);
  assert.deepEqual(first, {
    schemaVersion: "v1alpha1",
    declaredState: "Installed",
    fabricAPI: "fabric.truxonline.io/v1alpha1",
    runtimeEvidence: "absent",
  });
});

test("replay rejects divergent FabricCellConfig declarations", () => {
  const projection = projectFabricCellConfig(valid());
  assert.deepEqual(replayFabricCellConfig(projection, valid()), projection);
  assert.throws(
    () => replayFabricCellConfig(projection, { ...valid(), declaredState: "CellReady" }),
    /FabricCellConfig replay diverged/,
  );
});

test("future TenantConfigurationRevision control is unbound and has no runtime action", () => {
  assert.deepEqual(tenantConfigurationRevisionControl, {
    interfaceVersion: "v1alpha1",
    capability: "revision-validation-only",
    runtimeAction: "none",
  });
  assert.equal(Object.isFrozen(tenantConfigurationRevisionControl), true);
});


test("FabricCellConfig rejects a non-enumerable own tenant property", () => {
  const config = valid();
  Object.defineProperty(config, "tenant", { value: "forbidden" });
  assert.throws(() => parseFabricCellConfig(config), /FabricCellConfig invalid/);
});

test("FabricCellConfig rejects a non-enumerable own unknown property", () => {
  const config = valid();
  Object.defineProperty(config, "unknown", { value: "forbidden" });
  assert.throws(() => parseFabricCellConfig(config), /FabricCellConfig invalid/);
});

test("FabricCellConfig rejects an own Symbol property", () => {
  const config = valid();
  config[Symbol("forbidden")] = "forbidden";
  assert.throws(() => parseFabricCellConfig(config), /FabricCellConfig invalid/);
});

test("FabricCellConfig rejects an inherited property", () => {
  const config = Object.create({ tenant: "forbidden" });
  Object.assign(config, valid());
  assert.throws(() => parseFabricCellConfig(config), /FabricCellConfig invalid/);
});

test("FabricCellConfig rejects an accessor property", () => {
  const config = valid();
  Object.defineProperty(config, "declaredState", { enumerable: true, get: () => "Installed" });
  assert.throws(() => parseFabricCellConfig(config), /FabricCellConfig invalid/);
});

test("FabricCellConfig rejects a divergent replay", () => {
  const projection = projectFabricCellConfig(valid());
  assert.throws(
    () => replayFabricCellConfig(projection, { ...valid(), declaredState: "CellReady" }),
    /FabricCellConfig replay diverged/,
  );
});
