const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SUBJECT = /^[!-~]{1,255}$/;
const USER = /^usr[0-9a-f]{32}$/;
const deny = () => { throw new Error("MVP identity binding unavailable"); };
const denyAll = Object.freeze({ recognize: () => null });
const isDeclaredT0Cell = (contract) =>
  !!contract && typeof contract === "object" && !Array.isArray(contract) &&
  Object.keys(contract).sort().join(",") === "humanAdmission,identityBindings,schemaVersion,scope,selectedApplications,status" &&
  contract.schemaVersion === 1 && contract.status === "CellContractReady" &&
  contract.scope === "T0/T0.5" && contract.humanAdmission === "denied" &&
  Array.isArray(contract.identityBindings) && contract.identityBindings.length === 0 &&
  Array.isArray(contract.selectedApplications) && contract.selectedApplications.length === 2 &&
  contract.selectedApplications[0] === "txo-fabric" &&
  contract.selectedApplications[1] === "txo-fabric-openfga-database";

/**
 * Creates the recognized identity boundary. T0/T0.5 is explicit: it accepts
 * only the reviewed empty binding list and returns a recognizer that denies
 * every human. The legacy tuple path is retained for non-T0 callers.
 */
export function createMvpIdentityBinding({ bindings, cellContract } = {}) {
  if (cellContract !== undefined) {
    if (!isDeclaredT0Cell(cellContract) || !Array.isArray(bindings) || bindings.length !== 0) deny();
    return denyAll;
  }
  if (!Array.isArray(bindings) || bindings.length !== 1) deny();
  const [binding] = bindings;
  if (!binding || typeof binding !== "object" || Array.isArray(binding) ||
      Object.keys(binding).sort().join(",") !== "authentikUserUUID,fabricTenantId,fabricUserId,issuer,oidcSubject,requiredGroup,tenantKey" ||
      typeof binding.issuer !== "string" || !binding.issuer.startsWith("https://") ||
      typeof binding.oidcSubject !== "string" || !SUBJECT.test(binding.oidcSubject) ||
      typeof binding.authentikUserUUID !== "string" || !UUID.test(binding.authentikUserUUID) ||
      typeof binding.fabricUserId !== "string" || !USER.test(binding.fabricUserId) ||
      binding.tenantKey !== "hairem" || binding.fabricTenantId !== "TEN00001" ||
      binding.requiredGroup !== "hairem/admin") deny();
  const canonical = Object.freeze({
    authenticated: true, verified: true,
    issuer: binding.issuer, oidcSubject: binding.oidcSubject,
    authentikUserUUID: binding.authentikUserUUID,
    fabricUserId: binding.fabricUserId, tenantKey: binding.tenantKey,
    fabricTenantId: binding.fabricTenantId, requiredGroup: binding.requiredGroup,
  });
  return Object.freeze({
    recognize(identity) {
      if (!identity || typeof identity !== "object" || Array.isArray(identity) ||
          identity.authenticated !== true || identity.verified !== true ||
          identity.issuer !== canonical.issuer || identity.oidcSubject !== canonical.oidcSubject ||
          identity.authentikUserUUID !== canonical.authentikUserUUID ||
          identity.tenantKey !== undefined || identity.fabricUserId !== undefined) return null;
      return canonical;
    },
  });
}
