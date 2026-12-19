import test from "node:test";
import assert from "node:assert/strict";
import { createMvpIdentityBinding } from "../server/mvp-identity-binding.mjs";

const binding = Object.freeze({
  issuer: "https://authentik.truxonline.com/application/o/txo-fabric-webui/",
  oidcSubject: "opaque-charchess-subject",
  authentikUserUUID: "00000000-0000-4000-8000-000000000001",
  fabricUserId: "usr" + "a".repeat(32),
  tenantKey: "hairem", fabricTenantId: "TEN00001", requiredGroup: "hairem/admin",
});
const identity = Object.freeze({
  authenticated: true, verified: true,
  issuer: binding.issuer, oidcSubject: binding.oidcSubject,
  authentikUserUUID: binding.authentikUserUUID,
});

test("T0/T0.5 rejects every non-empty identity binding before a human can be recognized", () => {
  for (const bindings of [
    [binding],
    [{ ...binding, requiredGroup: "client0" }],
    [{ ...binding, tenantKey: "other" }],
    [{ ...binding, fabricTenantId: "TEN00002" }],
    [{ ...binding, fabricUserId: "synthetic" }],
    [binding, binding],
  ]) assert.throws(() => createMvpIdentityBinding({ bindings }), /MVP identity binding unavailable/);
});

test("an unenrolled T0 cell accepts empty bindings but denies every human identity", () => {
  const recognizer = createMvpIdentityBinding({ bindings: [] });
  assert.equal(recognizer.recognize(identity), null);
  assert.equal(recognizer.recognize({ ...identity, oidcSubject: "other" }), null);
});
