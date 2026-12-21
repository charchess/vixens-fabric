const UNAVAILABLE = "Authoritative Fabric Responses providers unavailable";

export const CANONICAL_PROVIDER_SURFACES = Object.freeze([
  "resolveCanonicalTenant",
  "resolveCanonicalAgent",
  "verifyEndpoint",
  "authorize",
  "readScopedCredential",
  "deriveConversationKey",
  "listTenantAgents",
]);

const ROOT_KEYS = Object.freeze([
  "registrationRevision",
  "providerSourceRevision",
  "directParent",
  "owner",
  "expiresAt",
  "revoked",
  "provenance",
  "locators",
  "surfaces",
]);
const PROVENANCE_KEYS = Object.freeze([
  "authority",
  "registrationRevision",
  "providerSourceRevision",
  "directParent",
]);
const REVISION = /^[0-9a-f]{40}$/;
const LOCATOR = /^fabric-locator:[a-z][a-z0-9-]{2,63}$/;
const OWNER = "fabric-server-authority";
const AUTHORITY = "fabric-immutable-registration-authority";

const unavailable = () => { throw new Error(UNAVAILABLE); };
const data = (record, key) => Object.getOwnPropertyDescriptor(record, key)?.value;

function exactRecord(value, expected) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype) return false;
  const keys = Reflect.ownKeys(value);
  return keys.length === expected.length && keys.every((key, index) =>
    typeof key === "string" && key === expected[index] &&
    Object.getOwnPropertyDescriptor(value, key)?.enumerable === true &&
    Object.getOwnPropertyDescriptor(value, key)?.get === undefined &&
    Object.getOwnPropertyDescriptor(value, key)?.set === undefined);
}

function exactArray(value, expected) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      Object.getOwnPropertySymbols(value).length !== 0 || value.length !== expected.length) return false;
  for (let index = 0; index < expected.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || descriptor.enumerable !== true || descriptor.get !== undefined ||
        descriptor.set !== undefined || descriptor.value !== expected[index]) return false;
  }
  return Reflect.ownKeys(value).every(key => key === "length" ||
    (typeof key === "string" && /^(0|[1-9][0-9]*)$/.test(key) && Number(key) < expected.length));
}

function validUtc(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().replace(".000Z", "Z") === value;
}

function validLocator(value) {
  return typeof value === "string" && LOCATOR.test(value) &&
    !/secret|token|password|keymaterial/i.test(value);
}

export function validateCanonicalProviderProjection(projection, { now = Date.now() } = {}) {
  if (!exactRecord(projection, ROOT_KEYS)) return null;
  const registrationRevision = data(projection, "registrationRevision");
  const providerSourceRevision = data(projection, "providerSourceRevision");
  const directParent = data(projection, "directParent");
  const owner = data(projection, "owner");
  const expiresAt = data(projection, "expiresAt");
  const revoked = data(projection, "revoked");
  const provenance = data(projection, "provenance");
  const locators = data(projection, "locators");
  const surfaces = data(projection, "surfaces");
  if (!REVISION.test(registrationRevision) || !REVISION.test(providerSourceRevision) ||
      directParent !== providerSourceRevision || owner !== OWNER || !validUtc(expiresAt) ||
      Date.parse(expiresAt) <= now || revoked !== false ||
      !exactRecord(provenance, PROVENANCE_KEYS) || data(provenance, "authority") !== AUTHORITY ||
      data(provenance, "registrationRevision") !== registrationRevision ||
      data(provenance, "providerSourceRevision") !== providerSourceRevision ||
      data(provenance, "directParent") !== directParent ||
      !exactRecord(locators, CANONICAL_PROVIDER_SURFACES) || !exactArray(surfaces, CANONICAL_PROVIDER_SURFACES)) return null;
  for (const surface of CANONICAL_PROVIDER_SURFACES) {
    if (!validLocator(data(locators, surface))) return null;
  }
  return Object.freeze({
    registrationRevision,
    providerSourceRevision,
    directParent,
    owner,
    expiresAt,
    revoked,
    surfaces: Object.freeze([...CANONICAL_PROVIDER_SURFACES]),
    locators: Object.freeze(Object.fromEntries(CANONICAL_PROVIDER_SURFACES.map(surface => [surface, data(locators, surface)]))),
  });
}

/** Test-only seam: validation precedes every supplied side-effect capability. */
export function buildProviderProjectionForTest(projection, effects, options) {
  const admitted = validateCanonicalProviderProjection(projection, options);
  if (!admitted || !effects || typeof effects !== "object" ||
      !["io", "listen", "credential", "transport"].every(key => typeof effects[key] === "function")) unavailable();
  return admitted;
}

/**
 * Production is intentionally parameterless: no browser or caller may select a
 * provider/backend. Physical authoritative projections are not wired yet, so
 * this refuses before listener, credential, transport, or provider construction.
 */
export function createProductionProviderProjection() {
  if (arguments.length !== 0) unavailable();
  unavailable();
}
