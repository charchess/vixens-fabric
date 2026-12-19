const deny = () => { throw new Error("MVP identity binding unavailable"); };
const denyAll = Object.freeze({ recognize: () => null });

/**
 * Creates the only T0/T0.5 identity recognizer. This phase has no human
 * enrollment seam: the exact empty list is the sole accepted configuration
 * and its recognizer denies every supplied identity.
 */
export function createMvpIdentityBinding({ bindings } = {}) {
  if (!Array.isArray(bindings) || bindings.length !== 0) deny();
  return denyAll;
}
