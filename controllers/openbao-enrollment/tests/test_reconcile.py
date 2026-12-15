from datetime import datetime, timedelta, timezone
import unittest
from openbao_enrollment_controller.reconcile import Action, plan_reconciliation
from test_validation import PROFILE, request
NOW=datetime(2026,12,15,14,0,tzinfo=timezone.utc)
def secret(generation="1",expires=NOW+timedelta(minutes=10),uid="uid"):
 return {"metadata":{"labels":{"enrollment.openbao.io/managed":"true"},"annotations":{"enrollment.openbao.io/request-uid":uid,"enrollment.openbao.io/rotation-generation":generation,"enrollment.openbao.io/expires-at":expires.isoformat().replace("+00:00","Z")}}}
class ReconcilePlanTest(unittest.TestCase):
 def setUp(self): self.cm=request();self.cm["metadata"]["uid"]="uid"
 def test_issue_and_deny(self):
  self.assertEqual(plan_reconciliation(self.cm,None,{PROFILE.name:PROFILE},NOW).action,Action.ISSUE)
  self.assertEqual(plan_reconciliation(self.cm,{"metadata":{"labels":{},"annotations":{}}},{PROFILE.name:PROFILE},NOW).action,Action.DENY)
 def test_rotate_noop_revoke(self):
  self.assertEqual(plan_reconciliation(self.cm,secret(generation="2"),{PROFILE.name:PROFILE},NOW).action,Action.ROTATE)
  self.assertEqual(plan_reconciliation(self.cm,secret(),{PROFILE.name:PROFILE},NOW).action,Action.NOOP)
  self.cm["metadata"]["deletionTimestamp"]="2026-12-15T14:00:00Z"
  self.assertEqual(plan_reconciliation(self.cm,secret(),{PROFILE.name:PROFILE},NOW).action,Action.REVOKE)
