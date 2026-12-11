"""Tests for structure-aware parser (PDF, DOCX, MD) and contextual chunker."""

from __future__ import annotations

import io
import zipfile
from uuid import uuid4

import fitz
import pytest

from worker.pipeline.chunker import build_contextual_chunks
from worker.pipeline.parser import parse_document_bytes


def _make_sample_pdf_bytes() -> bytes:
    doc = fitz.open()
    page1 = doc.new_page()
    page1.insert_text((72, 72), "Database Failover", fontsize=16)
    page1.insert_text((72, 110), "Target RTO is 15 minutes for primary PostgreSQL failover.", fontsize=11)
    page2 = doc.new_page()
    page2.insert_text((72, 72), "Escalation Matrix", fontsize=16)
    page2.insert_text((72, 110), "Contact SRE Lead Alice if replication lag exceeds 30 seconds.", fontsize=11)
    raw = doc.tobytes()
    doc.close()
    return raw


def _make_sample_docx_bytes() -> bytes:
    xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Architecture Overview</w:t></w:r></w:p>
        <w:p><w:r><w:t>TeamVault enforces ReBAC permissions via OpenFGA.</w:t></w:r></w:p>
      </w:body>
    </w:document>"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("word/document.xml", xml)
    return buf.getvalue()


def test_parse_pdf_preserves_pages_and_headings_and_contextual_chunks() -> None:
    pdf_bytes = _make_sample_pdf_bytes()
    sections, page_count = parse_document_bytes(
        data=pdf_bytes, filename="runbook.pdf", content_type="application/pdf"
    )
    assert page_count == 2
    assert any(s.page_number == 1 for s in sections)
    assert any(s.page_number == 2 for s in sections)

    doc_id = uuid4()
    chunks = build_contextual_chunks(doc_id=doc_id, title="SRE Runbook", sections=sections)
    assert len(chunks) >= 2
    assert chunks[0].contextual_text.startswith("[Document: SRE Runbook |")

    # Deterministic point IDs across repeated runs
    chunks_again = build_contextual_chunks(doc_id=doc_id, title="SRE Runbook", sections=sections)
    assert [c.point_id for c in chunks] == [c.point_id for c in chunks_again]


def test_parse_docx_and_markdown_and_reject_corrupt_pdf() -> None:
    docx_sections, _ = parse_document_bytes(
        data=_make_sample_docx_bytes(), filename="arch.docx"
    )
    assert docx_sections[0].section_title == "Architecture Overview"
    assert "OpenFGA" in docx_sections[0].text

    md_sections, pages = parse_document_bytes(
        data=b"# Policy\nAll keys rotate every 90 days.\n---page---\n## Audit\nLogs retained.",
        filename="policy.md",
    )
    assert pages == 2
    assert md_sections[0].section_title == "Policy"
    assert md_sections[1].section_title == "Audit"
    assert md_sections[1].page_number == 2

    with pytest.raises(ValueError):
        parse_document_bytes(data=b"not-a-valid-pdf-binary", filename="broken.pdf")
