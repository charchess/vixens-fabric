---
applyTo: "apps/**/*.{yaml,yml},argocd/**/*.{yaml,yml},**/kustomization.yaml,**/kustomization.yml,**/*.tf,**/Chart.yaml,**/values*.yaml,**/values*.yml"
---

# GitOps topology review

For manifests, charts, Kustomize, Argo, and Terraform changes, prioritize resource ownership and convergence over formatting.

- Compare the change with existing roots and flag overlapping ownership of resource identity, storage, endpoint, workload identity, secret reference, Argo Application, or Terraform state.
- Require names and render output to remain deterministic. Flag random generation, time-based values, mutable tags, and reconciliation-time creation without a stable identity.
- Treat hooks and Jobs as exceptional. Flag imperative maintenance, cross-environment transfer, or promotion hidden inside declarative delivery paths.
- For a transition, require an explicit source, target, preconditions, rollback, exit condition, and retirement of the superseded path.
- For stateful or secure components, check bootstrap, recovery, operator access, rotation/revocation where applicable, and retirement references. Never expect secret values in source control.
