"""Offline route tests using real SQLAlchemy sessions and simulated Supabase Auth."""
import io
import json
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

with patch.dict(os.environ, DATABASE_URL="sqlite://"):
    from main import app
    from app.models import VolunteerProfile
    from app.routers.assistance import get_db

ME = "/volunteer/me"
AVAIL = "/volunteer/availability"
OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
ADMIN = "/admin/volunteers/" + OWNER + "/verification"
DETAILS = dict(full_name="Test Volunteer", phone="+919876543210", area="Central", skills="English")
ON = dict(is_available=True, latitude=12.97, longitude=77.59)


class VolunteerTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool,
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        VolunteerProfile.__table__.create(engine)
        self.session = sessionmaker(bind=engine)

        def sessions():
            with self.session() as db:
                yield db

        self.enter_patch(patch.dict(app.dependency_overrides, {get_db: sessions}))
        self.enter_patch(patch.dict(os.environ, SUPABASE_URL="https://example.invalid",
                                   SUPABASE_ANON_KEY="test", SAFEROUTE_ADMIN_EMAILS="admin@example.test"))
        self.user = dict(id=OWNER, email="owner@example.test")
        self.enter_patch(patch("app.routers.assistance.urlopen",
                               side_effect=lambda *a, **kw: io.BytesIO(json.dumps(self.user).encode())))
        self.client = TestClient(app, headers={"Authorization": "Bearer test"})
        self.addCleanup(self.client.close)

    def enter_patch(self, target):
        target.start()
        self.addCleanup(target.stop)

    def register(self):
        result = self.client.post(ME, json=DETAILS)
        self.assertEqual(result.status_code, 201, result.text)
        self.assertEqual(result.json()["approval_status"], "pending")
        self.assertFalse(result.json()["is_available"])

    def test_auth_required(self):
        self.assertEqual(self.client.get(ME, headers={"Authorization": ""}).status_code, 401)
        self.user["is_anonymous"] = True
        self.assertEqual(self.client.post(ME, json=DETAILS).status_code, 401)

    def test_duplicate_and_account_isolation(self):
        self.register()
        self.assertEqual(self.client.post(ME, json=DETAILS).status_code, 409)
        self.user["id"] = OTHER
        self.assertFalse(self.client.get(ME).json()["registered"])
        self.assertEqual(self.client.put(ME, json=DETAILS).status_code, 404)
        self.assertEqual(self.client.put(AVAIL, json=ON).status_code, 403)

    def test_signup_opt_in_and_edit(self):
        with self.session() as db:
            db.add(VolunteerProfile(user_id=OWNER))
            db.commit()
        self.assertTrue(self.client.get(ME).json()["registered"])
        self.assertEqual(self.client.put(ME, json=DETAILS).status_code, 200)
        self.assertEqual(self.client.get(ME).json()["phone"], DETAILS["phone"])

    def test_admin_review_requires_complete_profile(self):
        with self.session() as db:
            db.add(VolunteerProfile(user_id=OWNER))
            db.commit()
        pending = "/admin/volunteers/pending"
        self.assertEqual(self.client.get(pending).status_code, 403)
        self.user.update(id=OTHER, email="admin@example.test")
        approve = dict(is_verified=True)
        self.assertCountEqual(self.client.get(pending).json()[0]["incomplete_fields"],
                              ["full_name", "phone", "area"])
        self.assertEqual(self.client.put(ADMIN, json=approve).status_code, 422)
        with self.session() as db:
            profile = db.query(VolunteerProfile).one()
            profile.full_name, profile.phone, profile.area = DETAILS["full_name"], "123", "  "
            db.commit()
        self.assertCountEqual(self.client.get(pending).json()[0]["incomplete_fields"], ["phone", "area"])
        self.assertEqual(self.client.put(ADMIN, json=approve).status_code, 422)
        self.user["id"] = OWNER
        self.assertEqual(self.client.put(ME, json=dict(DETAILS, skills="")).status_code, 200)
        self.user["id"] = OTHER
        row = self.client.get(pending).json()[0]
        self.assertEqual(row["incomplete_fields"], [])
        for field in ("full_name", "phone", "area"):
            self.assertEqual(row[field], DETAILS[field])
        self.assertIn("skills", row)
        self.assertEqual(self.client.put(ADMIN, json=approve).status_code, 200)

    def test_bad_input_and_protected_fields(self):
        for invalid in (dict(phone="123"), dict(full_name="  "), dict(area="x"),
                        dict(is_verified=True), dict(is_rejected=False), dict(user_id=OTHER),
                        dict(approval_status="approved"), dict(is_available=True)):
            for method in ("POST", "PUT"):
                response = self.client.request(method, ME, json={**DETAILS, **invalid})
                self.assertEqual(response.status_code, 422, response.text)
        for invalid in (dict(is_available=True), dict(is_available="false"), dict(ON, is_verified=True)):
            self.assertEqual(self.client.put(AVAIL, json=invalid).status_code, 422)

    def test_review_location_and_persistence(self):
        self.register()
        self.assertEqual(self.client.put(AVAIL, json=ON).status_code, 403)
        approve = dict(is_verified=True)
        self.assertEqual(self.client.put(ADMIN, json=approve).status_code, 403)
        self.user["email"] = "admin@example.test"
        self.assertEqual(self.client.put(ADMIN.replace(OWNER, OWNER.upper()), json=approve).status_code, 400)
        self.user["id"] = OTHER
        self.assertEqual(self.client.put(ADMIN, json=approve).status_code, 200)
        self.user["id"] = OWNER
        self.assertEqual(self.client.get(ME).json()["approval_status"], "approved")
        self.assertTrue(self.client.put(AVAIL, json=ON).json()["is_available"])
        self.assertTrue(self.client.get(ME).json()["is_available"])
        self.assertFalse(self.client.put(AVAIL, json={"is_available": False}).json()["is_available"])
        with self.session() as db:
            profile = db.get(VolunteerProfile, OWNER)
            self.assertIsNone(profile.latitude)
            self.assertIsNone(profile.longitude)
        self.user["id"] = OTHER
        self.assertEqual(self.client.put(ADMIN, json=dict(is_verified=False, reject=True)).status_code, 200)
        self.user["id"] = OWNER
        self.assertEqual(self.client.get(ME).json()["approval_status"], "rejected")
