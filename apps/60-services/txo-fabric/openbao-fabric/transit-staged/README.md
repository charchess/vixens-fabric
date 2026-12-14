# OpenBao Fabric → Infra Transit seal (dev selected)

The development overlay selects this standalone Kustomization only for
`ServiceAccount/openbao-fabric-seal-bootstrap`. Production does not reference
it. The dev StatefulSet patch supplies the init-only JWT projection, strict
FQDN egress, memory-only token/configuration, Transit seal, and one-time
custody bootstrap; this directory deliberately remains limited to the
identity object.

## Trust/identity contract — source names, never values

- Namespace: `txo-fabric-system`; dedicated SA:
  `openbao-fabric-seal-bootstrap`, exclusive to bootstrap (never BFF,
  operator, ESO or tenant), `automountServiceAccountToken: false`.
- Init-only bound projection: file path `token`,
  `audience: https://192.168.208.221:6443`, `expirationSeconds: 600`; no projected
  token is mounted to the running Fabric server.
- The Infra role is bound only to the named namespace/SA/audience. Its policy
  permits `update` only on `transit/encrypt/txo-fabric-seal`,
  `transit/decrypt/txo-fabric-seal`, and create/update of
  immutable `kv/data/vixens/dev/fabric/vaults/openbao-fabric/generations/*`
  plus its non-secret `index`. It may read only their metadata, never a
  recovery package.
  It has no wildcard, KV read/list, `sys/*`, policy/auth/token administration,
  root/recovery authority, or unrelated Infra path.
- Infra Transit is a **seal-unwrapping dependency**, never a Fabric
  runtime KV, ESO store, ExternalSecret or tenant fallback.

## Dev implementation and acceptance boundary

The selected dev patch exchanges the bound JWT over verified Infra HTTPS, writes
the narrow Transit token only to mode-0600 memory-backed `emptyDir`, and creates
a runtime-only HCL `seal "transit"` stanza with `disable_renewal=false`. The
Infra role must issue a periodic orphan token without an explicit maximum TTL;
that external auth-role property is required for auto-unseal but cannot be
created by this source. The token never reaches a Kubernetes Secret, ConfigMap,
static source HCL, CI, logs, Raft PVC, or manifest environment.

The Cilium rule allows kube-dns plus only `openbao.truxonline.com:443`; there
is no HTTP fallback, TLS bypass, broad CIDR/DNS egress, BFF/tenant egress, or
Internet catch-all. Kubernetes NetworkPolicy limits a Pod, not an individual
container, so that restriction applies to the entire dedicated Fabric Pod.

Source rendering does not prove the renewal/re-auth lifecycle or custody.
Before calling the dev path accepted, prove OpenBao 2.6.2 renews the periodic
Transit token, the server returns Ready after a Pod restart without manual
unseal, and the authorized operator can read the recovery custody record.

## Seal migration is not initialization

See [the OpenBao Fabric operational runbook](../../../../../docs/troubleshooting/txo-fabric-openbao-bootstrap-and-restore.md)
for the separate approved migration ceremony, Raft/PVC retention,
downtime, old Shamir shares with `unseal -migrate`, automatic unseal
post-restart acceptance, recovery-key limitation and rollback stop points.

The custody record is write-only to the Fabric bootstrap identity. It is not a
runtime unseal fallback: after the one-time `operator init`, a restart obtains
only a fresh bounded Transit token and never reads recovery material from
Infra.

References:
- https://openbao.org/docs/configuration/seal/transit/
- https://openbao.org/docs/concepts/seal/#seal-migration
- https://openbao.org/docs/auth/kubernetes/
