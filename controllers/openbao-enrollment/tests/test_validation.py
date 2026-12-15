import json
import unittest

from openbao_enrollment_controller.validation import EnrollmentProfile, ValidationError, validate_request

PROFILE = EnrollmentProfile("app-example", "app-example", "openbao-enrollment-example", "app-example", "openbao-credentials", "enroll-app-example", 900, 180)

def request(**overrides):
    body = {"apiVersion":"enrollment.openbao.io/v1","kind":"OpenBaoEnrollmentRequest","profile":"app-example","target":{"serviceAccountName":"app-example","secretName":"openbao-credentials"},"rotation":{"generation":1}}
    body.update(overrides)
    return {"metadata":{"namespace":"app-example","name":"openbao-enrollment-example","labels":{"enrollment.openbao.io/request":"true","enrollment.openbao.io/version":"v1"}},"data":{"request.json":json.dumps(body)}}

class ValidationTest(unittest.TestCase):
    def test_accepts_exact_mapping(self): self.assertEqual(validate_request(request(), {PROFILE.name: PROFILE}).rotation_generation, 1)
    def test_rejects_arbitrary_secret(self):
        with self.assertRaises(ValidationError): validate_request(request(target={"serviceAccountName":"app-example","secretName":"admin-token"}), {PROFILE.name: PROFILE})
    def test_rejects_extra_field(self):
        bad=request(); body=json.loads(bad["data"]["request.json"]); body["tokenRole"]="root"; bad["data"]["request.json"]=json.dumps(body)
        with self.assertRaises(ValidationError): validate_request(bad, {PROFILE.name: PROFILE})
