"""Resume parser service for extracting text from PDF and DOCX files.

Faithfully reproduces the behavior, validation rules, error messages,
and text-cleaning normalization of the original resume parser.
Zero external LLM calls and zero filesystem persistence.
"""

import io
import re
from typing import Dict, Optional, Tuple
from pypdf import PdfReader
from docx import Document


MAX_RESUME_SIZE_BYTES = 20 * 1024 * 1024  # 20 MB

LEGACY_DOC_ERROR_MESSAGE = (
    "Legacy .doc (Word 97-2003 binary format) is not reliably supported for direct "
    "text extraction. Please save or export your resume as .docx or .pdf and upload again."
)

EMPTY_DOCUMENT_ERROR_MESSAGE = (
    "The uploaded document contains no readable text. If this is a scanned image "
    "or photo PDF, please provide a text-based PDF or DOCX."
)


class ResumeParserError(Exception):
    """Base exception for resume parsing errors."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class LegacyDocError(ResumeParserError):
    """Raised when an unsupported legacy .doc file is uploaded."""

    def __init__(self):
        super().__init__(LEGACY_DOC_ERROR_MESSAGE, status_code=400)


class UnsupportedFileTypeError(ResumeParserError):
    """Raised when an unsupported file extension or format is uploaded."""

    def __init__(self, extension: str):
        ext_label = f".{extension}" if extension else "unknown"
        message = f"Unsupported file type: {ext_label}. Please upload a PDF or DOCX file."
        super().__init__(message, status_code=400)


class EmptyDocumentError(ResumeParserError):
    """Raised when an empty file or document with no extractable text is uploaded."""

    def __init__(self, message: Optional[str] = None):
        super().__init__(message or EMPTY_DOCUMENT_ERROR_MESSAGE, status_code=422)


class FileSizeLimitError(ResumeParserError):
    """Raised when uploaded file exceeds the 20MB limit."""

    def __init__(self):
        super().__init__("File size exceeds the 20 MB limit.", status_code=413)


class CorruptedDocumentError(ResumeParserError):
    """Raised when document content is corrupted or unreadable."""

    def __init__(self, format_name: str, detail: str):
        super().__init__(f"{format_name} parsing error: {detail}", status_code=422)


def clean_extracted_text(raw: str) -> str:
    """Cleans and normalizes extracted resume text.

    Parity rules matching TypeScript cleanExtractedText:
    - Normalizes line breaks (\r\n -> \n, \r -> \n)
    - Converts non-breaking spaces (\u00A0) to standard spaces
    - Strips unprintable control characters while preserving \n and \t ([\x00-\x08\x0B\x0C\x0E-\x1F\x7F])
    - Trims trailing line whitespace
    - Collapses excessive blank lines (3+ \n -> 2 \n)
    - Trims overall leading and trailing whitespace
    """
    if not raw:
        return ""

    # 1. Normalize line breaks
    text = raw.replace("\r\n", "\n").replace("\r", "\n")

    # 2. Non-breaking spaces to standard space
    text = text.replace("\u00A0", " ")

    # 3. Remove non-printable control chars except \t and \n
    text = re.sub(r"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]", "", text)

    # 4. Split lines and trim trailing whitespace per line
    lines = [line.rstrip() for line in text.split("\n")]
    text = "\n".join(lines)

    # 5. Collapse 3+ consecutive newlines to 2
    text = re.sub(r"\n{3,}", "\n\n", text)

    # 6. Trim leading/trailing whitespace
    return text.strip()


def parse_pdf_bytes(buffer: bytes) -> Tuple[str, int]:
    """Extracts plain text and page count from a PDF byte buffer."""
    try:
        reader = PdfReader(io.BytesIO(buffer))
        page_count = len(reader.pages)
        if page_count == 0:
            raise EmptyDocumentError()

        extracted_parts = []
        for page in reader.pages:
            page_text = page.extract_text() or ""
            if page_text.strip():
                extracted_parts.append(page_text.strip())

        raw_text = "\n\n".join(extracted_parts)
        cleaned = clean_extracted_text(raw_text)
        return cleaned, max(1, page_count)
    except EmptyDocumentError:
        raise
    except Exception as err:
        raise CorruptedDocumentError("PDF", str(err))


def parse_docx_bytes(buffer: bytes) -> Tuple[str, int]:
    """Extracts plain text from a DOCX byte buffer."""
    try:
        doc = Document(io.BytesIO(buffer))
        extracted_parts = []

        # 1. Extract paragraphs
        for paragraph in doc.paragraphs:
            text = paragraph.text.strip()
            if text:
                extracted_parts.append(text)

        # 2. Extract table content
        for table in doc.tables:
            for row in table.rows:
                row_cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                if row_cells:
                    extracted_parts.append(" | ".join(row_cells))

        raw_text = "\n\n".join(extracted_parts)
        cleaned = clean_extracted_text(raw_text)
        # DOCX files do not have a fixed visual page count without rendering, default to 1
        return cleaned, 1
    except Exception as err:
        raise CorruptedDocumentError("DOCX", str(err))


def parse_resume_bytes(
    file_bytes: bytes,
    file_name: str,
    file_type: Optional[str] = None,
) -> Dict[str, object]:
    """Master parser: validates, parses, normalizes, and returns structured resume data.

    Returns:
    {
        "filename": str,
        "file_type": "pdf" | "docx",
        "text": str,
        "character_count": int,
        "page_count": int,
    }
    """
    if not file_bytes or len(file_bytes) == 0:
        raise EmptyDocumentError("The uploaded file is empty. Please upload a valid document.")

    if len(file_bytes) > MAX_RESUME_SIZE_BYTES:
        raise FileSizeLimitError()

    # Determine extension
    parts = file_name.rsplit(".", 1)
    extension = parts[1].lower() if len(parts) > 1 else ""

    if extension == "doc":
        raise LegacyDocError()
    elif extension == "pdf":
        # Magic bytes check for PDF (%PDF-)
        if not file_bytes.startswith(b"%PDF-"):
            # Check if anywhere in first 1024 bytes (some PDFs have leading whitespace/BOM)
            if b"%PDF-" not in file_bytes[:1024]:
                raise CorruptedDocumentError("PDF", "Invalid or corrupted PDF header signature.")

        cleaned_text, page_count = parse_pdf_bytes(file_bytes)
        resolved_type = "pdf"
    elif extension == "docx":
        # Magic bytes check for ZIP (DOCX files are PK zip archives)
        if not file_bytes.startswith(b"PK\x03\x04"):
            raise CorruptedDocumentError("DOCX", "Invalid or corrupted DOCX archive signature.")

        cleaned_text, page_count = parse_docx_bytes(file_bytes)
        resolved_type = "docx"
    else:
        raise UnsupportedFileTypeError(extension)

    if not cleaned_text or len(cleaned_text.strip()) == 0:
        raise EmptyDocumentError(EMPTY_DOCUMENT_ERROR_MESSAGE)

    return {
        "filename": file_name,
        "file_type": resolved_type,
        "text": cleaned_text,
        "character_count": len(cleaned_text),
        "page_count": page_count,
    }
