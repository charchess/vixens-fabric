const CONFIG_KEYS = Object.freeze(["declaredState", "fabricAPI", "schemaVersion"]);
const PROJECTION_KEYS = Object.freeze([...CONFIG_KEYS, "runtimeEvidence"].sort());
const SCHEMA_VERSION = "v1alpha1";
const FABRIC_API = "fabric.truxonline.io/v1alpha1";
const DECLARED_STATES = new Set(["Installed", "CellReady"]);

// This is the reviewable inventory of semantic field names forbidden from a
// source-only cell declaration. Exact-key validation also rejects every other
// unknown field fail closed.
export const forbiddenFabricCellConfigFields = Object.freeze([
  "tenant", "identity", "issuer", "sub", "uuid", "fabricUserId",
  "secret", "credential", "endpoint", "publicRoute", "openfga",
]);

const invalid = () => { throw new Error("FabricCellConfig invalid"); };
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function exactOwnRecord(value, keys) {
  if (value === null || typeof value !== "object" || Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype) invalid();
  for (const key in value) if (!own(value, key)) invalid();
  const actual = Reflect.ownKeys(value);
  if (actual.some((key) => typeof key !== "string")) invalid();
  actual.sort();
  if (actual.length !== keys.length || actual.some((key, index) => key !== keys[index])) invalid();
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !own(descriptor, "value") || descriptor.get !== undefined || descriptor.set !== undefined) invalid();
  }
}

function canonicalConfig(value) {
  exactOwnRecord(value, CONFIG_KEYS);
  if (value.schemaVersion !== SCHEMA_VERSION || value.fabricAPI !== FABRIC_API ||
      !DECLARED_STATES.has(value.declaredState)) invalid();
  return Object.freeze({
    schemaVersion: value.schemaVersion,
    declaredState: value.declaredState,
    fabricAPI: value.fabricAPI,
  });
}

function canonicalProjection(value) {
  exactOwnRecord(value, PROJECTION_KEYS);
  if (value.runtimeEvidence !== "absent") invalid();
  const config = canonicalConfig({
    schemaVersion: value.schemaVersion,
    declaredState: value.declaredState,
    fabricAPI: value.fabricAPI,
  });
  return Object.freeze({ ...config, runtimeEvidence: "absent" });
}

/**
 * Validates the T0/T0.5 cell declaration. The source model carries no tenant,
 * identity, credential, endpoint, OpenFGA tuple, resource selector, or runtime
 * evidence. CellReady is a desired declaration, never an observed condition.
 */
export function parseFabricCellConfig(value) {
  return canonicalConfig(value);
}

/**
 * Produces the sole source-only control-plane projection to the existing Fabric
 * API group/version. It neither selects nor activates Kubernetes resources.
 */
export function projectFabricCellConfig(value) {
  const config = canonicalConfig(value);
  return Object.freeze({ ...config, runtimeEvidence: "absent" });
}

/**
 * A replay is accepted only when it produces the byte-for-byte same canonical
 * source projection; divergent declarations need a separately reviewed revision.
 */
export function replayFabricCellConfig(previous, replay) {
  const prior = canonicalProjection(previous);
  const next = projectFabricCellConfig(replay);
  if (JSON.stringify(prior) !== JSON.stringify(next)) {
    throw new Error("FabricCellConfig replay diverged");
  }
  return prior;
}

/**
 * Future TenantConfigurationRevision boundary: this P0 cell exposes only the
 * versioned validation capability and deliberately has no tenant or runtime action.
 */
export const tenantConfigurationRevisionControl = Object.freeze({
  interfaceVersion: SCHEMA_VERSION,
  capability: "revision-validation-only",
  runtimeAction: "none",
});
