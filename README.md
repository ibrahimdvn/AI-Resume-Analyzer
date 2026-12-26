<div align="center">

![AI Resume Analyzer Logo](public/banner.png)

<h2><kbd>&nbsp;&nbsp;DEMO&nbsp;&nbsp;</kbd></h2>

# AI Resume Analyzer

**EN / TR** — [English](#english) · [Türkçe](#türkçe)

[![React](https://img.shields.io/badge/Frontend-React%20%2B%20Vite-111111?style=flat-square)](#architecture-and-tech-stack)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-111111?style=flat-square)](#architecture-and-tech-stack)
[![Model](https://img.shields.io/badge/Local%20LLM-SmolLM2--135M--Instruct-C6F420?style=flat-square&labelColor=111111)](#reliability-and-grounding)
[![SQLite](https://img.shields.io/badge/Database-SQLite-111111?style=flat-square)](#architecture-and-tech-stack)

</div>

---

<a name="english"></a>
## English

<details open>
<summary><b>Click to collapse / expand English documentation</b></summary>

<br>

**A privacy-first career analysis platform that parses PDF and DOCX resumes locally, measures deterministic ATS compatibility, and performs skill-based matching against open-source job listings.**

### Overview

Unlike classic tools that "send your resume to a third-party API and return a wall of text," **AI Resume Analyzer** is built on the principles of **grounded analysis, deterministic scoring, and privacy-first local processing**. Its interface adopts a clean **Swiss / Editorial** design language free of AI template clichés.

#### Key Features
- **Local Document Parsing:** Temporarily processes PDF (`pdfplumber`) and DOCX (`python-docx`) files; displays an OCR warning for scanned (image-only) PDFs.
- **Transparent ATS Scoring:** Weighted, deterministic calculation in code instead of arbitrary LLM estimates.
- **Grounded Reporting:** Locally downloads `HuggingFaceTB/SmolLM2-135M-Instruct` and validates exact quotes taken verbatim from the resume text against a JSON schema.
- **Adapted Draft Export:** Improves supported phrasing patterns without fabricating new experience, displays every change made, and exports the result as a DOCX file.
- **Skill-Based Job Matching:** Compares listings fetched from the public APIs of Jobicy and Arbeitnow against resume skills directly in the browser.
- **Account and History Management:** Light/dark theme toggle, profile picture cropping, session security, history management, and secure account deletion.

---

### Architecture and Tech Stack

| Layer | Technology / Approach | Responsibility |
| :--- | :--- | :--- |
| **Frontend** | React + Vite | Single-page application (SPA), client-side job matching, and theme management |
| **Backend** | FastAPI (Python) | Document parsing, deterministic ATS calculation, session and account management |
| **Local LLM** | `HuggingFaceTB/SmolLM2-135M-Instruct` | Locally executed model under `.hf-cache` that selects and validates resume quotes |
| **Data Storage** | SQLite (`app.db`) + Browser Storage | Accounts, sessions, and job matches in SQLite; resume analysis summaries in the browser |
| **Job Sources** | Jobicy & Arbeitnow API | Public first-page listings (15-minute in-memory cache) |

> **Design and Typography Note:** Interface fonts (*DM Sans* and *Manrope*) and icons are bundled into the build; no external runtime connection (such as Google Fonts) is required.

---

### ATS Scoring Formula

The ATS score is calculated completely deterministically out of **100**:

| Criterion | Weight | Scoring Rule |
| :--- | :---: | :--- |
| **Section structure** | **25** | Based on detected experience, education, skills, projects, and certifications sections (max. 25) |
| **Readability** | **20** | 180–900 words: **20** · 120–179 words: **14** · Other ranges: **8** |
| **Skill coverage** | **20** | 2 points per detected technical skill (max. 20) |
| **Concrete evidence** | **20** | Percentages/numbers: **12** · Project or achievement signals: **8** |
| **Contact details** | **15** | Email: **8** · Phone: **7** |

#### Job Matching Limitations
- Listings fetched from the first pages of the public Jobicy and Arbeitnow APIs are compared **in the browser** against supported technical skills found in the resume.
- Listings with at least 1 matching skill are ranked by overlap count (max. 100 results).
- If a source is unreachable, a partial-results warning is displayed.
- This ranking does not measure hiring probability; location and application requirements must be verified separately at the original listing source.
- **Commercial Use Note:** Arbeitnow may require an agreement with the provider for commercial use; verify terms of service before deployment.

---

### Reliability and Grounding

- **Progressive Response Flow:** The overall assessment is generated immediately from detected skills and section headings. The local model prepares quotes in the background (initial download/loading may take some time).
- **Schema Validation:** Model output is validated against a JSON schema, and **only quotes found verbatim in the resume text** are included in the report. If the model is unavailable or the output fails validation, this is explicitly stated.
- **Hallucination Protection:** Rewrite suggestions are templated actions showing how to make existing statements measurable without fabricating new experience or achievements.
- **DOCX Draft Warning:** Because the exported draft is rebuilt from extracted text, the original file's tables, images, and header/footer layout are not preserved; users should review the draft after downloading.

---

### Privacy and Security

- **Temporary File Processing:** PDF/DOCX files are processed temporarily on the local backend and deleted upon completion. Resume text is never sent to any third-party LLM API.
- **Client-Side Job Matching:** During job matching, the resume is read solely in the browser; neither the file nor its text is sent to the server. Requests to job APIs contain no resume or skill data (providers may see the connecting IP address).
- **Separated History Storage:**
  - *Resume Analysis History:* Only the name, date, score, and structured summary (not the raw file) are stored **in the current browser scoped to the account ID** (not synced across different browsers).
  - *Job Match History:* Listing summaries, links, and matched skills are stored per account in the server-side SQLite database.
- **Account and Session Security:**
  - Session cookies use the `Secure`, `HttpOnly`, and `SameSite=Strict` flags.
  - Profile images (max. 2 MB JPEG/PNG/WebP) are cropped and resized in the browser before being stored in SQLite.
  - Changing the password requires the current password and terminates all other sessions.
  - Deleting an account requires password + confirmation; all server-side account data and the resume analysis history in the browser where deletion occurs are removed (local records in other browsers cannot be deleted automatically).
- **Legacy Version Data:** Older browser records not linked to an account are not assigned to any account, displayed, or automatically deleted.

---

### Main Screens

- **Landing:** Value proposition, workflow steps, and sample analysis report
- **Dashboard:** Recent analyses and summary metrics
- **New Analysis:** PDF/DOCX upload, overall summary, content improvements, and career roadmap
- **Job Matching:** Resume selection and skill-based ranking of listings from multiple sources
- **History:** Quick access to previous structured reports and job matches
- **Account Settings:** Profile picture, password change, and account deletion

*Refreshing the page preserves the active screen and saved reports; for privacy, raw resumes or unsaved actions are not restored.*

---

### Installation and Running

#### 1. Environment Variables
Copy `.env.example` to `.env`. An internet connection is required to fetch job listings; **no API key is required**.

> When migrating to the new session system, existing users must sign in once again.

#### 2. Local Development (Windows PowerShell / Terminal)

```powershell
npm.cmd install
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd start
