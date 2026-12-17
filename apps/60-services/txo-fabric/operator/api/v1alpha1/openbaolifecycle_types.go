package v1alpha1

import metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

// BootstrapRequest is an immutable, cluster-scoped request for the one-time
// Fabric bootstrap. It carries only non-secret bindings; recovery material and
// root credentials are deliberately absent from this API and its status.
// +kubebuilder:object:root=true
// +kubebuilder:subresource:status
// +kubebuilder:resource:scope=Cluster,shortName=baoreq,categories=txo-fabric
// +kubebuilder:printcolumn:name="Phase",type=string,JSONPath=`.status.phase`
// +kubebuilder:printcolumn:name="Endpoint",type=string,JSONPath=`.spec.fabric.endpoint`
type BootstrapRequest struct {
	metav1.TypeMeta   `json:",inline"`
	metav1.ObjectMeta `json:"metadata,omitempty"`
	Spec              BootstrapRequestSpec   `json:"spec,omitempty"`
	Status            BootstrapRequestStatus `json:"status,omitempty"`
}

// +kubebuilder:object:root=true
type BootstrapRequestList struct {
	metav1.TypeMeta `json:",inline"`
	metav1.ListMeta `json:"metadata,omitempty"`
	Items           []BootstrapRequest `json:"items"`
}

type BootstrapRequestSpec struct {
	// RequestID is a caller-generated immutable ceremony identifier. A new ID is
	// required for a destructive reset; normal reconciliation never resets.
	// +kubebuilder:validation:Pattern=`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`
	// +kubebuilder:validation:MaxLength=63
	RequestID string                 `json:"requestId"`
	Fabric    BootstrapFabricBinding `json:"fabric"`
	Infra     InfraCustodyBinding    `json:"infra"`
	// DestructiveReset is rejected unless a separate, reviewed request supplies
	// a distinct requestId. It is not an implicit retry mechanism.
	// +optional
	DestructiveReset bool `json:"destructiveReset,omitempty"`
}

type BootstrapFabricBinding struct {
	// Endpoint is the exact HTTPS authority. Changing it after creation is a
	// terminal safety failure rather than a target migration.
	// +kubebuilder:validation:Pattern=`^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$`
	Endpoint string `json:"endpoint"`
	// TLSAuthorityRef names a pre-provisioned non-secret trust anchor reference;
	// the controller never accepts TLS skip-verify or an arbitrary CA payload.
	// +kubebuilder:validation:Pattern=`^[a-z0-9]([a-z0-9-]*[a-z0-9])?$`
	TLSAuthorityRef string `json:"tlsAuthorityRef"`
	// StorageIdentity is the immutable StatefulSet/PVC binding observed before
	// init. It prevents a request from silently moving to another data store.
	// +kubebuilder:validation:MinLength=1
	// +kubebuilder:validation:MaxLength=253
	StorageIdentity string `json:"storageIdentity"`
}

type InfraCustodyBinding struct {
	// CustodyLocator is an allowlisted metadata-only Infra locator. The
	// controller obtains a short-lived workload token; no token belongs in this CR.
	// +kubebuilder:validation:Pattern=`^[a-z0-9][a-z0-9/_-]{2,240}$`
	CustodyLocator string `json:"custodyLocator"`
	// WorkloadIdentityRef selects the sole pre-provisioned Infra auth role.
	// +kubebuilder:validation:Pattern=`^[a-z0-9]([a-z0-9-]*[a-z0-9])?$`
	WorkloadIdentityRef string `json:"workloadIdentityRef"`
}

type BootstrapRequestStatus struct {
	// +kubebuilder:validation:Enum=absent;initializing;initialized;retired;blocked
	Phase              string `json:"phase,omitempty"`
	ObservedGeneration int64  `json:"observedGeneration,omitempty"`
	// BindingDigest is a one-way digest of public immutable inputs, never root or recovery material.
	BindingDigest string `json:"bindingDigest,omitempty"`
	// ReceiptRef identifies an Infra immutable metadata-only receipt; it is never a Secret name or value.
	ReceiptRef string `json:"receiptRef,omitempty"`
	// +listType=map
	// +listMapKey=type
	Conditions []metav1.Condition `json:"conditions,omitempty"`
}

// ApplicationSecretRequest describes exactly one application-owned KV-v2 path.
// It is namespaced so its namespace is part of the authorization boundary.
// +kubebuilder:object:root=true
// +kubebuilder:subresource:status
// +kubebuilder:resource:scope=Namespaced,shortName=appsecretreq,categories=txo-fabric
// +kubebuilder:printcolumn:name="Path",type=string,JSONPath=`.spec.path`
// +kubebuilder:printcolumn:name="Phase",type=string,JSONPath=`.status.phase`
type ApplicationSecretRequest struct {
	metav1.TypeMeta   `json:",inline"`
	metav1.ObjectMeta `json:"metadata,omitempty"`
	Spec              ApplicationSecretRequestSpec   `json:"spec,omitempty"`
	Status            ApplicationSecretRequestStatus `json:"status,omitempty"`
}

// +kubebuilder:object:root=true
type ApplicationSecretRequestList struct {
	metav1.TypeMeta `json:",inline"`
	metav1.ListMeta `json:"metadata,omitempty"`
	Items           []ApplicationSecretRequest `json:"items"`
}

type ApplicationSecretRequestSpec struct {
	// BootstrapRequestRef binds the request to the sole initialized Fabric request.
	BootstrapRequestRef string `json:"bootstrapRequestRef"`
	// Application is a DNS-label identity and must equal the namespace prefix of path.
	// +kubebuilder:validation:Pattern=`^[a-z0-9]([a-z0-9-]*[a-z0-9])?$`
	Application string `json:"application"`
	// Path is exactly kv/data/apps/<namespace>/<application>; subpaths and wildcards are refused.
	// +kubebuilder:validation:Pattern=`^kv/data/apps/[a-z0-9]([a-z0-9-]*[a-z0-9])?/[a-z0-9]([a-z0-9-]*[a-z0-9])?$`
	Path string `json:"path"`
	// DatabaseRoleRef identifies the canonical CNPG DatabaseRole. It is metadata only.
	// +optional
	DatabaseRoleRef string `json:"databaseRoleRef,omitempty"`
	// WriterRequested enables a bounded create/update policy, never delete/list.
	// +optional
	WriterRequested bool `json:"writerRequested,omitempty"`
}

type ApplicationSecretRequestStatus struct {
	// +kubebuilder:validation:Enum=Pending;Ready;Blocked;Retired
	Phase              string `json:"phase,omitempty"`
	ObservedGeneration int64  `json:"observedGeneration,omitempty"`
	ESOIdentity        string `json:"esoIdentity,omitempty"`
	WriterIdentity     string `json:"writerIdentity,omitempty"`
	// +listType=map
	// +listMapKey=type
	Conditions []metav1.Condition `json:"conditions,omitempty"`
}

func init() {
	SchemeBuilder.Register(&BootstrapRequest{}, &BootstrapRequestList{}, &ApplicationSecretRequest{}, &ApplicationSecretRequestList{})
}
