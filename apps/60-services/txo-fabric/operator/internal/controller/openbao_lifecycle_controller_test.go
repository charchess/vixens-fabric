package controller

import (
	"context"
	"testing"

	fabricv1alpha1 "github.com/charchess/vixens/apps/60-services/txo-fabric/operator/api/v1alpha1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/types"
	ctrl "sigs.k8s.io/controller-runtime"
	"sigs.k8s.io/controller-runtime/pkg/client/fake"
)

type lifecycleBackendFake struct{ acquire, init, provision int }

func (f *lifecycleBackendFake) Inspect(context.Context, string, string) (bool, bool, error) {
	return false, true, nil
}
func (f *lifecycleBackendFake) Acquire(context.Context, string, string) (bool, error) {
	f.acquire++
	return true, nil
}
func (f *lifecycleBackendFake) InitializeAndCustody(context.Context, string, fabricv1alpha1.BootstrapFabricBinding, fabricv1alpha1.InfraCustodyBinding) (string, error) {
	f.init++
	return "infra-ledger/fabric-demo", nil
}
func (f *lifecycleBackendFake) ProvisionApplication(_ context.Context, _ string, namespace string, spec fabricv1alpha1.ApplicationSecretRequestSpec) (string, string, error) {
	f.provision++
	return "eso-" + namespace + "-" + spec.Application, "writer-" + namespace + "-" + spec.Application, nil
}
func (f *lifecycleBackendFake) RetireApplication(context.Context, string, string, fabricv1alpha1.ApplicationSecretRequestSpec) error {
	return nil
}

func TestBootstrapLifecycleInitializesExactlyOnceAndPublishesNoSecret(t *testing.T) {
	ctx := context.Background()
	scheme := testScheme(t)
	backend := &lifecycleBackendFake{}
	request := &fabricv1alpha1.BootstrapRequest{ObjectMeta: metav1.ObjectMeta{Name: "openbao-fabric-v2"}, Spec: fabricv1alpha1.BootstrapRequestSpec{RequestID: "fabric-demo-1", Fabric: fabricv1alpha1.BootstrapFabricBinding{Endpoint: "https://openbao-fabric-v2.txo-fabric-system.svc:8200", TLSAuthorityRef: "openbao-fabric-v2-ca", StorageIdentity: "pvc/openbao-fabric-v2-raft"}, Infra: fabricv1alpha1.InfraCustodyBinding{CustodyLocator: "fabric/recovery/demo", WorkloadIdentityRef: "fabric-lifecycle-controller"}}}
	c := fake.NewClientBuilder().WithScheme(scheme).WithStatusSubresource(&fabricv1alpha1.BootstrapRequest{}).WithObjects(request).Build()
	r := &BootstrapRequestReconciler{Client: c, Scheme: scheme, Backend: backend}
	if _, err := r.Reconcile(ctx, ctrl.Request{NamespacedName: clientKey(request)}); err != nil {
		t.Fatal(err)
	}
	var current fabricv1alpha1.BootstrapRequest
	if err := c.Get(ctx, clientKey(request), &current); err != nil {
		t.Fatal(err)
	}
	if current.Status.Phase != "initialized" || current.Status.ReceiptRef != "infra-ledger/fabric-demo" {
		t.Fatalf("unexpected bootstrap status: %#v", current.Status)
	}
	if backend.acquire != 1 || backend.init != 1 {
		t.Fatalf("calls acquire/init=%d/%d, want 1/1", backend.acquire, backend.init)
	}
	if _, err := r.Reconcile(ctx, ctrl.Request{NamespacedName: clientKey(request)}); err != nil {
		t.Fatal(err)
	}
	if backend.acquire != 1 || backend.init != 1 {
		t.Fatalf("terminal initialized request retried: %d/%d", backend.acquire, backend.init)
	}
}
func TestApplicationRequestRefusesCrossTenantPathBeforeBackend(t *testing.T) {
	ctx := context.Background()
	scheme := testScheme(t)
	backend := &lifecycleBackendFake{}
	rq := &fabricv1alpha1.ApplicationSecretRequest{ObjectMeta: metav1.ObjectMeta{Name: "bad", Namespace: "team-a"}, Spec: fabricv1alpha1.ApplicationSecretRequestSpec{BootstrapRequestRef: "bootstrap", Application: "api", Path: "kv/data/apps/team-b/api", WriterRequested: true}}
	c := fake.NewClientBuilder().WithScheme(scheme).WithStatusSubresource(&fabricv1alpha1.ApplicationSecretRequest{}).WithObjects(rq).Build()
	r := &ApplicationSecretRequestReconciler{Client: c, Scheme: scheme, Backend: backend}
	if _, err := r.Reconcile(ctx, ctrl.Request{NamespacedName: clientKey(rq)}); err != nil {
		t.Fatal(err)
	}
	var current fabricv1alpha1.ApplicationSecretRequest
	if err := c.Get(ctx, clientKey(rq), &current); err != nil {
		t.Fatal(err)
	}
	if current.Status.Phase != "Blocked" || backend.provision != 0 {
		t.Fatalf("cross-tenant request was not stopped: %#v calls=%d", current.Status, backend.provision)
	}
}
func clientKey(obj metav1.Object) types.NamespacedName {
	return types.NamespacedName{Name: obj.GetName(), Namespace: obj.GetNamespace()}
}

func TestBootstrapRefusesNonCanonicalServiceGenerationBeforeBackend(t *testing.T) {
	ctx := context.Background()
	scheme := testScheme(t)
	backend := &lifecycleBackendFake{}
	request := &fabricv1alpha1.BootstrapRequest{ObjectMeta: metav1.ObjectMeta{Name: "openbao-fabric-v3"}, Spec: fabricv1alpha1.BootstrapRequestSpec{RequestID: "fabric-demo-v3", Fabric: fabricv1alpha1.BootstrapFabricBinding{Endpoint: "https://openbao-fabric-v3.txo-fabric-system.svc:8200", TLSAuthorityRef: "openbao-fabric-v2-ca", StorageIdentity: "pvc/openbao-fabric-v3-raft"}, Infra: fabricv1alpha1.InfraCustodyBinding{CustodyLocator: "fabric/recovery/demo", WorkloadIdentityRef: "fabric-lifecycle-controller"}}}
	c := fake.NewClientBuilder().WithScheme(scheme).WithStatusSubresource(&fabricv1alpha1.BootstrapRequest{}).WithObjects(request).Build()
	r := &BootstrapRequestReconciler{Client: c, Scheme: scheme, Backend: backend}
	if _, err := r.Reconcile(ctx, ctrl.Request{NamespacedName: clientKey(request)}); err != nil {
		t.Fatal(err)
	}
	var current fabricv1alpha1.BootstrapRequest
	if err := c.Get(ctx, clientKey(request), &current); err != nil {
		t.Fatal(err)
	}
	if current.Status.Phase != "blocked" || backend.acquire != 0 || backend.init != 0 {
		t.Fatalf("noncanonical generation was not refused before backend: %#v calls=%d/%d", current.Status, backend.acquire, backend.init)
	}
}

func TestBootstrapDuplicateRequestIDIsRefusedBeforeBackend(t *testing.T) {
	ctx := context.Background()
	scheme := testScheme(t)
	backend := &lifecycleBackendFake{}
	spec := fabricv1alpha1.BootstrapRequestSpec{RequestID: "fabric-demo-duplicate", Fabric: fabricv1alpha1.BootstrapFabricBinding{Endpoint: "https://openbao-fabric-v2.txo-fabric-system.svc:8200", TLSAuthorityRef: "openbao-fabric-v2-ca", StorageIdentity: "pvc/openbao-fabric-v2-raft"}, Infra: fabricv1alpha1.InfraCustodyBinding{CustodyLocator: "fabric/recovery/demo", WorkloadIdentityRef: "fabric-lifecycle-controller"}}
	request := &fabricv1alpha1.BootstrapRequest{ObjectMeta: metav1.ObjectMeta{Name: "openbao-fabric-v2"}, Spec: spec}
	replay := &fabricv1alpha1.BootstrapRequest{ObjectMeta: metav1.ObjectMeta{Name: "bootstrap-replay"}, Spec: spec}
	c := fake.NewClientBuilder().WithScheme(scheme).WithStatusSubresource(&fabricv1alpha1.BootstrapRequest{}).WithObjects(request, replay).Build()
	r := &BootstrapRequestReconciler{Client: c, Scheme: scheme, Backend: backend}
	if _, err := r.Reconcile(ctx, ctrl.Request{NamespacedName: clientKey(request)}); err != nil {
		t.Fatal(err)
	}
	var current fabricv1alpha1.BootstrapRequest
	if err := c.Get(ctx, clientKey(request), &current); err != nil {
		t.Fatal(err)
	}
	if current.Status.Phase != "blocked" || backend.acquire != 0 || backend.init != 0 {
		t.Fatalf("duplicate request ID reached backend: %#v calls=%d/%d", current.Status, backend.acquire, backend.init)
	}
}

func TestBootstrapInitializingReplayIsRefusedBeforeBackend(t *testing.T) {
	ctx := context.Background()
	scheme := testScheme(t)
	backend := &lifecycleBackendFake{}
	spec := fabricv1alpha1.BootstrapRequestSpec{RequestID: "fabric-demo-resume", Fabric: fabricv1alpha1.BootstrapFabricBinding{Endpoint: "https://openbao-fabric-v2.txo-fabric-system.svc:8200", TLSAuthorityRef: "openbao-fabric-v2-ca", StorageIdentity: "pvc/openbao-fabric-v2-raft"}, Infra: fabricv1alpha1.InfraCustodyBinding{CustodyLocator: "fabric/recovery/demo", WorkloadIdentityRef: "fabric-lifecycle-controller"}}
	request := &fabricv1alpha1.BootstrapRequest{ObjectMeta: metav1.ObjectMeta{Name: "openbao-fabric-v2"}, Spec: spec, Status: fabricv1alpha1.BootstrapRequestStatus{Phase: "initializing", BindingDigest: bootstrapBindingDigest(spec)}}
	c := fake.NewClientBuilder().WithScheme(scheme).WithStatusSubresource(&fabricv1alpha1.BootstrapRequest{}).WithObjects(request).Build()
	r := &BootstrapRequestReconciler{Client: c, Scheme: scheme, Backend: backend}
	if _, err := r.Reconcile(ctx, ctrl.Request{NamespacedName: clientKey(request)}); err != nil {
		t.Fatal(err)
	}
	var current fabricv1alpha1.BootstrapRequest
	if err := c.Get(ctx, clientKey(request), &current); err != nil {
		t.Fatal(err)
	}
	if current.Status.Phase != "blocked" || backend.acquire != 0 || backend.init != 0 {
		t.Fatalf("initializing replay was not refused before backend: %#v calls=%d/%d", current.Status, backend.acquire, backend.init)
	}
}
