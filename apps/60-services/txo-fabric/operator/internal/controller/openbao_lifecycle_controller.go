package controller

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	fabricv1alpha1 "github.com/charchess/vixens/apps/60-services/txo-fabric/operator/api/v1alpha1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	apiMeta "k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/types"
	ctrl "sigs.k8s.io/controller-runtime"
	"sigs.k8s.io/controller-runtime/pkg/client"
)

// LifecycleBackend is deliberately narrow. Implementations obtain short-lived
// Infra workload credentials internally and must never return root/recovery data
// to the reconciler, status, events or logs.
type LifecycleBackend interface {
	Inspect(ctx context.Context, endpoint, storageIdentity string) (initialized bool, stable bool, err error)
	Acquire(ctx context.Context, requestID, digest string) (won bool, err error)
	InitializeAndCustody(ctx context.Context, requestID string, fabric fabricv1alpha1.BootstrapFabricBinding, infra fabricv1alpha1.InfraCustodyBinding) (receiptRef string, err error)
	ProvisionApplication(ctx context.Context, requestID, namespace string, spec fabricv1alpha1.ApplicationSecretRequestSpec) (esoIdentity, writerIdentity string, err error)
	RetireApplication(ctx context.Context, requestID, namespace string, spec fabricv1alpha1.ApplicationSecretRequestSpec) error
}

// DisabledLifecycleBackend is the production default until the reviewed Infra
// workload-identity transport is configured. Fail closed is intentional.
type DisabledLifecycleBackend struct{}

func (DisabledLifecycleBackend) Inspect(context.Context, string, string) (bool, bool, error) {
	return false, false, fmt.Errorf("lifecycle backend is not configured")
}
func (DisabledLifecycleBackend) Acquire(context.Context, string, string) (bool, error) {
	return false, fmt.Errorf("lifecycle backend is not configured")
}
func (DisabledLifecycleBackend) InitializeAndCustody(context.Context, string, fabricv1alpha1.BootstrapFabricBinding, fabricv1alpha1.InfraCustodyBinding) (string, error) {
	return "", fmt.Errorf("lifecycle backend is not configured")
}
func (DisabledLifecycleBackend) ProvisionApplication(context.Context, string, string, fabricv1alpha1.ApplicationSecretRequestSpec) (string, string, error) {
	return "", "", fmt.Errorf("lifecycle backend is not configured")
}
func (DisabledLifecycleBackend) RetireApplication(context.Context, string, string, fabricv1alpha1.ApplicationSecretRequestSpec) error {
	return fmt.Errorf("lifecycle backend is not configured")
}

const (
	canonicalBootstrapRequestName = "openbao-fabric-v2"
	canonicalOpenBaoEndpoint      = "https://openbao-fabric-v2.txo-fabric-system.svc:8200"
	canonicalOpenBaoStorage       = "pvc/openbao-fabric-v2-raft"
)

type BootstrapRequestReconciler struct {
	client.Client
	Scheme  *runtime.Scheme
	Backend LifecycleBackend
}

// +kubebuilder:rbac:groups=fabric.truxonline.io,resources=bootstraprequests,verbs=get;list;watch
// +kubebuilder:rbac:groups=fabric.truxonline.io,resources=bootstraprequests/status,verbs=get;update;patch
// +kubebuilder:rbac:groups=fabric.truxonline.io,resources=applicationsecretrequests,verbs=get;list;watch

func (r *BootstrapRequestReconciler) Reconcile(ctx context.Context, req ctrl.Request) (ctrl.Result, error) {
	var request fabricv1alpha1.BootstrapRequest
	if err := r.Get(ctx, req.NamespacedName, &request); err != nil {
		return ctrl.Result{}, client.IgnoreNotFound(err)
	}
	// A completed request carries the only durable receipt and is safe to resume
	// as a no-I/O terminal status. Blocked/retired requests are terminal too.
	if request.Status.Phase == "initialized" || request.Status.Phase == "retired" || request.Status.Phase == "blocked" {
		return ctrl.Result{}, nil
	}
	if request.Name != canonicalBootstrapRequestName || request.Spec.Fabric.Endpoint != canonicalOpenBaoEndpoint || request.Spec.Fabric.StorageIdentity != canonicalOpenBaoStorage {
		return r.stopBootstrap(ctx, &request, "NonCanonicalTarget", "bootstrap is limited to the canonical openbao-fabric-v2 service and storage instance")
	}
	var requests fabricv1alpha1.BootstrapRequestList
	if err := r.List(ctx, &requests); err != nil {
		return ctrl.Result{}, err
	}
	for _, existing := range requests.Items {
		if existing.Name != request.Name && existing.Spec.RequestID == request.Spec.RequestID {
			return r.stopBootstrap(ctx, &request, "DuplicateRequestID", "another BootstrapRequest already uses this immutable ceremony identifier")
		}
	}
	digest := bootstrapBindingDigest(request.Spec)
	if request.Status.Phase == "initializing" {
		return r.stopBootstrap(ctx, &request, "ReplayRefused", "an initializing request has no durable custody receipt; automatic replay is forbidden")
	}
	if request.Status.BindingDigest != "" && request.Status.BindingDigest != digest {
		return r.stopBootstrap(ctx, &request, "BindingChanged", "immutable endpoint, storage, custody or request binding changed")
	}
	if request.Spec.DestructiveReset {
		return r.stopBootstrap(ctx, &request, "ResetRequiresSeparateController", "destructive reset is not supported by normal bootstrap reconciliation")
	}
	if request.Spec.RequestID == "" || request.Spec.Fabric.Endpoint == "" || request.Spec.Fabric.StorageIdentity == "" || request.Spec.Infra.CustodyLocator == "" {
		return r.stopBootstrap(ctx, &request, "InvalidBinding", "required non-secret bootstrap binding is incomplete")
	}
	backend := r.Backend
	if backend == nil {
		backend = DisabledLifecycleBackend{}
	}
	initialized, stable, err := backend.Inspect(ctx, request.Spec.Fabric.Endpoint, request.Spec.Fabric.StorageIdentity)
	if err != nil {
		return r.stopBootstrap(ctx, &request, "PreflightFailed", "strict endpoint/storage preflight failed")
	}
	if initialized {
		return r.stopBootstrap(ctx, &request, "AlreadyInitialized", "target was already initialized; automatic re-init is forbidden")
	}
	if !stable {
		return r.stopBootstrap(ctx, &request, "AmbiguousTarget", "endpoint or storage readback is ambiguous")
	}
	request.Status.Phase = "initializing"
	request.Status.BindingDigest = digest
	request.Status.ObservedGeneration = request.Generation
	setLifecycleCondition(&request.Status.Conditions, request.Generation, "BootstrapSafe", metav1.ConditionTrue, "PreflightPassed", "exact endpoint and storage binding are uninitialized and stable")
	if err := r.Status().Update(ctx, &request); err != nil {
		return ctrl.Result{}, err
	}
	won, err := backend.Acquire(ctx, request.Spec.RequestID, digest)
	if err != nil {
		return r.stopBootstrap(ctx, &request, "CASFailed", "external custody lock/CAS could not be acquired")
	}
	if !won {
		return r.stopBootstrap(ctx, &request, "CASLost", "another request owns this immutable bootstrap binding")
	}
	receipt, err := backend.InitializeAndCustody(ctx, request.Spec.RequestID, request.Spec.Fabric, request.Spec.Infra)
	if err != nil {
		return r.stopBootstrap(ctx, &request, "BootstrapIncomplete", "init/custody/root-revocation sequence did not complete; no automatic retry")
	}
	if receipt == "" {
		return r.stopBootstrap(ctx, &request, "ReceiptMissing", "custody sequence returned no metadata-only receipt")
	}
	request.Status.Phase = "initialized"
	request.Status.ReceiptRef = receipt
	request.Status.ObservedGeneration = request.Generation
	setLifecycleCondition(&request.Status.Conditions, request.Generation, "RootRetired", metav1.ConditionTrue, "VerifiedByBackend", "custody receipt confirms root was revoked before initialized")
	if err := r.Status().Update(ctx, &request); err != nil {
		return ctrl.Result{}, err
	}
	return ctrl.Result{}, nil
}

func (r *BootstrapRequestReconciler) stopBootstrap(ctx context.Context, request *fabricv1alpha1.BootstrapRequest, reason, message string) (ctrl.Result, error) {
	request.Status.Phase = "blocked"
	request.Status.ObservedGeneration = request.Generation
	setLifecycleCondition(&request.Status.Conditions, request.Generation, "BootstrapSafe", metav1.ConditionFalse, reason, message)
	return ctrl.Result{}, r.Status().Update(ctx, request)
}
func (r *BootstrapRequestReconciler) SetupWithManager(mgr ctrl.Manager) error {
	return ctrl.NewControllerManagedBy(mgr).For(&fabricv1alpha1.BootstrapRequest{}).Complete(r)
}

type ApplicationSecretRequestReconciler struct {
	client.Client
	Scheme  *runtime.Scheme
	Backend LifecycleBackend
}

// +kubebuilder:rbac:groups=fabric.truxonline.io,resources=applicationsecretrequests,verbs=get;list;watch
// +kubebuilder:rbac:groups=fabric.truxonline.io,resources=applicationsecretrequests/status,verbs=get;update;patch
// +kubebuilder:rbac:groups=fabric.truxonline.io,resources=bootstraprequests,verbs=get
func (r *ApplicationSecretRequestReconciler) Reconcile(ctx context.Context, req ctrl.Request) (ctrl.Result, error) {
	var request fabricv1alpha1.ApplicationSecretRequest
	if err := r.Get(ctx, req.NamespacedName, &request); err != nil {
		return ctrl.Result{}, client.IgnoreNotFound(err)
	}
	if request.Status.Phase == "Ready" || request.Status.Phase == "Blocked" || request.Status.Phase == "Retired" {
		return ctrl.Result{}, nil
	}
	if err := validateApplicationSecretRequest(&request); err != nil {
		return r.stopApplication(ctx, &request, "ScopeRejected", err.Error())
	}
	var bootstrap fabricv1alpha1.BootstrapRequest
	if err := r.Get(ctx, types.NamespacedName{Name: request.Spec.BootstrapRequestRef}, &bootstrap); err != nil {
		if apierrors.IsNotFound(err) {
			return r.stopApplication(ctx, &request, "BootstrapMissing", "referenced bootstrap request does not exist")
		}
		return ctrl.Result{}, err
	}
	if bootstrap.Status.Phase != "initialized" || bootstrap.Status.ReceiptRef == "" {
		return r.stopApplication(ctx, &request, "BootstrapUnavailable", "referenced bootstrap is not initialized with a custody receipt")
	}
	backend := r.Backend
	if backend == nil {
		backend = DisabledLifecycleBackend{}
	}
	eso, writer, err := backend.ProvisionApplication(ctx, bootstrap.Spec.RequestID, request.Namespace, request.Spec)
	if err != nil {
		return r.stopApplication(ctx, &request, "ProvisioningFailed", "bounded application identity provisioning failed")
	}
	if eso == "" || (request.Spec.WriterRequested && writer == "") {
		return r.stopApplication(ctx, &request, "IdentityReceiptInvalid", "backend receipt omitted a required bounded identity")
	}
	request.Status.Phase = "Ready"
	request.Status.ObservedGeneration = request.Generation
	request.Status.ESOIdentity = eso
	request.Status.WriterIdentity = writer
	setLifecycleCondition(&request.Status.Conditions, request.Generation, "BoundedIdentities", metav1.ConditionTrue, "ExactPath", "ESO read and optional writer are limited to the declared exact application path")
	return ctrl.Result{}, r.Status().Update(ctx, &request)
}
func (r *ApplicationSecretRequestReconciler) stopApplication(ctx context.Context, request *fabricv1alpha1.ApplicationSecretRequest, reason, message string) (ctrl.Result, error) {
	request.Status.Phase = "Blocked"
	request.Status.ObservedGeneration = request.Generation
	setLifecycleCondition(&request.Status.Conditions, request.Generation, "BoundedIdentities", metav1.ConditionFalse, reason, message)
	return ctrl.Result{}, r.Status().Update(ctx, request)
}
func (r *ApplicationSecretRequestReconciler) SetupWithManager(mgr ctrl.Manager) error {
	return ctrl.NewControllerManagedBy(mgr).For(&fabricv1alpha1.ApplicationSecretRequest{}).Complete(r)
}

func validateApplicationSecretRequest(r *fabricv1alpha1.ApplicationSecretRequest) error {
	if r.Namespace == "" || r.Spec.Application == "" || r.Spec.BootstrapRequestRef == "" {
		return fmt.Errorf("namespace, application and bootstrap reference are required")
	}
	want := "kv/data/apps/" + r.Namespace + "/" + r.Spec.Application
	if r.Spec.Path != want {
		return fmt.Errorf("path must be exactly %q", want)
	}
	if r.Spec.DatabaseRoleRef != "" && !strings.HasPrefix(r.Spec.DatabaseRoleRef, r.Namespace+"/") {
		return fmt.Errorf("databaseRoleRef must be namespace-qualified to the requesting namespace")
	}
	return nil
}
func bootstrapBindingDigest(spec fabricv1alpha1.BootstrapRequestSpec) string {
	h := sha256.Sum256([]byte(strings.Join([]string{spec.RequestID, spec.Fabric.Endpoint, spec.Fabric.TLSAuthorityRef, spec.Fabric.StorageIdentity, spec.Infra.CustodyLocator, spec.Infra.WorkloadIdentityRef}, "\x00")))
	return hex.EncodeToString(h[:])
}
func setLifecycleCondition(conditions *[]metav1.Condition, generation int64, typ string, status metav1.ConditionStatus, reason, message string) {
	apiMeta.SetStatusCondition(conditions, metav1.Condition{Type: typ, Status: status, ObservedGeneration: generation, LastTransitionTime: metav1.NewTime(time.Now().UTC()), Reason: reason, Message: message})
}
