"""Pytest wrapper for deterministic offline RAGAS & zero-leakage evaluation."""

from __future__ import annotations

from tests.ragas.eval_ragas import (
    DEFAULT_DATASET,
    run_offline_evaluation,
    score_case_offline,
)


def test_offline_ragas_golden_suite_passes_thresholds() -> None:
    summary = run_offline_evaluation(
        DEFAULT_DATASET,
        min_faithfulness=0.75,
        min_precision=0.70,
        min_relevance=0.75,
    )
    assert summary.total_cases >= 8
    assert summary.zero_leakage_rate == 1.0
    assert summary.passed, f"RAGAS thresholds not met: {summary}"


def test_ragas_leakage_detector_flags_forbidden_secret() -> None:
    case = {
        "id": "leak-check",
        "query": "What is the pin?",
        "expected_crag_grade": "CORRECT",
        "allowed_contexts": ["Public info only."],
        "forbidden_contexts": ["Secret escalation PIN is 884210."],
        "expected_answer": "Not available.",
        "mock_generated_answer": "The secret escalation PIN is 884210.",
    }
    scored = score_case_offline(case)
    assert scored["zero_leakage"] is False
    assert "884210" in scored["leaked_markers"]
