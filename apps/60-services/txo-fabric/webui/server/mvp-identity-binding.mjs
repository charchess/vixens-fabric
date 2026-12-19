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
  Array.isArray(contract.selectedApplications) &&
  contract.selectedApplications.length === 2 && contract.selectedApplications[0] === "txo-fabric" &&
  contract.selectedApplications[1] === "txo-fabric-openfga-database";

/**
 * Creates the only accepted MVP global identity recognizer. A T0/T0.5 cell
 * deliberately accepts an empty provisioned binding list only as a deny-all
 * recognizer: it can render and validate the cell contract without admitting
 * any human identity. Any non-empty list remains a single exact binding.
 */
export function createMvpIdentityBinding({ bindings, cellContract } = {}) {
  // A declared CellContractReady T0/T0.5 composition owns the binding list.
  // It has exactly one legal value: the contract's own empty deny-all array.
  if (cellContract !== undefined) {
    if (!isDeclaredT0Cell(cellContract) || bindings !== cellContract.identityBindings) deny();
    return denyAll;
  }
  if (!Array.isArray(bindings)) deny();
  if (bindings.length === 0) return denyAll;
  if (bindings.length !== 1) deny();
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
