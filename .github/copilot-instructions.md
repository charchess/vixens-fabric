# Fabric architecture review

Review every pull request for lifecycle, ownership, convergence, and operational completeness. Treat these as architecture findings, not style preferences.

## Reconciliation ownership

- A deployable root is a reconciliation boundary. Do not accept a new root merely because it has a new folder, chart, version suffix, application name, or label.
- Flag a high-risk **competing ownership** finding when a new or changed root appears to replace, duplicate, or concurrently manage an existing capability, Kubernetes identity, Argo Application, endpoint, DNS name, workload identity, persistent volume, secret path, SecretStore, Terraform resource, or state backend.
- Prefer evolving the existing component in place. Accept temporary coexistence only when the change explicitly identifies source, target, ownership handoff, rollback, exit condition, and removal of the old path.
- Flag versioned, copied, replacement, parallel, next, rewrite, or legacy-looking component roots unless the PR explains why a genuinely independent boundary is required.

## Convergence and idempotence

- Flag any change likely to produce a different desired state from identical Git input: timestamps, random values, nonces, unstable suffixes, `generateName`, unpinned mutable references, or generated identifiers without a stable identity.
- Flag scripts, Jobs, hooks, and controllers that create or mutate external state without first handling the existing state safely.
- Distinguish static determinism proven by source/rendering from runtime idempotence that requires an environment-level test.

## GitOps versus maintenance

- GitOps manifests must declare a stable desired state. Flag imperative maintenance hidden in GitOps paths, including delete, patch, apply, sync, copy, export, import, reset, or repair operations.
- Flag Jobs or hooks that transfer or promote data, secrets, configuration, or state between environments. Promotion must use reviewed immutable artifacts, not cluster-to-cluster copying.
- A Job is acceptable only for bootstrap or a bounded component-definition migration. It must state its source, target, preconditions, rollback, exit condition, and retirement path.

## Operational completeness

- For every stateful, security-sensitive, or operator-managed component, check that the PR preserves a complete lifecycle: bootstrap or state attachment, normal operator access, recovery after restart/loss, rotation or revocation when applicable, and clean retirement.
- Never request secret values, recovery material, private keys, root tokens, kubeconfigs, or credentials in Git. Review references, identities, least-privilege permissions, and declared secret paths instead.

## Review output

Classify each substantive finding as one of: competing ownership, non-convergence risk, GitOps/maintenance boundary breach, unbounded migration, incomplete operational lifecycle, or architecture decision needed.
State the affected resources or paths, the concrete risk, and the smallest corrective direction. Do not present speculative concerns as proven defects.
