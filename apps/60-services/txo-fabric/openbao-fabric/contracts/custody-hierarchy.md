# OpenBao Fabric custody hierarchy

## Authority split

Fabric owns the lifecycle, Raft data, audit sink, policies and tenant secret
plane of `openbao-fabric`. OpenBao Infra is not a Fabric data plane or tenant
secret fallback. It supplies only the narrow Transit seal dependency and
break-glass recovery custody.

```text
OpenBao Infra
  transit/keys/txo-fabric-seal
  kv/vixens/dev/fabric/vaults/openbao-fabric/recovery-v2
      -> OpenBao Fabric Raft/audit and tenant secret plane
```

## Record contract

The dev record is created once with KV v2 CAS=0 on an empty-PVC
initialization. It contains:

- `schema_version=2`;
- `vault_id=openbao-fabric` and `environment=dev`;
- `seal_type=transit` and `transit_key_ref=txo-fabric-seal`;
- `custody_class=break-glass-only`;
- the OpenBao initialization response as `recovery.json`.

The initialization response is secret custody. It must never enter Git,
Kubernetes Secrets, ConfigMaps, ESO, logs, a PVC, a container environment or a
tenant record.

## Runtime prohibition

The Fabric bootstrap identity can create the exact record but cannot read or
list it. The Fabric Pod never reads recovery material for startup, restart or
auto-unseal. Transit auto-unseal uses the short-lived, renewable identity in
the memory-backed seal configuration.

## Existing-vault migration boundary

The currently initialized Fabric vault retains its legacy v1 custody record.
It is not rewritten by this contract. A new v2 recovery package for that vault
requires a separately authorized recovery-key rekey ceremony, recipient and
access review, secret-safe audit proof, CAS read-back and a controlled restart
proof. It is not a GitOps rollout operation.