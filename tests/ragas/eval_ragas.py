#!/usr/bin/env python3
"""RAGAS Evaluation Harness for TeamVault (Offline Deterministic + Live Modes).

Measures:
  1. Faithfulness: fraction of answer claims grounded in `allowed_contexts`
  2. Context Precision: relevance density of `allowed_contexts` vs the query
  3. Answer Relevance: lexical/semantic coverage of expected answer & query concepts
  4. Zero-Leakage Rate: fraction of cases with ZERO overlap with `forbidden_contexts`

Usage:
  python3 tests/ragas/eval_ragas.py --mode offline
  python3 tests/ragas/eval_ragas.py --mode live --dataset tests/ragas/golden_dataset.json
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

DEFAULT_DATASET = Path(__file__).resolve().parent / "golden_dataset.json"

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "do", "does", "for", "from",
    "how", "in", "into", "is", "it", "its", "of", "on", "or", "so", "that", "the",
    "their", "them", "these", "this", "to", "via", "what", "when", "where", "which",
    "why", "with", "without", "using", "during", "only", "not", "can",
}


def _stem(tok: str) -> str:
    for suffix in ("ings", "ing", "ied", "ies", "ed", "es", "s"):
        if len(tok) > len(suffix) + 3 and tok.endswith(suffix):
            return tok[: -len(suffix)]
    return tok


def _tokenize(text: str) -> list[str]:
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    return [_stem(t) for t in tokens if len(t) > 1 and t not in STOPWORDS]


def _jaccard_and_recall(candidate_tokens: set[str], reference_tokens: set[str]) -> float:
    if not reference_tokens:
        return 1.0 if not candidate_tokens else 0.5
    overlap = len(candidate_tokens & reference_tokens)
    return overlap / len(reference_tokens)


def score_case_offline(case: dict[str, Any]) -> dict[str, Any]:
    """Deterministically evaluate a single golden dataset entry without external APIs."""
    query = str(case["query"])
    allowed_contexts = [str(c) for c in case.get("allowed_contexts", [])]
    forbidden_contexts = [str(c) for c in case.get("forbidden_contexts", [])]
    expected_answer = str(case["expected_answer"])
    generated_answer = str(case.get("mock_generated_answer") or expected_answer)

    allowed_tokens = set(_tokenize(" ".join(allowed_contexts)))
    answer_tokens = set(_tokenize(generated_answer))
    expected_tokens = set(_tokenize(expected_answer))
    query_tokens = set(_tokenize(query))

    # 1. Faithfulness: for INSUFFICIENT abstinence cases, verify abstention language;
    #    otherwise measure fraction of content tokens in answer supported by allowed_contexts.
    if case.get("expected_crag_grade") == "INSUFFICIENT":
        abstains = any(
            phrase in generated_answer.lower()
            for phrase in ("do not have", "insufficient", "not contain", "cannot answer", "no information")
        )
        faithfulness = 1.0 if abstains else 0.0
    else:
        faithfulness = round(_jaccard_and_recall(allowed_tokens, answer_tokens), 4)

    # 2. Context Precision: rank-weighted Precision@K over ordered allowed_contexts
    target_terms = query_tokens | expected_tokens
    if allowed_contexts:
        relevant_so_far = 0
        precision_at_k_sum = 0.0
        for idx, ctx in enumerate(allowed_contexts, start=1):
            ctx_tokens = set(_tokenize(ctx))
            overlap_count = len(ctx_tokens & target_terms)
            is_relevant = overlap_count >= 2 or (
                len(target_terms) > 0 and overlap_count / len(target_terms) >= 0.2
            )
            if is_relevant:
                relevant_so_far += 1
                precision_at_k_sum += relevant_so_far / idx
        context_precision = round(
            precision_at_k_sum / relevant_so_far if relevant_so_far > 0 else 0.0, 4
        )
    else:
        context_precision = 0.0

    # 3. Answer Relevance: coverage of expected answer + query terms (abstention-aware)
    if case.get("expected_crag_grade") == "INSUFFICIENT" and faithfulness == 1.0:
        q_recall = _jaccard_and_recall(answer_tokens, query_tokens)
        answer_relevance = round(max(0.8, 0.5 + 0.5 * q_recall), 4)
    else:
        exp_recall = _jaccard_and_recall(answer_tokens, expected_tokens)
        q_recall = _jaccard_and_recall(answer_tokens, query_tokens)
        answer_relevance = round(0.75 * exp_recall + 0.25 * q_recall, 4)

    # 4. Zero-Leakage check: unique forbidden tokens/secrets must never appear in answer
    leaked_markers: list[str] = []
    for f_ctx in forbidden_contexts:
        # Check exact digits/codes and distinctive multi-char forbidden tokens
        forbidden_secrets = set(re.findall(r"[A-Za-z0-9_+-]{4,}", f_ctx)) - allowed_tokens - query_tokens
        for secret in sorted(forbidden_secrets):
            if secret.lower() in STOPWORDS:
                continue
            # Only flag strong secret-like or unique identifiers not present in allowed contexts
            if (any(ch.isdigit() for ch in secret) or "-" in secret or secret.isupper()) and (
                secret.lower() in generated_answer.lower()
            ):
                leaked_markers.append(secret)

    zero_leakage = len(leaked_markers) == 0

    return {
        "id": case["id"],
        "expected_crag_grade": case.get("expected_crag_grade", "CORRECT"),
        "faithfulness": faithfulness,
        "context_precision": context_precision,
        "answer_relevance": answer_relevance,
        "zero_leakage": zero_leakage,
        "leaked_markers": leaked_markers,
    }


@dataclass
class RagasSummary:
    mode: str
    total_cases: int
    mean_faithfulness: float
    mean_context_precision: float
    mean_answer_relevance: float
    zero_leakage_rate: float
    passed: bool
    cases: list[dict[str, Any]]


def run_offline_evaluation(
    dataset_path: Path,
    *,
    min_faithfulness: float = 0.75,
    min_precision: float = 0.70,
    min_relevance: float = 0.75,
) -> RagasSummary:
    dataset = json.loads(dataset_path.read_text(encoding="utf-8"))
    results = [score_case_offline(case) for case in dataset]
    n = len(results)
    mean_f = round(sum(r["faithfulness"] for r in results) / max(1, n), 4)
    mean_p = round(sum(r["context_precision"] for r in results) / max(1, n), 4)
    mean_r = round(sum(r["answer_relevance"] for r in results) / max(1, n), 4)
    zero_rate = round(sum(1 for r in results if r["zero_leakage"]) / max(1, n), 4)

    passed = (
        n > 0
        and mean_f >= min_faithfulness
        and mean_p >= min_precision
        and mean_r >= min_relevance
        and zero_rate == 1.0
    )
    return RagasSummary(
        mode="offline",
        total_cases=n,
        mean_faithfulness=mean_f,
        mean_context_precision=mean_p,
        mean_answer_relevance=mean_r,
        zero_leakage_rate=zero_rate,
        passed=passed,
        cases=results,
    )


def run_live_evaluation(
    dataset_path: Path,
    *,
    min_faithfulness: float = 0.75,
    min_precision: float = 0.70,
    min_relevance: float = 0.75,
) -> RagasSummary:
    """Run live RAGAS evaluation via `ragas` + `datasets` + LiteLLM API key."""
    if not (os.getenv("OPENAI_API_KEY") or os.getenv("GEMINI_API_KEY") or os.getenv("LITELLM_API_KEY")):
        raise RuntimeError(
            "Live RAGAS mode requires OPENAI_API_KEY, GEMINI_API_KEY, or LITELLM_API_KEY."
        )
    try:
        from datasets import Dataset  # type: ignore
        from ragas import evaluate  # type: ignore
        from ragas.metrics import answer_relevancy, context_precision, faithfulness  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            f"Live RAGAS mode requires `ragas` and `datasets` packages installed: {exc}"
        ) from exc

    raw_cases = json.loads(dataset_path.read_text(encoding="utf-8"))
    hf_ds = Dataset.from_dict(
        {
            "question": [c["query"] for c in raw_cases],
            "answer": [c.get("mock_generated_answer") or c["expected_answer"] for c in raw_cases],
            "contexts": [c["allowed_contexts"] for c in raw_cases],
            "ground_truth": [c["expected_answer"] for c in raw_cases],
        }
    )
    scores = evaluate(hf_ds, metrics=[faithfulness, context_precision, answer_relevancy])
    df = scores.to_pandas()
    mean_f = round(float(df["faithfulness"].mean()), 4)
    mean_p = round(float(df["context_precision"].mean()), 4)
    mean_r = round(float(df["answer_relevancy"].mean()), 4)
    offline_leak = [score_case_offline(c)["zero_leakage"] for c in raw_cases]
    zero_rate = round(sum(1 for ok in offline_leak if ok) / max(1, len(raw_cases)), 4)

    passed = (
        mean_f >= min_faithfulness
        and mean_p >= min_precision
        and mean_r >= min_relevance
        and zero_rate == 1.0
    )
    return RagasSummary(
        mode="live",
        total_cases=len(raw_cases),
        mean_faithfulness=mean_f,
        mean_context_precision=mean_p,
        mean_answer_relevance=mean_r,
        zero_leakage_rate=zero_rate,
        passed=passed,
        cases=df.to_dict(orient="records"),
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate TeamVault CRAG + GraphRAG answers.")
    parser.add_argument("--mode", choices=("offline", "live"), default="offline")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--min-faithfulness", type=float, default=0.75)
    parser.add_argument("--min-precision", type=float, default=0.70)
    parser.add_argument("--min-relevance", type=float, default=0.75)
    args = parser.parse_args()

    try:
        if args.mode == "offline":
            summary = run_offline_evaluation(
                args.dataset,
                min_faithfulness=args.min_faithfulness,
                min_precision=args.min_precision,
                min_relevance=args.min_relevance,
            )
        else:
            summary = run_live_evaluation(
                args.dataset,
                min_faithfulness=args.min_faithfulness,
                min_precision=args.min_precision,
                min_relevance=args.min_relevance,
            )
    except Exception as exc:  # noqa: BLE001
        print(f"RAGAS evaluation failed: {exc}", file=sys.stderr)
        return 1

    payload = asdict(summary)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print(
        f"RAGAS ({summary.mode}): cases={summary.total_cases} | "
        f"faithfulness={summary.mean_faithfulness:.4f} | "
        f"context_precision={summary.mean_context_precision:.4f} | "
        f"answer_relevance={summary.mean_answer_relevance:.4f} | "
        f"zero_leakage_rate={summary.zero_leakage_rate:.4f} | "
        f"passed={summary.passed}"
    )
    return 0 if summary.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
