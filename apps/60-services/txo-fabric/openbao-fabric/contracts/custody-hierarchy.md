# OpenBao Fabric custody hierarchy

## Authority split

Fabric owns the lifecycle, Raft data, audit sink, policies and tenant secret
plane of `openbao-fabric`. OpenBao Infra is not a Fabric data plane or tenant
secret fallback. It supplies only the narrow Transit seal dependency and
break-glass recovery custody.

```text
OpenBao Infra
  transit/keys/txo-fabric-seal
  kv/vixens/dev/fabric/vaults/openbao-fabric/index
  kv/vixens/dev/fabric/vaults/openbao-fabric/generations/<cluster-id>
      -> OpenBao Fabric Raft/audit and tenant secret plane
```

## Record contract

An empty-PVC initialization creates an immutable KV v2 generation whose name is
the new OpenBao `cluster_id`; it is not an incrementing filename. The
non-secret `index` then advances with a CAS version to point at that generation.
The generation record contains:

- `schema_version=2`;
- `vault_id=openbao-fabric` and `environment=dev`;
- `seal_type=transit` and `transit_key_ref=txo-fabric-seal`;
- `custody_class=break-glass-only`;
- the OpenBao initialization response as `recovery.json`.

The index contains only `schema_version`, `vault_id`, `active_generation`,
`active_vault_id` and `custody_class`. It contains no recovery material. A
restart of the same Raft PVC never enters this flow. A truly new vault creates
a new immutable generation; failed pre-index writes can be resumed by metadata
lookup without reading the recovery package.

The initialization response is secret custody. It must never enter Git,
Kubernetes Secrets, ConfigMaps, ESO, logs, a PVC, a container environment or a
tenant record.

## Runtime prohibition

The Fabric bootstrap identity can create generations and read only the
non-secret index/generation metadata; it cannot read or list recovery data.
The Fabric Pod never reads recovery material for startup, restart or
auto-unseal. Transit auto-unseal uses the short-lived, renewable identity in
the memory-backed seal configuration.

## Existing-vault migration boundary

The currently initialized Fabric vault retains its legacy v1 custody record.
It is not rewritten by this contract. A new v2 recovery package for that vault
requires a separately authorized recovery-key rekey ceremony, recipient and
access review, secret-safe audit proof, CAS read-back and a controlled restart
proof. It is not a GitOps rollout operation.