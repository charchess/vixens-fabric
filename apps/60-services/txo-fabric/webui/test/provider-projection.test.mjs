import test from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_PROVIDER_SURFACES,
  buildProviderProjectionForTest,
  createProductionProviderProjection,
  validateCanonicalProviderProjection,
} from "../server/provider-projection.mjs";
import { createProductionResponsesComposition } from "../server/production-responses-composition.mjs";

const now = Date.parse("2026-12-21T12:30:00Z");
const surfaces = [
  "resolveCanonicalTenant",
  "resolveCanonicalAgent",
  "verifyEndpoint",
  "authorize",
  "readScopedCredential",
  "deriveConversationKey",
  "listTenantAgents",
];

test("projection surface is exactly the seven existing server-owned BFF interfaces", () => {
  assert.deepEqual(CANONICAL_PROVIDER_SURFACES, surfaces);
});

function projection() {
  return {
    registrationRevision: "a".repeat(40),
    providerSourceRevision: "b".repeat(40),
    directParent: "b".repeat(40),
    owner: "fabric-server-authority",
    expiresAt: "2027-12-21T12:30:00Z",
    revoked: false,
    provenance: {
      authority: "fabric-immutable-registration-authority",
      registrationRevision: "a".repeat(40),
      providerSourceRevision: "b".repeat(40),
      directParent: "b".repeat(40),
    },
    locators: Object.fromEntries(surfaces.map(surface => [
      surface,
      `fabric-locator:${surface.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`,
    ])),
    surfaces: [...surfaces],
  };
}

function effects() {
  const calls = { io: 0, listen: 0, credential: 0, transport: 0 };
  return {
    calls,
    io() { calls.io++; },
    listen() { calls.listen++; },
    credential() { calls.credential++; },
    transport() { calls.transport++; },
  };
}

function assertDeniedBeforeEffects(value, label) {
  const sideEffects = effects();
  assert.throws(() => buildProviderProjectionForTest(value, sideEffects, { now }), /providers unavailable/, label);
  assert.deepEqual(sideEffects.calls, { io: 0, listen: 0, credential: 0, transport: 0 }, label);
}

test("complete exactly-versioned non-revoked canonical projection validates without I/O", () => {
  const sideEffects = effects();
  const admitted = buildProviderProjectionForTest(projection(), sideEffects, { now });
  assert.deepEqual(admitted, Object.freeze({
    registrationRevision: "a".repeat(40),
    providerSourceRevision: "b".repeat(40),
    directParent: "b".repeat(40),
    owner: "fabric-server-authority",
    expiresAt: "2027-12-21T12:30:00Z",
    revoked: false,
    surfaces: Object.freeze([...surfaces]),
    locators: Object.freeze(Object.fromEntries(surfaces.map(surface => [
      surface,
      `fabric-locator:${surface.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`,
    ]))),
  }));
  assert.deepEqual(sideEffects.calls, { io: 0, listen: 0, credential: 0, transport: 0 });
});

for (const [label, mutate] of [
  ["absent projection", () => undefined],
  ["unknown own property", value => { value.unexpected = true; return value; }],
  ["non-enumerable own property", value => { Object.defineProperty(value, "hidden", { value: true }); return value; }],
  ["Symbol property", value => { value[Symbol("hidden")] = true; return value; }],
  ["ambiguous provenance", value => { value.provenance.alternateAuthority = "forged"; return value; }],
  ["divergent provenance", value => { value.provenance.directParent = "c".repeat(40); return value; }],
  ["ambiguous direct parent", value => { value.directParent = "c".repeat(40); return value; }],
  ["wrong owner", value => { value.owner = "browser-selected-backend"; return value; }],
  ["calendar-invalid expiry", value => { value.expiresAt = "2027-02-30T12:30:00Z"; return value; }],
  ["expired projection", value => { value.expiresAt = "2026-12-21T12:29:59Z"; return value; }],
  ["missing revocation", value => { delete value.revoked; return value; }],
  ["non-boolean revocation", value => { value.revoked = "false"; return value; }],
  ["secret locator", value => { value.locators.readScopedCredential = "fabric-locator:secret-openbao-path"; return value; }],
  ["serialized key material", value => { value.locators.deriveConversationKey = '{"keyMaterial":"not-a-secret"}'; return value; }],
  ["unknown surface", value => { value.surfaces[0] = "browserSelectBackend"; return value; }],
  ["additional surface", value => { value.surfaces.push("browserSelectBackend"); return value; }],
]) {
  test(`rejects ${label} before I/O, listen, credential read, or transport`, () => {
    const source = projection();
    assertDeniedBeforeEffects(mutate(source), label);
  });
}

test("actual production Responses factory remains parameterless and fail-closed", () => {
  assert.throws(() => createProductionResponsesComposition(), /providers unavailable/);
});

test("production factory rejects caller-supplied backend selection", () => {
  assert.throws(() => createProductionProviderProjection(), /providers unavailable/);
  assert.throws(() => createProductionProviderProjection({ backend: "browser-selected" }), /providers unavailable/);
});
