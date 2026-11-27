"""Unit and integration tests for resume parsing service.

Covers:
A. Valid PDF extraction
B. Valid DOCX extraction
C. Multi-page PDF
D. Multi-paragraph DOCX
E. .doc rejection
F. Unsupported extension rejection
G. Empty upload rejection
H. Empty/unextractable document rejection
I. Text normalization
J. Unicode text
K. Parser does not modify source files
L. Parser does not call Gemini
M. Parser does not call Groq
N. API endpoint tests (POST /api/resume/parse)
"""

import io
import sys
import pytest
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from docx import Document
from starlette.testclient import TestClient

from app.dependencies import get_current_user
from app.main import app
from app.services.resume_parser import (
    CorruptedDocumentError,
    EmptyDocumentError,
    FileSizeLimitError,
    LegacyDocError,
    UnsupportedFileTypeError,
    clean_extracted_text,
    parse_docx_bytes,
    parse_pdf_bytes,
    parse_resume_bytes,
)


def create_in_memory_pdf(pages_text: list[str]) -> bytes:
    """Helper to generate a valid PDF byte buffer in-memory with custom page texts."""
    writer = PdfWriter()
    for text in pages_text:
        page = writer.add_blank_page(width=400, height=400)
        stream = DecodedStreamObject()
        # Escape parenthesis in PDF text literal
        safe_text = text.replace("(", "\\(").replace(")", "\\)")
        stream.set_data(f"BT /Helvetica 12 Tf 50 350 Td ({safe_text}) Tj ET".encode("latin1", "replace"))
        page[NameObject("/Contents")] = stream

        fdict = DictionaryObject({
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        })
        fonts_dict = DictionaryObject({NameObject("/Helvetica"): fdict})
        res = DictionaryObject({NameObject("/Font"): fonts_dict})
        page[NameObject("/Resources")] = res

    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def create_in_memory_docx(paragraphs: list[str], table_rows: list[list[str]] | None = None) -> bytes:
    """Helper to generate a valid DOCX byte buffer in-memory."""
    doc = Document()
    for p in paragraphs:
        doc.add_paragraph(p)

    if table_rows:
        table = doc.add_table(rows=len(table_rows), cols=len(table_rows[0]))
        for r_idx, row_data in enumerate(table_rows):
            for c_idx, cell_data in enumerate(row_data):
                table.cell(r_idx, c_idx).text = cell_data

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# ==============================================================================
# A & C: PDF EXTRACTION & MULTI-PAGE PDF
# ==============================================================================

def test_valid_single_page_pdf():
    """Test A: Valid PDF extraction."""
    pdf_bytes = create_in_memory_pdf(["Jane Doe - Cloud Architect\nSkills: AWS, Python"])
    result = parse_resume_bytes(pdf_bytes, "resume.pdf")

    assert result["filename"] == "resume.pdf"
    assert result["file_type"] == "pdf"
    assert "Jane Doe - Cloud Architect" in result["text"]
    assert result["page_count"] == 1
    assert result["character_count"] == len(result["text"])


def test_multi_page_pdf():
    """Test C: Multi-page PDF extraction."""
    pages = [
        "Alex Rivera - Senior Data Scientist\nPage 1 Summary: 8 years in ML",
        "Page 2 Experience: Tech Lead at DataCorp\nPublications: 3 papers",
        "Page 3 Education: MS Computer Science, Stanford University",
    ]
    pdf_bytes = create_in_memory_pdf(pages)
    result = parse_resume_bytes(pdf_bytes, "alex_rivera_cv.pdf")

    assert result["page_count"] == 3
    assert "Page 1 Summary" in result["text"]
    assert "Page 2 Experience" in result["text"]
    assert "Page 3 Education" in result["text"]


# ==============================================================================
# B & D: DOCX EXTRACTION & MULTI-PARAGRAPH DOCX
# ==============================================================================

def test_valid_docx_extraction():
    """Test B: Valid DOCX extraction."""
    docx_bytes = create_in_memory_docx([
        "Jordan Lee - Full Stack Engineer",
        "Proficient in TypeScript, Python, PostgreSQL",
    ])
    result = parse_resume_bytes(docx_bytes, "jordan_resume.docx")

    assert result["filename"] == "jordan_resume.docx"
    assert result["file_type"] == "docx"
    assert "Jordan Lee - Full Stack Engineer" in result["text"]
    assert result["page_count"] == 1
    assert result["character_count"] == len(result["text"])


def test_multi_paragraph_and_tables_docx():
    """Test D: Multi-paragraph DOCX with tabular data."""
    paragraphs = [
        "Priya Sharma - Lead Frontend Architect",
        "Professional Summary: 10 years experience building enterprise applications.",
        "Key Projects: Microfrontend migration, Design system rollout.",
    ]
    tables = [
        ["Skill Category", "Technologies"],
        ["Frontend", "React, Vanilla JS, HTML5, CSS3"],
        ["Backend", "FastAPI, Python, Node.js"],
    ]
    docx_bytes = create_in_memory_docx(paragraphs, tables)
    result = parse_resume_bytes(docx_bytes, "priya_resume.docx")

    assert "Priya Sharma - Lead Frontend Architect" in result["text"]
    assert "Skill Category | Technologies" in result["text"]
    assert "Frontend | React, Vanilla JS, HTML5, CSS3" in result["text"]
    assert "Backend | FastAPI, Python, Node.js" in result["text"]


# ==============================================================================
# E: LEGACY .DOC REJECTION
# ==============================================================================

def test_legacy_doc_rejection():
    """Test E: Binary Word 97-2003 .doc is rejected with explicit message."""
    fake_doc_bytes = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"  # OLE Compound Document signature
    with pytest.raises(LegacyDocError) as exc_info:
        parse_resume_bytes(fake_doc_bytes, "my_old_resume.doc")

    assert "Legacy .doc (Word 97-2003 binary format)" in str(exc_info.value)
    assert ".docx or .pdf" in str(exc_info.value)


# ==============================================================================
# F: UNSUPPORTED EXTENSION REJECTION
# ==============================================================================

@pytest.mark.parametrize("unsupported_filename", ["resume.txt", "cv.png", "notes.rtf", "doc.odt", "profile"])
def test_unsupported_extensions(unsupported_filename):
    """Test F: Unsupported extensions are rejected."""
    with pytest.raises(UnsupportedFileTypeError) as exc_info:
        parse_resume_bytes(b"some bytes", unsupported_filename)

    assert "Unsupported file type" in str(exc_info.value)
    assert "Please upload a PDF or DOCX file." in str(exc_info.value)


# ==============================================================================
# G & H: EMPTY UPLOAD & EMPTY DOCUMENT REJECTION
# ==============================================================================

def test_empty_bytes_rejection():
    """Test G: Zero-byte upload is rejected."""
    with pytest.raises(EmptyDocumentError) as exc_info:
        parse_resume_bytes(b"", "empty.pdf")

    assert "empty" in str(exc_info.value).lower()


def test_pdf_without_readable_text():
    """Test H: PDF with blank pages / no extractable text is rejected."""
    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)  # Page with no text stream
    buf = io.BytesIO()
    writer.write(buf)
    blank_pdf_bytes = buf.getvalue()

    with pytest.raises(EmptyDocumentError) as exc_info:
        parse_resume_bytes(blank_pdf_bytes, "blank_scanned.pdf")

    assert "contains no readable text" in str(exc_info.value)


def test_corrupted_pdf_header():
    """Test H2: Corrupted PDF header is rejected."""
    with pytest.raises(CorruptedDocumentError) as exc_info:
        parse_resume_bytes(b"not a real pdf file content", "corrupted.pdf")

    assert "PDF" in str(exc_info.value)


# ==============================================================================
# I: TEXT NORMALIZATION
# ==============================================================================

def test_text_normalization():
    """Test I: Text normalization parity with JavaScript cleanExtractedText."""
    raw_input = (
        "  \r\n"
        "Header Line 1   \r\n"
        "Line 2 with NBSP\u00A0here\x07\x1F\n"
        "\n"
        "\n"
        "\n"
        "Line 3 after excessive newlines\twith tab   \n"
        "\n"
        "Final Line.  \n"
    )
    cleaned = clean_extracted_text(raw_input)

    expected = (
        "Header Line 1\n"
        "Line 2 with NBSP here\n\n"
        "Line 3 after excessive newlines\twith tab\n\n"
        "Final Line."
    )
    assert cleaned == expected


# ==============================================================================
# J: UNICODE TEXT
# ==============================================================================

def test_unicode_text_handling():
    """Test J: Unicode accents, em-dashes, and international characters."""
    unicode_para = "Resume — François Müller • Zürich, Switzerland • Naïve Bayes & Développeur"
    docx_bytes = create_in_memory_docx([unicode_para])
    result = parse_resume_bytes(docx_bytes, "francois.docx")

    assert "François Müller" in result["text"]
    assert "Zürich, Switzerland" in result["text"]
    assert "Naïve Bayes & Développeur" in result["text"]


# ==============================================================================
# K: PARSER DOES NOT MODIFY SOURCE FILES
# ==============================================================================

def test_parser_immutability():
    """Test K: Byte buffer is not mutated during parsing."""
    docx_bytes = create_in_memory_docx(["Testing immutability of input buffer"])
    bytes_copy = bytes(docx_bytes)

    _ = parse_resume_bytes(docx_bytes, "immutable.docx")
    assert docx_bytes == bytes_copy


# ==============================================================================
# L & M: ZERO GEMINI OR GROQ INVOCATION
# ==============================================================================

def test_no_ai_dependencies():
    """Test L & M: Assert resume_parser service has zero imports/calls to Gemini or Groq."""
    import app.services.resume_parser as parser_module

    module_source = open(parser_module.__file__, "r", encoding="utf-8").read()
    assert "google" not in module_source.lower()
    assert "gemini" not in module_source.lower()
    assert "groq" not in module_source.lower()
    assert "openai" not in module_source.lower()


# ==============================================================================
# N: API ENDPOINT TESTS (POST /api/resume/parse)
# ==============================================================================

class MockUser:
    def __init__(self, user_id="11111111-2222-3333-4444-555555555555", email="candidate@proofread.career"):
        self.id = user_id
        self.email = email


@pytest.fixture
def mock_auth():
    app.dependency_overrides[get_current_user] = lambda: MockUser()
    yield
    app.dependency_overrides.clear()


def test_api_parse_unauthenticated():
    """Test N0: POST /api/resume/parse rejects unauthenticated requests with HTTP 401."""
    client = TestClient(app)
    response = client.post(
        "/api/resume/parse",
        files={"file": ("candidate.pdf", b"%PDF-1.4...", "application/pdf")},
    )
    assert response.status_code == 401


def test_api_parse_valid_pdf(mock_auth):
    """Test N1: POST /api/resume/parse with valid PDF."""
    client = TestClient(app)
    pdf_bytes = create_in_memory_pdf(["API Test Candidate\nSenior Software Engineer"])

    response = client.post(
        "/api/resume/parse",
        files={"file": ("candidate.pdf", pdf_bytes, "application/pdf")},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["filename"] == "candidate.pdf"
    assert data["file_type"] == "pdf"
    assert "API Test Candidate" in data["text"]
    assert data["page_count"] == 1
    assert data["character_count"] == len(data["text"])


def test_api_parse_valid_docx(mock_auth):
    """Test N2: POST /api/resume/parse with valid DOCX."""
    client = TestClient(app)
    docx_bytes = create_in_memory_docx(["API Test Candidate", "Product Manager"])

    response = client.post(
        "/api/resume/parse",
        files={
            "file": (
                "candidate.docx",
                docx_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )

    assert response.status_code == 200
    data = response.json()
    assert data["filename"] == "candidate.docx"
    assert data["file_type"] == "docx"
    assert "API Test Candidate" in data["text"]


def test_api_rejects_legacy_doc(mock_auth):
    """Test N3: POST /api/resume/parse rejects .doc with HTTP 400 and explicit message."""
    client = TestClient(app)
    response = client.post(
        "/api/resume/parse",
        files={"file": ("resume.doc", b"fake binary doc content", "application/msword")},
    )

    assert response.status_code == 400
    assert "Word 97-2003 binary format" in response.json()["detail"]


def test_api_rejects_unsupported_format(mock_auth):
    """Test N4: POST /api/resume/parse rejects unsupported extensions with HTTP 400."""
    client = TestClient(app)
    response = client.post(
        "/api/resume/parse",
        files={"file": ("resume.txt", b"plain text content", "text/plain")},
    )

    assert response.status_code == 400
    assert "Unsupported file type: .txt" in response.json()["detail"]


def test_api_rejects_empty_file(mock_auth):
    """Test N5: POST /api/resume/parse rejects empty file with HTTP 422."""
    client = TestClient(app)
    response = client.post(
        "/api/resume/parse",
        files={"file": ("empty.pdf", b"", "application/pdf")},
    )

    assert response.status_code == 422
