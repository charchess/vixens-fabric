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
 * Creates the only T0/T0.5 identity recognizer. This phase has no human
 * enrollment seam: the exact empty list is the sole accepted configuration
 * and its recognizer denies every supplied identity.
 */
export function createMvpIdentityBinding({ bindings, cellContract } = {}) {
  if (cellContract !== undefined && !isDeclaredT0Cell(cellContract)) deny();
  if (!Array.isArray(bindings) || bindings.length !== 0) deny();
  return denyAll;
}
