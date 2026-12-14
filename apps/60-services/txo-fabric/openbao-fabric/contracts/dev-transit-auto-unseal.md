# Dev Transit auto-unseal contract

Tracked by [#169](https://github.com/charchess/vixens-fabric/issues/169).

## Purpose

`openbao-fabric` in development must initialize once and subsequently return to
`Ready` after a Pod restart without a human `unseal` operation. The only
accepted mechanism is strict-TLS Transit auto-unseal against the existing
Infra OpenBao service.

## Non-negotiable boundaries

- Development only; this contract does not alter production.
- The Fabric Raft PVC keeps its existing identity and `Retain` lifecycle.
- No recovery key, unseal share, Transit credential, CA private key or
  Kubernetes credential is committed to Git or logged.
- The Transit credential is never stored in a Kubernetes Secret, ConfigMap,
  Raft PVC, image, CI environment or normal container environment. The only
  exception is a distinct, short-lived **dev enrollment token** projected by
  Fabric's `ExternalSecret` into `external-secrets/openbao-fabric-enrollment`.
  Terraform injects only the generic `external-secrets/openbao-token` seed;
  Fabric owns the remote enrollment record, its ESO projection and lifecycle.
  The enrollment token's sole policy capability is updating the dev
  `auth/kubernetes/config` trust tuple; it cannot read KV, use Transit, manage
  auth/policy/token state, or access Fabric runtime data.
- HTTP fallback, `tls_skip_verify`, wildcard Transit/KV permissions and broad
  egress are forbidden.

## Required trust chain

1. Infra exposes a verified private HTTPS endpoint with a known hostname, SNI
   and CA chain from the Fabric Pod network.
2. The dev Cilium policy permits DNS only to kube-dns on TCP/UDP 53 and enables
   its DNS L7 parser so `openbao.truxonline.com` enters the endpoint-scoped
   FQDN cache used by the HTTPS `toFQDNs` allowlist.
3. A dedicated Fabric ServiceAccount obtains a short-lived projected JWT with
   API-server audience `https://192.168.208.221:6443`.
4. Infra Kubernetes auth binds that exact namespace, ServiceAccount and
   audience to a dedicated policy.
5. That policy permits only `update` on
 `transit/encrypt/txo-fabric-seal` and `transit/decrypt/txo-fabric-seal`,
   plus create/update of immutable generation records below
   `kv/data/vixens/dev/fabric/vaults/openbao-fabric/generations/*`, and the
   bounded CAS update of its non-secret `index`. It may read only the matching
   KV metadata, never recovery data.
6. The running Fabric server uses a memory-backed, mode-0600 bootstrap
   credential obtained by the init-only exchange; it is renewable and never
   persisted in the Raft volume. The externally managed Kubernetes auth role
   must issue an orphan periodic token with no explicit maximum TTL.
7. Before the StatefulSet is applied, Fabric's `ExternalSecret` resolves the
   separate enrollment token through the existing ESO/OpenBao connection. Its
   subsequent Fabric-owned Argo `PreSync` Job in the pre-existing
   `external-secrets` namespace uses that projection over strict HTTPS/SNI to
   replace only the Infra Kubernetes-auth host and CA with the current dev API
   tuple. It mounts no Kubernetes API token, runs only in development, and is
   removed after success. Terraform remains owner only of the out-of-Git
   generic bootstrap Secret; GitOps owns the Fabric enrollment identity,
   projection, action and lifecycle.

## One-time initialization and acceptance

Initialization is a separate custody ceremony. Its recovery material remains
outside Kubernetes and Git. Once initialized, acceptance requires:

1. Fabric OpenBao reports `initialized=true`, `sealed=false`, then `Ready`.
2. A controlled StatefulSet Pod restart reaches `Ready` automatically.
3. The Fabric Application is `Synced / Healthy`.
4. The dedicated identity is proven denied for KV, `sys/*`, policy/auth/token
   administration, unrelated Transit keys and invalid JWT/audience inputs.

No source PR may claim this contract is implemented until those runtime proofs
exist.

## Custody boundary

The custody record is not an auto-unseal input.  The runtime identity may
create the record exactly once during an empty-PVC initialization, but it has
no read/list capability and the Fabric Pod never reads recovery material at
startup.  Normal restart recovery uses only the short-lived Transit identity.
The record carries only the versioned vault/seal metadata and the initialization
response; it is break-glass custody in Infra, not an ESO source or tenant
secret plane.
