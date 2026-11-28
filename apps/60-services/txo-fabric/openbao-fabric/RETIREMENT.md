# OpenBao Fabric legacy desired-state retirement

Status: source-only retirement.

The former `openbao-fabric-v2-phase0` and `openbao-fabric-v2-phase1` desired-state trees are retired from source. `openbao-fabric` is the sole Fabric OpenBao component identity.

No PVC/PV prune or deletion is authorized by this source change. The canonical retained data and audit PVC manifests keep `Prune=false,Delete=false`; this change does not add an Argo application, sync option, hook, migration, or runtime action.

Any legacy resource removal or recreation is an Electra destructive-recreation phase. It requires a separate runtime decision and evidence; it is not a Git migration or preservation procedure.

No migration or preservation of legacy OpenBao state is defined here.
