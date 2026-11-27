"""
Test suite for Step 7: Camera & MediaPipe Face Monitoring.
Validates zero server-side exfiltration of video/landmarks, exact numerical
constants, and execution of client-side Vanilla JS unit tests.
"""

from pathlib import Path
import re
import subprocess
import pytest
from app.main import app


def test_no_camera_or_video_endpoints_in_fastapi():
    """
    Critical Privacy Invariant:
    Verify that FastAPI exposes ZERO endpoints for video streams, frames,
    crops, coordinates, or facial landmarks. 100% of MediaPipe CV runs
    exclusively on the client in WebAssembly / GPU context.
    """
    for route in app.routes:
        path = getattr(route, "path", "").lower()
        assert "video" not in path, f"Found forbidden video route: {path}"
        assert "camera" not in path, f"Found forbidden camera route: {path}"
        assert "frame" not in path, f"Found forbidden frame route: {path}"
        assert "landmark" not in path, f"Found forbidden landmark route: {path}"


def test_vanilla_js_files_exist_and_non_empty():
    """Verify all required Vanilla JS client modules and test fixture exist."""
    project_root = Path(__file__).parent.parent.parent
    camera_js = project_root / "public" / "js" / "interview" / "camera.js"
    gaze_js = project_root / "public" / "js" / "interview" / "gaze.js"
    monitor_js = project_root / "public" / "js" / "interview" / "face-monitor.js"
    test_html = project_root / "public" / "test-camera.html"

    assert camera_js.exists() and camera_js.stat().st_size > 500
    assert gaze_js.exists() and gaze_js.stat().st_size > 1000
    assert monitor_js.exists() and monitor_js.stat().st_size > 2000
    assert test_html.exists() and test_html.stat().st_size > 1000


def test_constants_and_thresholds_exact_match():
    """
    Verify that the mathematical constants and thresholds in gaze.js and
    face-monitor.js precisely match the audited values.
    """
    project_root = Path(__file__).parent.parent.parent
    gaze_content = (project_root / "public" / "js" / "interview" / "gaze.js").read_text(encoding="utf-8")
    monitor_content = (project_root / "public" / "js" / "interview" / "face-monitor.js").read_text(encoding="utf-8")

    expected_constants = [
        ("H_SCALE", "7.5", gaze_content),
        ("V_SCALE", "8.0", gaze_content),
        ("BLINK_EAR_THRESHOLD", "0.15", gaze_content),
        ("EYE_DISAGREEMENT_LIMIT", "0.9", gaze_content),
        ("GAZE_STRONG_X", "0.6", gaze_content),
        ("GAZE_STRONG_Y", "0.6", gaze_content),
        ("MIN_FACE_WIDTH", "0.055", gaze_content),
        ("NO_FACE_GRACE_MS", "3000", monitor_content),
        ("LOOK_AWAY_GRACE_MS", "3000", monitor_content),
        ("AWAY_GRACE_MS", "3000", monitor_content),
        ("WARNING_COOLDOWN_MS", "8000", monitor_content),
        ("MONITOR_INTERVAL_MS", "100", monitor_content),
        ("CALIBRATION_DURATION_MS", "4000", monitor_content),
        ("CALIBRATION_MIN_SAMPLES", "12", monitor_content),
        ("RECOVERY_MS", "1200", monitor_content),
        ("GAZE_TOLERANCE_X", "0.34", monitor_content),
        ("GAZE_TOLERANCE_Y", "0.36", monitor_content),
        ("HEAD_YAW_TOLERANCE", "0.42", monitor_content),
        ("HEAD_PITCH_TOLERANCE", "0.40", monitor_content),
        ("SMOOTHING_ALPHA", "0.35", monitor_content),
        ("RELIABILITY_THRESHOLD", "0.45", monitor_content),
        ("WARNING_DECAY_MS", "6000", monitor_content),
    ]

    for name, val, text in expected_constants:
        pattern = rf"{name}\s*=\s*{re.escape(val)}"
        assert re.search(pattern, text), f"Expected constant {name} = {val} not found"


def test_zero_network_exfiltration_in_client_modules():
    """Verify that Vanilla JS camera/monitor code contains zero network egress."""
    project_root = Path(__file__).parent.parent.parent
    files = [
        project_root / "public" / "js" / "interview" / "camera.js",
        project_root / "public" / "js" / "interview" / "gaze.js",
        project_root / "public" / "js" / "interview" / "face-monitor.js",
    ]

    forbidden_patterns = [
        r"/api/interview/video",
        r"/api/interview/camera",
        r"fetch\(",
        r"XMLHttpRequest",
        r"WebSocket",
        r"navigator\.sendBeacon",
    ]

    for f in files:
        content = f.read_text(encoding="utf-8")
        for pattern in forbidden_patterns:
            assert not re.search(pattern, content), f"Forbidden pattern '{pattern}' found in {f.name}"


def test_node_js_unit_test_suite_passes():
    """Run the Node.js unit test suite to verify math, state machine, and cooldowns."""
    project_root = Path(__file__).parent.parent.parent
    test_script = project_root / "tests_js" / "test_camera_monitoring.mjs"

    result = subprocess.run(
        ["node", str(test_script)],
        capture_output=True,
        text=True,
        cwd=str(project_root),
    )
    assert result.returncode == 0, f"Node unit tests failed:\n{result.stdout}\n{result.stderr}"
    assert "ALL VANILLA JS UNIT TESTS PASSED" in result.stdout
