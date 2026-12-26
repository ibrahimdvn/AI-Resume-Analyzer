import asyncio
import io
import tempfile
import unittest
import uuid
from http.cookies import SimpleCookie
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException, Response, UploadFile
from PIL import Image
from pydantic import ValidationError
from starlette.datastructures import Headers

import server


class JobHistoryTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.db_patch = patch.object(server, "DB_PATH", Path(self.directory.name) / "test.db")
        self.db_patch.start()
        server.init_db()
        self.addCleanup(self.directory.cleanup)
        self.addCleanup(self.db_patch.stop)

    def make_user(self, email):
        response = Response()
        server.register(server.AuthPayload(email=email, name="Test", password="secret123"), response)
        cookie = SimpleCookie()
        cookie.load(response.headers["set-cookie"])
        self.assertTrue(cookie["resume_session"]["secure"])
        self.assertTrue(cookie["resume_session"]["httponly"])
        self.assertEqual(cookie["resume_session"]["samesite"].lower(), "strict")
        return cookie["resume_session"].value

    def test_records_are_private_idempotent_and_deletable(self):
        first = self.make_user("first@example.test")
        second = self.make_user("second@example.test")
        record_id = uuid.uuid4()
        job = {
            "id": "jobicy:1", "url": "https://jobicy.com/jobs/1-test",
            "jobTitle": "Developer", "companyName": "Test", "jobGeo": "Europe",
            "jobType": ["Full-Time"], "pubDate": "2026-01-01", "remote": True,
        }
        payload = server.JobMatchPayload(id=record_id, results=[{"job": job, "matched": ["python"]}])
        first_save = server.save_job_match(payload, first)
        self.assertEqual(server.save_job_match(payload, first), first_save)
        self.assertEqual(len(server.list_job_matches(first)["matches"]), 1)
        self.assertEqual(server.list_job_matches(second)["matches"], [])
        with self.assertRaises(HTTPException) as error:
            server.delete_job_match(record_id, second)
        self.assertEqual(error.exception.status_code, 404)
        server.delete_job_match(record_id, first)
        self.assertEqual(server.list_job_matches(first)["matches"], [])
        with self.assertRaises(HTTPException) as error:
            server.list_job_matches(None)
        self.assertEqual(error.exception.status_code, 401)

    def test_raw_resume_and_unsafe_links_are_rejected(self):
        with self.assertRaises(ValidationError):
            server.JobMatchPayload(id=uuid.uuid4(), results=[], resumeText="private CV")
        with self.assertRaises(ValidationError):
            server.JobListing(
                id="1", url="https://example.test/jobs/1", jobTitle="Developer",
                companyName="Test", jobGeo="", jobType=[], pubDate="", remote=True,
            )

    def test_password_change_checks_current_password_and_revokes_other_sessions(self):
        first = self.make_user("first@example.test")
        login_response = Response()
        server.login(server.AuthPayload(email="first@example.test", password="secret123"), login_response)
        cookie = SimpleCookie()
        cookie.load(login_response.headers["set-cookie"])
        other_session = cookie["resume_session"].value
        unrelated = self.make_user("other@example.test")

        with self.assertRaises(HTTPException):
            server.change_password(server.PasswordChangePayload(currentPassword="wrong", newPassword="newpassword"), first)
        self.assertEqual(server.current_user(other_session)["user"]["email"], "first@example.test")
        server.change_password(server.PasswordChangePayload(currentPassword="secret123", newPassword="newpassword"), first)
        self.assertEqual(server.current_user(first)["user"]["email"], "first@example.test")
        self.assertEqual(server.current_user(unrelated)["user"]["email"], "other@example.test")
        with self.assertRaises(HTTPException):
            server.current_user(other_session)
        with self.assertRaises(HTTPException):
            server.login(server.AuthPayload(email="first@example.test", password="secret123"), Response())
        server.login(server.AuthPayload(email="first@example.test", password="newpassword"), Response())

    def test_logout_revokes_only_current_session(self):
        first = self.make_user("first@example.test")
        second = self.make_user("second@example.test")
        response = Response()
        server.logout(response, first)
        self.assertIn("Max-Age=0", response.headers["set-cookie"])
        with self.assertRaises(HTTPException):
            server.current_user(first)
        self.assertEqual(server.current_user(second)["user"]["email"], "second@example.test")
        server.logout(Response(), first)

    def test_deleted_account_reregisters_with_new_identity(self):
        token = self.make_user("first@example.test")
        old_id = server.current_user(token)["user"]["id"]
        server.save_job_match(server.JobMatchPayload(id=uuid.uuid4(), results=[]), token)
        server.delete_account(server.AccountDeletePayload(password="secret123"), Response(), token)
        response = Response()
        new_user = server.register(server.AuthPayload(email="first@example.test", name="New", password="secret123"), response)["user"]
        self.assertNotEqual(new_user["id"], old_id)
        cookie = SimpleCookie()
        cookie.load(response.headers["set-cookie"])
        self.assertEqual(server.list_job_matches(cookie["resume_session"].value)["matches"], [])
        with self.assertRaises(HTTPException):
            server.current_user(token)

    def test_avatar_is_validated_private_and_deleted_with_account(self):
        first = self.make_user("first@example.test")
        second = self.make_user("second@example.test")
        image_bytes = io.BytesIO()
        Image.new("RGB", (400, 300), "red").save(image_bytes, format="PNG")

        def upload(data, content_type):
            file = UploadFile(file=io.BytesIO(data), filename="test", headers=Headers({"content-type": content_type}))
            return asyncio.run(server.update_avatar(file, first))

        with self.assertRaises(HTTPException):
            upload(b"not an image", "image/png")
        with self.assertRaises(HTTPException):
            upload(b"x" * (server.MAX_AVATAR_SIZE + 1), "image/png")
        upload(image_bytes.getvalue(), "image/png")
        self.assertTrue(server.current_user(first)["user"]["hasAvatar"])
        response = server.get_avatar(first)
        with Image.open(io.BytesIO(response.body)) as image:
            self.assertEqual(image.size, (256, 192))
        with self.assertRaises(HTTPException):
            server.get_avatar(second)

        record = server.JobMatchPayload(id=uuid.uuid4(), results=[])
        server.save_job_match(record, first)
        with self.assertRaises(HTTPException):
            server.delete_account(server.AccountDeletePayload(password="wrong"), Response(), first)
        self.assertEqual(len(server.list_job_matches(first)["matches"]), 1)
        deleted_response = Response()
        server.delete_account(server.AccountDeletePayload(password="secret123"), deleted_response, first)
        self.assertIn("Max-Age=0", deleted_response.headers["set-cookie"])
        with self.assertRaises(HTTPException):
            server.current_user(first)
        self.assertEqual(server.current_user(second)["user"]["email"], "second@example.test")
        with server.db() as connection:
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM profile_images").fetchone()[0], 0)
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM job_matches").fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
