# OpenBao Fabric — private GitOps substrate and dev Transit auto-unseal (#169)

**Current source-only increment:** the development overlay now initializes an
empty Fabric Raft store once and subsequently uses strict-TLS Infra Transit
auto-unseal. It is source preparation only: no manifest is applied, no
OpenBao instance is initialized by this change, and production remains on the
existing Shamir configuration.

## Dev Transit bootstrap and recovery custody

The dev overlay selects the dedicated
`ServiceAccount/openbao-fabric-seal-bootstrap` with automatic token mounting
disabled. Only the `transit-login` init container mounts a projected JWT with
the dev API-server audience (`https://192.168.208.221:6443`) and a 600-second expiry. It exchanges that
JWT with Infra Kubernetes auth for the dedicated policy, then writes the
resulting Transit token and rendered server HCL to mode-0600
`emptyDir.medium: Memory` files. The Infra role must issue a periodic orphan
Transit token with no explicit maximum TTL; the committed source cannot create
that role property. No Secret, ConfigMap, Raft PVC, image, static environment
value or Git source carries that credential.

The generated HCL supplies only the verified `https://openbao.truxonline.com:443`
endpoint, SNI `openbao.truxonline.com`, Transit mount `transit/`, key
`txo-fabric-seal`, `disable_renewal = false`, and
`tls_skip_verify = false`. A scoped Cilium policy allows only kube-dns and
that FQDN on TCP/443; it contains no CIDR, broad egress, HTTP fallback, or
other Fabric client grant.

After the server is reachable, the custody sidecar checks whether it is
already initialized. An initialized PVC is restart-only: it never calls
`operator init`, unseal, rekey, or reads recovery material. On an empty PVC,
it initializes with five recovery shares and threshold three, then writes the
single JSON response once (`cas=0`) to the Infra KV v2 path
`vixens/dev/fabric/vaults/openbao-fabric/generations/<cluster-id>`; that path
is outside Kubernetes and Git. The non-secret sibling `index` points to the
active immutable generation using a CAS update. The generation carries
`schema_version=2`, the logical vault identifier, environment, seal type,
Transit-key reference and `custody_class=break-glass-only` alongside the
initialization response. The sidecar retries custody/index write failures while
holding the response only in process memory.

The prior v1 record at
`vixens/dev/apps/60-services/txo-fabric/openbao-fabric-recovery` is legacy
custody for the current initialized vault. It is not overwritten or read by a
workload. Migrating its recovery material requires a separate, explicitly
authorized recovery-key ceremony; ordinary GitOps convergence must not rotate,
read, copy, or delete it.

There is no atomic OpenBao-init plus remote-custody transaction. A Pod/node
loss after OpenBao has committed initialization but before the KV write
succeeds can leave retained state without recoverable material. Treat that as
an explicit stop condition: do not reinitialize, unseal, or delete the PVC;
require an approved destructive-recovery decision. Runtime acceptance still
requires the custody record read-back by an authorized operator, positive
initialization/Ready evidence, a controlled Pod restart proving automatic
unseal, and negative Infra-policy tests.

## Production boundary

`overlays/prod` does not select the ServiceAccount, projected JWT, Transit
seal, custody sidecar, memory token, or Cilium FQDN policy. It remains Shamir
until a separate production-approved migration.

## Namespace-local trust chain and rollout boundaries

- Four cert-manager objects live **only in `txo-fabric-system`**:
  `Issuer/openbao-fabric-selfsigned` bootstraps
  `Certificate/openbao-fabric-ca` (a self-signed CA stored by cert-manager
  as a namespace Secret); `Issuer/openbao-fabric-ca-issuer` signs
  `Certificate/openbao-fabric-tls`. Only cert-manager creates the
  corresponding CA and leaf TLS Secrets. **Neither certificate nor key
  material is committed in Git**. No ACME/public DNS issuer is used.
- The leaf `secretName: openbao-fabric-tls` has precisely four Service DNS
  SANs: `openbao-fabric`, `openbao-fabric.txo-fabric-system`,
  `openbao-fabric.txo-fabric-system.svc`, and
  `openbao-fabric.txo-fabric-system.svc.cluster.local`. The configured API
  identity is `https://openbao-fabric.txo-fabric-system.svc:8200`.
  Future consumers must receive and validate the **internal CA trust
  bundle in their own separately approved workstream**; no bypass of TLS
  verification is authorized here.
- Pod uses `openbao-fabric-tls` exclusively as a **read-only mounted
  Secret volume** at `/openbao/tls`, with rootless UID 100/GID 1000/fsGroup
  1000 and restrictive volume modes. The HCL references the mounted
  `tls.crt`/`tls.key` paths; neither appears as inline content.
  HTTPS readiness remains `/v1/sys/health` on port 8200; no liveness
  restart loop or alternate public listener is introduced.
- **Precondition for future approved GitOps rollout:** cert-manager and its
  CRDs/controllers operational, CA Issuer Ready, leaf Certificate Ready,
  generated `openbao-fabric-tls` present and readable by UID 100/GID 1000.
  Issuance is asynchronous. If the TLS Secret does not exist, the
  StatefulSet **fails closed** at mount/start rather than exposing HTTP.
  Promotion of this source would roll an already unsealed Raft server:
  the operator must plan a reversible single-pod maintenance window and
  physical HTTPS/permissions/health checks. No rollout is requested here.
  CA renewal/rotation, trust distribution and disaster restoration of
  cert-manager-generated CA custody require an explicitly reviewed
  operational procedure before clients are enabled.

## Retained private substrate and non-goals

- One `quay.io/openbao/openbao:2.6.2` StatefulSet and single-node Raft on
  `data-openbao-fabric-0`, 5Gi RWO `truenas-iscsi-retain`,
  claim retention policy Retain/Retain. **Never delete/prune PVC/PV.**
  Dev-only initialization and Transit auto-unseal are limited to the custody
  contract above; HA and forced scheduling are not introduced.
- Private `Service/openbao-fabric` ClusterIP TCP/8200, exact-selector
  NetworkPolicy with `ingress: []` and dev egress constrained by the Cilium
  Transit rule. No Hermes/BFF/browser/bridge connectivity.
- `runAsNonRoot=true`, numeric UID 100, GID 1000, fsGroup 1000,
  seccomp RuntimeDefault, drop ALL, no privilege escalation, read-only
  rootfs and writable `emptyDir` scratch at `/tmp`. Pod token automount remains
  disabled; only the init-only projected seal JWT is mounted.
- Existing Infra `ClusterSecretStore/openbao` and four historical TXO
  ExternalSecrets remain **unaltered**. Neither this TLS Secret nor the CA
  is an OpenBao runtime credential or an ESO Fabric store. No Infra fallback.
  `TXO_FABRIC_PRIVATE_BRIDGE_ENABLED=false` and
  `TXO_WEBUI_BFF_BROWSER_ENABLED=false` remain in force.

## Audit acceptance contract — documented, not installed

Before a future credential-bearing activation, a **separately approved
custody ceremony outside Git/CI** must activate a secret-safe OpenBao audit
device with `log_raw=false` (default; enforce explicitly) so sensitive
request/response fields are HMAC-obfuscated. An audit PVC **separate from
Raft data**, backed by `Retain`, must be installed and capacity-tested
before the audit gate can be accepted. Audit access is forbidden to all
ordinary Fabric workloads; only separately authorized custody operators
may manage/review the sink.

Proposed, **not implemented** acceptance thresholds: rotation daily or
100 MiB per file (whichever first); 30-day retention with securely managed
offsite copies and access audit; warning above 80% capacity, critical at
90%, stop new credential issuance/fail closed at 95% or write failure
rather than silently discard audit. Define and exercise a saturation,
rotation, recovery and read-back runbook before storing any real
credentials. No audit device, mount, PVC, sidecar, sink, egress or
credential is created by this source increment.

## Future gates

- Internal CA trust and HTTPS behavior must be physically verified after
  an explicitly authorized GitOps release, with no client activation.
- Credential-bearing Fabric ESO, workload authentication, per-tenant roles,
  audit device and the browser/Hermes/BFF bridge remain separate reviewed
  tasks. See [ADR-041](../../../../docs/adr/041-separate-openbao-fabric-secret-plane.md).
- [#4049](https://github.com/charchess/vixens/issues/4049) requires
  independent native Raft snapshot, encrypted replication and successful
  isolated restore **before any real Fabric runtime/tenant credential**.
- [Bootstrap and restore runbook](../../../../docs/troubleshooting/txo-fabric-openbao-bootstrap-and-restore.md)
  and [tenant provisioning contract](contracts/tenant-provisioning-boundary.md)
  remain authoritative for later phases. Reference-only
  `policies/*.hcl.example` are not installed. #3728 stays open until
  its full runtime/tenant/audit/recovery acceptance.
