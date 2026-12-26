import asyncio
import io
import unittest
from unittest.mock import patch

from docx import Document
from fastapi import UploadFile
from pydantic import ValidationError

import server


class AnalysisTests(unittest.TestCase):
    def test_model_output_requires_exact_cv_quotes_and_schema(self):
        text = "React ile arayüz geliştirdim ve SQL kullandım."
        self.assertEqual(
            server.validate_model_evidence('{"quotes":["React ile arayüz geliştirdim"]}', text),
            ["React ile arayüz geliştirdim"],
        )
        for invalid in (
            "I am a helpful AI assistant.",
            '{"quotes":["Gerçekte bulunmayan deneyim"]}',
            '{"quotes":["React ile arayüz geliştirdim"],"summary":"uydurma"}',
        ):
            with self.subTest(invalid=invalid):
                with self.assertRaises((ValueError, ValidationError)):
                    server.validate_model_evidence(invalid, text)

    @patch("server.generate_model_evidence")
    def test_summary_and_sources_use_actual_turkish_cv(self, model):
        text = (
            "İŞ DENEYİMİ React ve JavaScript kullanarak arayüz geliştirdim. "
            "EĞİTİM Bilgisayar mühendisliği. BECERİLER SQL ve Python."
        )
        result = server.analyze(text)
        self.assertIn("react", result["summary"])
        self.assertNotIn("java,", result["summary"])
        self.assertTrue(result["profile"]["sections"]["deneyim"])
        experience = next(item for item in result["strengths"] if item["title"] == "Deneyim bölümü mevcut")
        self.assertIn("DENEYİMİ", experience["source"])
        self.assertIsNone(result["weaknesses"][-1]["source"])
        self.assertTrue(result["summaryPending"])
        self.assertEqual(result["summaryEvidence"], [])
        model.assert_not_called()
        self.assertEqual(result["summaryVersion"], 2)

    @patch("server.generate_model_evidence", return_value=([], "AI yanıtı doğrulanamadı."))
    def test_evidence_endpoint_reports_model_failure(self, model):
        text = "React ile uygulama geliştirdim. " * 4
        result = server.model_evidence(server.EvidenceRequest(text=text))
        model.assert_called_once_with(text)
        self.assertEqual(result["summaryEvidence"], [])
        self.assertIn("doğrulanamadı", result["summaryNotice"])

    def test_adaptation_applies_and_reports_only_actual_changes(self):
        text = "EĞİTİM\nProjeye yardımcı oldum. Ekipte görev aldım.\nSQL ve Python kullandım."
        result = server.adapt_resume(text)
        self.assertEqual(
            result["text"],
            "EĞİTİM\nProjeye destek verdim. Ekipte görev üstlendim.\nSQL ve Python kullandım.",
        )
        self.assertEqual(
            result["changes"],
            [
                {"line": 2, "original": "yardımcı oldum", "updated": "destek verdim"},
                {"line": 2, "original": "görev aldım", "updated": "görev üstlendim"},
            ],
        )
        unchanged = "EĞİTİM\nPython ve SQL ile yazılım geliştirdim."
        self.assertEqual(server.adapt_resume(unchanged), {"text": unchanged, "changes": []})

    def test_docx_extraction_keeps_paragraphs_and_table_text(self):
        document = Document()
        document.add_paragraph("DENEYİM")
        table = document.add_table(rows=1, cols=1)
        table.cell(0, 0).text = "Projeye yardımcı oldum. " * 4
        document.add_paragraph("EĞİTİM")
        buffer = io.BytesIO()
        document.save(buffer)
        buffer.seek(0)
        extracted = server.extract_text(UploadFile(file=buffer, filename="cv.docx"))
        self.assertEqual(extracted, f"DENEYİM\n{('Projeye yardımcı oldum. ' * 4).strip()}\nEĞİTİM")

    def test_download_contains_adapted_text(self):
        text = "DENEYİM\n" + "Projeye yardımcı oldum. " * 4
        response = server.download_adapted_resume(server.ResumeTextRequest(text=text))

        async def read_body():
            return b"".join([chunk async for chunk in response.body_iterator])

        document = Document(io.BytesIO(asyncio.run(read_body())))
        result = "\n".join(paragraph.text for paragraph in document.paragraphs)
        self.assertEqual(result, server.adapt_resume(text)["text"])
        self.assertNotIn("yardımcı oldum", result)


if __name__ == "__main__":
    unittest.main()
