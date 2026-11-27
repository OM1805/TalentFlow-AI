"""Live HTTP endpoint verification for FastAPI."""

import io
import json
import threading
import time
import urllib.error
import urllib.request
import uvicorn

from app.main import app
from tests.test_resume_parser import create_in_memory_docx, create_in_memory_pdf


def run_srv():
    uvicorn.run(app, host="127.0.0.1", port=8769, log_level="error")


def post_multipart(url, filename, file_bytes, content_type):
    boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW"
    body = bytearray()
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'.encode(
            "utf-8"
        )
    )
    body.extend(f"Content-Type: {content_type}\r\n\r\n".encode("utf-8"))
    body.extend(file_bytes)
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    req = urllib.request.Request(
        url,
        data=bytes(body),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    try:
        with urllib.request.urlopen(req) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


if __name__ == "__main__":
    t = threading.Thread(target=run_srv, daemon=True)
    t.start()
    time.sleep(1.5)

    # 1. Health checks
    h1 = json.loads(urllib.request.urlopen("http://127.0.0.1:8769/health").read())
    assert h1 == {"status": "ok"}
    h2 = json.loads(urllib.request.urlopen("http://127.0.0.1:8769/api/health").read())
    assert h2 == {"status": "ok"}
    print("Health checks verified: PASSED")

    # 2. Test valid PDF
    pdf_bytes = create_in_memory_pdf(
        ["Jane Doe\nStaff Software Engineer\nPython, Distributed Systems"]
    )
    status, res = post_multipart(
        "http://127.0.0.1:8769/api/resume/parse",
        "jane_doe.pdf",
        pdf_bytes,
        "application/pdf",
    )
    assert status == 200
    assert res["filename"] == "jane_doe.pdf"
    assert res["file_type"] == "pdf"
    assert res["page_count"] == 1
    assert res["character_count"] == len(res["text"])
    assert "Staff Software Engineer" in res["text"]
    print("Valid PDF HTTP parse: PASSED")

    # 3. Test valid DOCX
    docx_bytes = create_in_memory_docx(
        ["Alex Smith - Product Leader", "Led 10 person team"]
    )
    status, res = post_multipart(
        "http://127.0.0.1:8769/api/resume/parse",
        "alex.docx",
        docx_bytes,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert status == 200
    assert res["filename"] == "alex.docx"
    assert res["file_type"] == "docx"
    assert res["page_count"] == 1
    assert res["character_count"] == len(res["text"])
    assert "Product Leader" in res["text"]
    print("Valid DOCX HTTP parse: PASSED")

    # 4. Test legacy .doc rejection
    status, res = post_multipart(
        "http://127.0.0.1:8769/api/resume/parse",
        "old_resume.doc",
        b"fake doc",
        "application/msword",
    )
    assert status == 400
    assert "Word 97-2003 binary format" in res["detail"]
    print("Legacy .doc HTTP rejection: PASSED")

    # 5. Test unsupported extension rejection
    status, res = post_multipart(
        "http://127.0.0.1:8769/api/resume/parse",
        "resume.png",
        b"fake png",
        "image/png",
    )
    assert status == 400
    assert "Unsupported file type: .png" in res["detail"]
    print("Unsupported extension HTTP rejection: PASSED")

    # 6. Test /api/resume/analyze validation
    analyze_req = urllib.request.Request(
        "http://127.0.0.1:8769/api/resume/analyze",
        data=json.dumps({"resume_text": "too short"}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    try:
        urllib.request.urlopen(analyze_req)
        assert False, "Should have returned 400"
    except urllib.error.HTTPError as err:
        assert err.code in (400, 422)
        print("Analyze short text rejection: PASSED")

    # 7. Test /api/interview/questions/role
    q_req = urllib.request.Request(
        "http://127.0.0.1:8769/api/interview/questions/role",
        data=json.dumps({"role": "Software Engineer", "difficulty": "Intermediate"}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(q_req) as resp:
        assert resp.status == 200
        q_data = json.loads(resp.read().decode("utf-8"))
        assert len(q_data["questions"]) == 5
        print("Live role question generation: PASSED (5 questions)")

    # 8. Test /api/interview/report with all-skipped answers
    report_req = urllib.request.Request(
        "http://127.0.0.1:8769/api/interview/report",
        data=json.dumps({
            "role": "Software Engineer",
            "difficulty": "Intermediate",
            "answers": [
                {"question": "Q1", "transcript": "", "status": "skipped"},
                {"question": "Q2", "transcript": "", "status": "skipped"}
            ]
        }).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(report_req) as resp:
        assert resp.status == 200
        r_data = json.loads(resp.read().decode("utf-8"))
        assert r_data["overallScore"] is None
        assert r_data["allSkipped"] is True
        print("Live all-skipped final report: PASSED")

    # 9. Test /api/interview/transcribe empty audio rejection
    status, t_res = post_multipart(
        "http://127.0.0.1:8769/api/interview/transcribe",
        "empty.webm",
        b"",
        "audio/webm",
    )
    assert status == 400
    assert "empty" in t_res["detail"].lower()
    print("Live transcription empty rejection: PASSED")

    print("ALL LIVE HTTP ENDPOINT CHECKS PASSED!")


