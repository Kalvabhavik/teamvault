"""Structure-aware document parser (PyMuPDF PDF, DOCX XML, Markdown, TXT)."""

from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from xml.etree import ElementTree as ET

_MD_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$")


@dataclass(frozen=True)
class ParsedPageSection:
    """A parsed section preserving exact 1-based page number and section title."""

    page_number: int
    section_title: str
    text: str


def _parse_pdf(data: bytes) -> tuple[list[ParsedPageSection], int]:
    import fitz  # PyMuPDF

    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ValueError(f"Corrupted or unreadable PDF document: {exc}") from exc

    sections: list[ParsedPageSection] = []
    page_count = len(doc)
    if page_count == 0:
        raise ValueError("PDF contains zero pages.")

    current_heading = "Introduction"
    for page_idx in range(page_count):
        page = doc.load_page(page_idx)
        page_num = page_idx + 1
        blocks = page.get_text("dict").get("blocks", [])
        page_lines: list[str] = []

        for block in blocks:
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                spans = line.get("spans", [])
                line_text = "".join(str(s.get("text", "")) for s in spans).strip()
                if not line_text:
                    continue
                max_font = max((float(s.get("size", 10.0)) for s in spans), default=10.0)
                is_bold = any("bold" in str(s.get("font", "")).lower() for s in spans)
                if (max_font >= 13.5 or (is_bold and len(line_text) <= 80)) and len(line_text) >= 3:
                    # Flush text accumulated under previous heading
                    if page_lines:
                        sections.append(
                            ParsedPageSection(
                                page_number=page_num,
                                section_title=current_heading,
                                text="\n".join(page_lines),
                            )
                        )
                        page_lines = []
                    current_heading = line_text[:120]
                else:
                    page_lines.append(line_text)

        if page_lines:
            sections.append(
                ParsedPageSection(
                    page_number=page_num,
                    section_title=current_heading,
                    text="\n".join(page_lines),
                )
            )

    doc.close()
    if not sections:
        raise ValueError("PDF contains no extractable text.")
    return sections, page_count


def _parse_docx(data: bytes) -> tuple[list[ParsedPageSection], int]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            if "word/document.xml" not in zf.namelist():
                raise ValueError("DOCX missing word/document.xml")
            xml_bytes = zf.read("word/document.xml")
    except zipfile.BadZipFile as exc:
        raise ValueError(f"Corrupted DOCX archive: {exc}") from exc

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise ValueError(f"Invalid DOCX XML: {exc}") from exc

    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    sections: list[ParsedPageSection] = []
    current_heading = "Document"
    buf: list[str] = []

    for para in root.findall(".//w:body/w:p", ns):
        p_style_el = para.find("./w:pPr/w:pStyle", ns)
        style_val = p_style_el.attrib.get(f"{{{ns['w']}}}val", "") if p_style_el is not None else ""
        text = "".join(t.text or "" for t in para.findall(".//w:t", ns)).strip()
        if not text:
            continue
        if style_val.lower().startswith("heading"):
            if buf:
                sections.append(
                    ParsedPageSection(
                        page_number=1,
                        section_title=current_heading,
                        text="\n".join(buf),
                    )
                )
                buf = []
            current_heading = text[:120]
        else:
            buf.append(text)

    if buf:
        sections.append(
            ParsedPageSection(page_number=1, section_title=current_heading, text="\n".join(buf))
        )
    if not sections:
        raise ValueError("DOCX contains no extractable text.")
    return sections, 1


def _parse_markdown_or_text(data: bytes) -> tuple[list[ParsedPageSection], int]:
    try:
        raw = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError(f"Text document is not valid UTF-8: {exc}") from exc

    sections: list[ParsedPageSection] = []
    current_heading = "Overview"
    buf: list[str] = []
    page_num = 1

    for line in raw.splitlines():
        stripped = line.strip()
        if stripped == "---page---":
            if buf:
                sections.append(
                    ParsedPageSection(
                        page_number=page_num,
                        section_title=current_heading,
                        text="\n".join(buf),
                    )
                )
                buf = []
            page_num += 1
            continue

        match = _MD_HEADING_RE.match(stripped)
        if match:
            if buf:
                sections.append(
                    ParsedPageSection(
                        page_number=page_num,
                        section_title=current_heading,
                        text="\n".join(buf),
                    )
                )
                buf = []
            current_heading = match.group(2).strip()[:120]
        elif stripped:
            buf.append(line)

    if buf:
        sections.append(
            ParsedPageSection(page_number=page_num, section_title=current_heading, text="\n".join(buf))
        )
    if not sections:
        raise ValueError("Text document contains no readable content.")
    return sections, page_num


def parse_document_bytes(
    *, data: bytes, filename: str, content_type: str = ""
) -> tuple[list[ParsedPageSection], int]:
    """Parse PDF, DOCX, Markdown, or TXT bytes into structure-aware page sections."""
    if not data:
        raise ValueError("Document payload is empty.")

    ext = Path(filename).suffix.lower()
    ct = content_type.lower()

    if ext == ".pdf" or "pdf" in ct:
        return _parse_pdf(data)
    if ext == ".docx" or "wordprocessingml" in ct:
        return _parse_docx(data)
    if ext in {".md", ".markdown", ".txt", ".csv", ".json", ".py", ".log"} or ct.startswith("text/"):
        return _parse_markdown_or_text(data)

    # Fallback: try PDF magic bytes first, else UTF-8 text
    if data[:4] == b"%PDF":
        return _parse_pdf(data)
    return _parse_markdown_or_text(data)
