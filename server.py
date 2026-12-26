import json
import logging
import os
import re
import sqlite3
import hashlib
import io
import secrets
import tempfile
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import urlparse

import pdfplumber
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from fastapi import Cookie, FastAPI, File, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL_ID = os.getenv("HF_MODEL_ID", "HuggingFaceTB/SmolLM2-135M-Instruct")
MAX_FILE_SIZE = 10 * 1024 * 1024
MAX_AVATAR_SIZE = 2 * 1024 * 1024

SKILLS = [
    "javascript", "typescript", "react", "node.js", "python", "sql", "mongodb",
    "postgresql", "mysql", "git", "docker", "kubernetes", "aws", "azure", "gcp",
    "figma", "jira", "scrum", "agile", "linux", "excel", "power bi", "tableau",
    "tensorflow", "pytorch", "machine learning", "data analysis", "c#", ".net",
    "java", "spring", "html", "css", "api", "rest", "graphql", "ci/cd", "seo",
]

app = FastAPI(title="AI Resume Analyzer")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_PATH = Path(__file__).parent / "app.db"


class AuthPayload(BaseModel):
    name: str | None = None
    email: str
    password: str


@contextmanager
def db():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def init_db():
    with db() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id),
                expires_at INTEGER NOT NULL
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS job_matches (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id),
                created_at INTEGER NOT NULL,
                results_json TEXT NOT NULL
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS profile_images (
                user_id INTEGER PRIMARY KEY REFERENCES users(id),
                image BLOB NOT NULL
            )"""
        )


def password_hash(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000).hex()


def create_session(response: Response, user_id: int) -> None:
    token = secrets.token_urlsafe(32)
    expires_at = int(time.time()) + 7 * 24 * 60 * 60
    with db() as connection:
        connection.execute(
            "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            (hashlib.sha256(token.encode()).hexdigest(), user_id, expires_at),
        )
    response.set_cookie("resume_session", token, httponly=True, secure=True, samesite="strict", max_age=7 * 24 * 60 * 60)


def session_user(token: str | None) -> sqlite3.Row:
    if not token:
        raise HTTPException(status_code=401, detail="Oturum açmanız gerekiyor.")
    with db() as connection:
        user = connection.execute(
            """SELECT users.id, users.name, users.email,
                      EXISTS(SELECT 1 FROM profile_images WHERE user_id = users.id) AS has_avatar
               FROM sessions
               JOIN users ON users.id = sessions.user_id
               WHERE sessions.token_hash = ? AND sessions.expires_at > ?""",
            (hashlib.sha256(token.encode()).hexdigest(), int(time.time())),
        ).fetchone()
    if user is None:
        raise HTTPException(status_code=401, detail="Oturumunuz sona erdi. Tekrar giriş yapın.")
    return user


def public_user(user: sqlite3.Row) -> dict:
    return {"id": user["id"], "name": user["name"], "email": user["email"], "hasAvatar": bool(user["has_avatar"])}


model = None
tokenizer = None
model_status = {"loaded": False, "model": MODEL_ID, "error": None}
logger = logging.getLogger(__name__)
model_lock = threading.Lock()


def ensure_model():
    global model, tokenizer, model_status
    if model is not None:
        return model_status
    try:
        cache_dir = str(Path(__file__).parent / ".hf-cache")
        tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, cache_dir=cache_dir)
        model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID,
            cache_dir=cache_dir,
            torch_dtype="auto",
            low_cpu_mem_usage=True,
        )
        model_status = {"loaded": True, "model": MODEL_ID, "error": None}
    except Exception as exc:
        model_status = {"loaded": False, "model": MODEL_ID, "error": str(exc)}
    return model_status


@app.on_event("startup")
def set_initial_model_status():
    global model_status
    init_db()
    model_status = {"loaded": False, "model": MODEL_ID, "error": "Model ilk analiz sırasında indirilecek"}


@app.post("/api/auth/register")
def register(payload: AuthPayload, response: Response):
    email = payload.email.strip().lower()
    name = (payload.name or "").strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=422, detail="Geçerli bir e-posta adresi girin.")
    if len(payload.password) < 8:
        raise HTTPException(status_code=422, detail="Şifre en az 8 karakter olmalıdır.")
    if not name:
        name = email.split("@", 1)[0]

    salt = secrets.token_hex(16)
    password_hash_value = password_hash(payload.password, salt)
    try:
        with db() as connection:
            cursor = connection.execute(
                "INSERT INTO users (name, email, password_hash, salt) VALUES (?, ?, ?, ?)",
                (name, email, password_hash_value, salt),
            )
            user_id = cursor.lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail="Bu e-posta adresi zaten kayıtlı.")

    create_session(response, user_id)
    return {"user": {"id": user_id, "name": name, "email": email, "hasAvatar": False}}


@app.post("/api/auth/login")
def login(payload: AuthPayload, response: Response):
    email = payload.email.strip().lower()
    with db() as connection:
        row = connection.execute(
            """SELECT users.*, EXISTS(SELECT 1 FROM profile_images WHERE user_id = users.id) AS has_avatar
               FROM users WHERE email = ?""", (email,)
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="E-posta veya şifre hatalı.")
    if not secrets.compare_digest(password_hash(payload.password, row["salt"]), row["password_hash"]):
        raise HTTPException(status_code=401, detail="E-posta veya şifre hatalı.")
    create_session(response, row["id"])
    return {"user": public_user(row)}


@app.get("/api/auth/me")
def current_user(resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    return {"user": public_user(user)}


@app.post("/api/auth/logout")
def logout(response: Response, resume_session: str | None = Cookie(default=None)):
    if resume_session:
        token_hash = hashlib.sha256(resume_session.encode()).hexdigest()
        with db() as connection:
            connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
    response.delete_cookie("resume_session", secure=True, httponly=True, samesite="strict")
    return {"message": "Oturum kapatıldı."}


class PasswordChangePayload(BaseModel):
    currentPassword: str
    newPassword: str = Field(min_length=8)


class AccountDeletePayload(BaseModel):
    password: str


def verify_account_password(connection: sqlite3.Connection, user_id: int, password: str) -> None:
    row = connection.execute("SELECT password_hash, salt FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="Oturumunuz sona erdi. Tekrar giriş yapın.")
    if not secrets.compare_digest(password_hash(password, row["salt"]), row["password_hash"]):
        raise HTTPException(status_code=400, detail="Mevcut şifre hatalı.")


@app.put("/api/account/password")
def change_password(payload: PasswordChangePayload, resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    if resume_session is None:
        raise HTTPException(status_code=401, detail="Oturum açmanız gerekiyor.")
    with db() as connection:
        connection.execute("BEGIN IMMEDIATE")
        verify_account_password(connection, user["id"], payload.currentPassword)
        salt = secrets.token_hex(16)
        connection.execute(
            "UPDATE users SET password_hash = ?, salt = ? WHERE id = ?",
            (password_hash(payload.newPassword, salt), salt, user["id"]),
        )
        current_token_hash = hashlib.sha256(resume_session.encode()).hexdigest()
        connection.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", (user["id"], current_token_hash))
    return {"message": "Şifreniz güncellendi. Diğer oturumlar kapatıldı."}


@app.delete("/api/account")
def delete_account(payload: AccountDeletePayload, response: Response, resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    with db() as connection:
        connection.execute("BEGIN IMMEDIATE")
        verify_account_password(connection, user["id"], payload.password)
        connection.execute("DELETE FROM job_matches WHERE user_id = ?", (user["id"],))
        connection.execute("DELETE FROM profile_images WHERE user_id = ?", (user["id"],))
        connection.execute("DELETE FROM sessions WHERE user_id = ?", (user["id"],))
        connection.execute("DELETE FROM users WHERE id = ?", (user["id"],))
    response.delete_cookie("resume_session", secure=True, httponly=True, samesite="strict")
    return {"message": "Hesabınız silindi."}


@app.get("/api/account/avatar")
def get_avatar(resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    with db() as connection:
        row = connection.execute("SELECT image FROM profile_images WHERE user_id = ?", (user["id"],)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Profil resmi bulunamadı.")
    return Response(content=row["image"], media_type="image/png", headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@app.put("/api/account/avatar")
async def update_avatar(file: UploadFile = File(...), resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    try:
        if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
            raise HTTPException(status_code=400, detail="JPEG, PNG veya WebP resmi seçin.")
        data = await file.read(MAX_AVATAR_SIZE + 1)
        if len(data) > MAX_AVATAR_SIZE:
            raise HTTPException(status_code=413, detail="Profil resmi en fazla 2 MB olabilir.")
        try:
            with Image.open(io.BytesIO(data)) as image:
                if image.format not in {"JPEG", "PNG", "WEBP"} or image.width * image.height > 16_000_000:
                    raise HTTPException(status_code=400, detail="Geçerli ve en fazla 16 megapiksel bir resim seçin.")
                image = ImageOps.exif_transpose(image)
                image.thumbnail((256, 256))
                image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
                output = io.BytesIO()
                image.save(output, format="PNG")
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
            raise HTTPException(status_code=400, detail="Profil resmi okunamadı. Geçerli bir resim seçin.")
        with db() as connection:
            connection.execute(
                "INSERT INTO profile_images (user_id, image) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET image = excluded.image",
                (user["id"], output.getvalue()),
            )
        return {"message": "Profil resminiz güncellendi."}
    finally:
        await file.close()


class JobListing(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=200)
    url: str = Field(min_length=1, max_length=2048)
    jobTitle: str = Field(min_length=1, max_length=300)
    companyName: str = Field(min_length=1, max_length=300)
    jobGeo: str = Field(max_length=300)
    jobType: list[Annotated[str, Field(max_length=100)]] = Field(max_length=10)
    pubDate: str = Field(max_length=40)
    remote: bool

    @field_validator("url")
    @classmethod
    def valid_url(cls, value: str) -> str:
        parsed = urlparse(value)
        allowed = (
            parsed.hostname == "jobicy.com" and parsed.path.startswith("/jobs/")
        ) or (
            parsed.hostname == "www.arbeitnow.com" and parsed.path.startswith("/jobs/")
        )
        if parsed.scheme != "https" or not allowed or parsed.username or parsed.password or parsed.port:
            raise ValueError("Desteklenmeyen ilan bağlantısı.")
        return value


class JobMatchResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    job: JobListing
    matched: list[Annotated[str, Field(min_length=1, max_length=50)]] = Field(min_length=1, max_length=50)


class JobMatchPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    results: list[JobMatchResult] = Field(max_length=100)
    partial: bool = False


def job_match_record(row: sqlite3.Row) -> dict:
    payload = json.loads(row["results_json"])
    return {"id": row["id"], "createdAt": row["created_at"], **payload}


@app.post("/api/job-matches")
def save_job_match(payload: JobMatchPayload, resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    record_id = str(payload.id)
    stored = json.dumps(
        {"results": [result.model_dump() for result in payload.results], "partial": payload.partial},
        ensure_ascii=False,
    )
    with db() as connection:
        connection.execute(
            "INSERT OR IGNORE INTO job_matches (id, user_id, created_at, results_json) VALUES (?, ?, ?, ?)",
            (record_id, user["id"], int(time.time()), stored),
        )
        row = connection.execute(
            "SELECT id, created_at, results_json FROM job_matches WHERE id = ? AND user_id = ?",
            (record_id, user["id"]),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=409, detail="Bu eşleştirme kimliği kullanılamıyor.")
    return job_match_record(row)


@app.get("/api/job-matches")
def list_job_matches(resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    with db() as connection:
        rows = connection.execute(
            "SELECT id, created_at, results_json FROM job_matches WHERE user_id = ? ORDER BY created_at DESC, rowid DESC",
            (user["id"],),
        ).fetchall()
    return {"matches": [job_match_record(row) for row in rows]}


@app.delete("/api/job-matches/{record_id}")
def delete_job_match(record_id: uuid.UUID, resume_session: str | None = Cookie(default=None)):
    user = session_user(resume_session)
    with db() as connection:
        result = connection.execute(
            "DELETE FROM job_matches WHERE id = ? AND user_id = ?",
            (str(record_id), user["id"]),
        )
    if not result.rowcount:
        raise HTTPException(status_code=404, detail="Eşleştirme bulunamadı.")
    return {"deleted": True}


@app.get("/api/model-status")
def model_status_endpoint():
    return model_status


def document_lines(container):
    for item in container.iter_inner_content():
        if isinstance(item, Paragraph):
            yield item.text
        elif isinstance(item, Table):
            for row in item.rows:
                seen = set()
                for cell in row.cells:
                    if cell._tc not in seen:
                        seen.add(cell._tc)
                        yield from document_lines(cell)


def extract_text(file: UploadFile) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    content = file.file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="Dosya boyutu 10 MB sınırını aşıyor.")

    if suffix not in {".pdf", ".docx"}:
        raise HTTPException(status_code=415, detail="Yalnızca PDF ve DOCX dosyaları desteklenir.")

    if suffix == ".pdf":
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as temp:
            temp.write(content)
            temp_path = temp.name
        try:
            parts = []
            with pdfplumber.open(temp_path) as pdf:
                for page in pdf.pages:
                    parts.append(page.extract_text() or "")
            text = "\n".join(parts)
        finally:
            os.unlink(temp_path)
    else:
        with tempfile.NamedTemporaryFile(suffix=".docx", delete=False) as temp:
            temp.write(content)
            temp_path = temp.name
        try:
            text = "\n".join(document_lines(Document(temp_path)))
        finally:
            os.unlink(temp_path)

    text = "\n".join(re.sub(r"[^\S\n]+", " ", line).strip() for line in text.splitlines()).strip()
    if len(text) < 80:
        raise HTTPException(
            status_code=422,
            detail="Bu dosyada okunabilir metin bulunamadı. Taranmış PDF ise önce OCR uygulayın.",
        )
    return text


def normalize(text: str) -> str:
    return text.translate(str.maketrans("İIĞÜŞÖÇığüşöç", "iigusocigusoc")).lower()


def snippet(text: str, *terms: str) -> str | None:
    normalized = normalize(text)
    for term in terms:
        index = normalized.find(normalize(term))
        if index >= 0:
            return text[max(0, index - 45):min(len(text), index + len(term) + 95)].strip()
    return None


def profile(text: str) -> dict:
    normalized = normalize(text)
    skills = [
        skill for skill in SKILLS
        if re.search(r"(?<![\w])" + re.escape(skill) + r"(?![\w])", normalized)
    ]
    section_patterns = {
        "deneyim": r"is deneyimi|deneyim|experience|work history",
        "egitim": r"egitim|education",
        "beceriler": r"beceri|yetenek|skills",
        "projeler": r"projeler|projects",
        "sertifikalar": r"sertifika|certifications",
    }
    sections = {
        key: bool(re.search(pattern, normalized))
        for key, pattern in section_patterns.items()
    }
    email = re.search(r"[A-Z0-Z._%+-]+@[A-Z0-Z.-]+\.[A-Z]{2,}", text, re.I)
    phone = re.search(r"(?:\+90|0)\s*(?:\d[\s-]*){10}", text)
    name_match = re.split(r"\n|İŞ DENEYİMİ|IS DENEYIMI|DENEYİM|EXPERİENCE|EXPERIENCE", text, maxsplit=1)
    name_candidate = name_match[0].strip().strip(" -")
    name_candidate = re.split(r"\b(?:E-mail|Email|Mail)\b", name_candidate, maxsplit=1)[0].strip()
    name = name_candidate if 3 <= len(name_candidate) <= 48 and re.fullmatch(
        r"[A-Za-zÇĞİÖŞÜçğıöşü\s.'-]+", name_candidate
    ) else None
    return {
        "name": name,
        "email": email.group(0) if email else None,
        "phone": phone.group(0) if phone else None,
        "skills": skills,
        "sections": sections,
    }


def calculate_ats(text: str, profile_data: dict) -> dict:
    word_count = len(text.split())
    present_sections = sum(1 for value in profile_data["sections"].values() if value)
    criteria = [
        {
            "key": "structure",
            "label": "Bölüm yapısı",
            "weight": 25,
            "score": min(25, present_sections * 6),
            "detail": "Deneyim, eğitim ve beceri bölümleri",
        },
        {
            "key": "readability",
            "label": "Okunabilirlik",
            "weight": 20,
            "score": 20 if 180 <= word_count <= 900 else 14 if word_count >= 120 else 8,
            "detail": f"{word_count} kelime",
        },
        {
            "key": "skills",
            "label": "Beceri kapsama",
            "weight": 20,
            "score": min(20, len(profile_data["skills"]) * 2),
            "detail": f"{len(profile_data['skills'])} teknik beceri",
        },
        {
            "key": "contact",
            "label": "İletişim bilgileri",
            "weight": 15,
            "score": (8 if profile_data["email"] else 0) + (7 if profile_data["phone"] else 0),
            "detail": "E-posta ve telefon mevcut" if profile_data["email"] and profile_data["phone"] else "İletişim alanı eksik",
        },
        {
            "key": "evidence",
            "label": "Somut kanıt",
            "weight": 20,
            "score": (12 if re.search(r"%|\d+", text) else 4) + (8 if re.search(r"proje|proje|achievement|success", text, re.I) else 0),
            "detail": "Nicel ifadeler tespit edildi" if re.search(r"%|\d+", text) else "Nicel kanıt zayıf",
        },
    ]
    total = min(100, sum(item["score"] for item in criteria))
    return {"total": total, "criteria": criteria, "wordCount": word_count}


class ModelEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    quotes: list[str] = Field(min_length=1, max_length=2)


def validate_model_evidence(generated: str, text: str) -> list[str]:
    result = ModelEvidence.model_validate_json(generated)
    if any(not 15 <= len(quote) <= 200 or quote not in text for quote in result.quotes):
        raise ValueError("Model yanıtı CV'den doğrulanabilir alıntılar içermiyor.")
    return result.quotes


def generate_model_evidence(text: str) -> tuple[list[str], str | None]:
    with model_lock:
        return _generate_model_evidence(text)


def _generate_model_evidence(text: str) -> tuple[list[str], str | None]:
    status = ensure_model()
    if not status["loaded"] or model is None or tokenizer is None:
        logger.warning("Model yüklenemedi: %s", status["error"])
        return [], "AI özeti kullanılamadı; aşağıdaki değerlendirme CV metninden otomatik oluşturuldu."

    prompt = (
        'Extract one or two exact quotes from the resume. Return only JSON in this format: '
        '{"quotes":["exact quote from resume"]}. Do not add or change words.\n'
        f"Resume:\n{text[:2200]}"
    )
    try:
        prompt_text = tokenizer.apply_chat_template(
            [{"role": "user", "content": prompt}], tokenize=False, add_generation_prompt=True
        )
        inputs = tokenizer(prompt_text, return_tensors="pt")
        with __import__("torch").no_grad():
            output = model.generate(**inputs, max_new_tokens=160, do_sample=False)
        generated = tokenizer.decode(output[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True)
        return validate_model_evidence(generated, text), None
    except (ValidationError, ValueError, RuntimeError, TypeError) as exc:
        logger.warning("Model yanıtı doğrulanamadı: %s", type(exc).__name__)
        return [], "AI yanıtı doğrulanamadı; aşağıdaki değerlendirme CV metninden otomatik oluşturuldu."


def build_summary(profile_data: dict) -> str:
    skills = profile_data["skills"]
    parts = [
        f"CV'de {len(skills)} teknik beceri tespit edildi: {', '.join(skills[:6])}."
        if skills else "CV'de desteklenen teknik becerilerden biri tespit edilemedi."
    ]
    labels = {"deneyim": "deneyim", "egitim": "eğitim", "beceriler": "beceri", "projeler": "proje", "sertifikalar": "sertifika"}
    present = [label for key, label in labels.items() if profile_data["sections"][key]]
    if present:
        parts.append(f"Tespit edilen bölüm başlıkları: {', '.join(present)}.")
    else:
        parts.append("Standart bölüm başlıkları tespit edilemedi; başlıkları belirginleştirin.")
    return " ".join(parts)


REWRITE_RULES = [
    (r"\byardımcı oldum\b", "destek verdim"),
    (r"\bgörev aldım\b", "görev üstlendim"),
    (r"\bçalışmalar yaptım\b", "çalışmalar yürüttüm"),
    (r"\bhelped with\b", "assisted with"),
]
REWRITE_PATTERN = re.compile("|".join(f"({pattern})" for pattern, _ in REWRITE_RULES), re.IGNORECASE)


def adapt_resume(text: str) -> dict:
    changes = []
    adapted_lines = []
    for line_number, line in enumerate(text.split("\n"), start=1):
        def replace(match):
            original = match.group()
            replacement = REWRITE_RULES[match.lastindex - 1][1]
            if original.isupper():
                replacement = replacement.upper()
            elif original[0].isupper():
                replacement = replacement[0].upper() + replacement[1:]
            changes.append({"line": line_number, "original": original, "updated": replacement})
            return replacement

        adapted_lines.append(REWRITE_PATTERN.sub(replace, line))
    return {"text": "\n".join(adapted_lines), "changes": changes}


def analyze(text: str) -> dict:
    profile_data = profile(text)
    ats = calculate_ats(text, profile_data)

    strengths = []
    weaknesses = []
    if len(profile_data["skills"]) >= 5:
        strengths.append({
            "title": "Teknik beceri çeşitliliği",
            "detail": f"{len(profile_data['skills'])} teknik beceri tespit edildi.",
            "source": snippet(text, profile_data["skills"][0]),
        })
    if profile_data["sections"]["deneyim"]:
        strengths.append({
            "title": "Deneyim bölümü mevcut",
            "detail": "İş deneyimi veya görev geçmişi bulunuyor.",
            "source": snippet(text, "deneyim", "experience", "work history"),
        })
    if profile_data["sections"]["projeler"]:
        strengths.append({
            "title": "Proje odaklı kanıt",
            "detail": "CV'de projeler veya uygulamalı çalışmalar görünür.",
            "source": snippet(text, "proje", "project"),
        })

    if not re.search(r"%|\d+", text):
        weaknesses.append({
            "title": "Zayıf nicel kanıt",
            "detail": "Metinde rakam veya yüzde işareti tespit edilmedi; uygun yerlerde ölçülebilir sonuçlar ekleyin.",
            "source": None,
        })
    if not profile_data["sections"]["egitim"]:
        weaknesses.append({
            "title": "Eğitim bölümü belirsiz",
            "detail": "Eğitim bölümü başlığı tespit edilmedi; varsa daha belirgin bir başlık kullanın.",
            "source": None,
        })
    if not profile_data["sections"]["sertifikalar"]:
        weaknesses.append({
            "title": "Sertifika görünürlüğü düşük",
            "detail": "Sertifika bölümü başlığı tespit edilmedi; varsa sertifikalarınızı belirginleştirin.",
            "source": None,
        })

    rewrite_cards = []
    experience_source = snippet(text, "sorumluluk", "responsible")
    project_source = snippet(text, "proje", "project")
    if experience_source:
        rewrite_cards.append({
            "label": "Deneyim",
            "current": experience_source,
            "proposed": "Sorumluluk aldığım süreçte kullanılan teknoloji, uygulanan aksiyon ve ölçülebilir sonucu tek cümlede belirtin.",
            "priority": "Yüksek",
        })
    if project_source:
        rewrite_cards.append({
            "label": "Etki",
            "current": project_source,
            "proposed": "Proje kapsamında [ölçüt] açısından [yüzde/sayı] iyileştirme sağlayarak [sonuç] elde ettim.",
            "priority": "Yüksek",
        })

    return {
        "profile": profile_data,
        "ats": ats,
        "strengths": strengths,
        "weaknesses": weaknesses,
        "rewriteCards": rewrite_cards,
        "missingByCategory": {
            "technical": ["Git", "CI/CD", "Cloud", "SQL"]
            if len(profile_data["skills"]) < 8 else ["CI/CD", "Cloud"],
        },
        "summary": build_summary(profile_data),
        "summaryEvidence": [],
        "summaryNotice": None,
        "summaryPending": True,
        "summaryVersion": 2,
    }


class EvidenceRequest(BaseModel):
    text: str = Field(min_length=80, max_length=2200)


@app.post("/api/model-evidence")
def model_evidence(payload: EvidenceRequest):
    evidence, notice = generate_model_evidence(payload.text)
    return {"summaryEvidence": evidence, "summaryNotice": notice}


class ResumeTextRequest(BaseModel):
    text: str = Field(min_length=80, max_length=5_000_000)


@app.post("/api/adapted-resume.docx")
def download_adapted_resume(payload: ResumeTextRequest):
    adapted = adapt_resume(payload.text)
    document = Document()
    try:
        for line in adapted["text"].split("\n"):
            document.add_paragraph(line)
        buffer = io.BytesIO()
        document.save(buffer)
    except ValueError as exc:
        logger.warning("Uyarlanmış CV belgesi oluşturulamadı: %s", type(exc).__name__)
        raise HTTPException(status_code=422, detail="CV metni DOCX biçimine dönüştürülemedi.") from exc
    buffer.seek(0)
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="uyarlanmis-cv.docx"', "Cache-Control": "no-store"},
    )


@app.post("/api/analyze")
def analyze_resume(file: UploadFile = File(...)):
    text = extract_text(file)
    return JSONResponse({"text": text, "analysis": analyze(text), "adaptation": adapt_resume(text)})
