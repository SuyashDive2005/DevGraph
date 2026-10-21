"""
Co-change (change coupling) with time decay and a hard as-of cutoff.

Only commits with ts < cutoff_ts are used — that is the temporal isolation
rule for evaluation. Confidence is:

    P(candidate | seed) ≈ co_w / seed_w

where each commit is weighted by 2^(-(Δt) / half_life).
"""

from __future__ import annotations

import logging
import os
import re
import sqlite3
import time
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

from devgraph.config import (
    COCHANGE_HALF_LIFE_DAYS,
    EVOLUTION_DB_PATH,
    MAX_COMMIT_FILES,
    NOISE_FILE_PATTERNS,
)
from devgraph.models import CoChange, Edge, EvidenceCommit

logger = logging.getLogger(__name__)

COMPILED_NOISE_PATTERNS = [re.compile(p, re.IGNORECASE) for p in NOISE_FILE_PATTERNS]


def is_noise_file(file_path: str) -> bool:
    """True for changelogs, lockfiles, binaries, etc. — not real coupling."""
    clean = file_path.replace("\\", "/").lstrip("/")
    basename = os.path.basename(clean)
    for pat in COMPILED_NOISE_PATTERNS:
        if pat.match(clean) or pat.match(basename):
            return True
    return False


def cochange(
    seed_path: str,
    cutoff_ts: int,
    half_life_days: int = COCHANGE_HALF_LIFE_DAYS,
    repo: Optional[str] = None,
    db_path: Optional[Path] = None,
    max_commit_files: int = MAX_COMMIT_FILES,
) -> Dict[str, CoChange]:
    """
    Rank files that co-changed with seed_path before cutoff_ts.

    Bulk commits (> max_commit_files) and merge commits are ignored.
    """
    clean_seed = seed_path.replace("\\", "/").lstrip("/")
    path_to_db = Path(db_path or EVOLUTION_DB_PATH)

    if not path_to_db.exists():
        logger.warning("Evolution database not found at %s", path_to_db)
        return {}

    half_life_seconds = float(half_life_days * 86400.0)

    with sqlite3.connect(path_to_db) as conn:
        cursor = conn.cursor()

        # commits that touched the seed, strictly before the cutoff
        seed_query = """
            SELECT c.sha, c.ts, c.message, c.author
            FROM commits c
            JOIN commit_files cf ON c.sha = cf.sha AND c.repo = cf.repo
            WHERE (:repo IS NULL OR c.repo = :repo)
              AND cf.path = :seed_path
              AND c.ts < :cutoff_ts
              AND c.n_files <= :max_commit_files
              AND c.is_merge = 0
            ORDER BY c.ts DESC;
        """
        seed_params = {
            "repo": repo,
            "seed_path": clean_seed,
            "cutoff_ts": cutoff_ts,
            "max_commit_files": max_commit_files,
        }
        seed_rows = cursor.execute(seed_query, seed_params).fetchall()

        if not seed_rows:
            return {}

        seed_commit_weights: Dict[str, float] = {}
        seed_commit_metadata: Dict[str, Tuple[int, str]] = {}
        seed_w = 0.0

        for sha, ts, msg, _author in seed_rows:
            delta_sec = cutoff_ts - ts
            if delta_sec <= 0:
                # shouldn't happen with ts < cutoff, but keep the guard
                continue
            weight = 2.0 ** (-delta_sec / half_life_seconds)
            seed_commit_weights[sha] = weight
            seed_commit_metadata[sha] = (ts, msg or "")
            seed_w += weight

        if seed_w <= 0.0 or not seed_commit_weights:
            return {}

        support = len(seed_commit_weights)

        # other files changed in those same commits
        pair_query = """
            SELECT cf2.path, c.sha, c.ts, c.message
            FROM commit_files cf1
            JOIN commits c ON cf1.sha = c.sha AND cf1.repo = c.repo
            JOIN commit_files cf2 ON cf1.sha = cf2.sha AND cf1.repo = cf2.repo
            WHERE (:repo IS NULL OR cf1.repo = :repo)
              AND cf1.path = :seed_path
              AND c.ts < :cutoff_ts
              AND c.n_files <= :max_commit_files
              AND c.is_merge = 0
              AND cf2.path != :seed_path
            ORDER BY c.ts DESC;
        """
        pair_rows = cursor.execute(pair_query, seed_params).fetchall()

        candidates: Dict[str, Dict] = {}
        for cand_path, sha, ts, msg in pair_rows:
            clean_cand = cand_path.replace("\\", "/").lstrip("/")
            if clean_cand == clean_seed:
                continue
            if is_noise_file(clean_cand):
                continue
            if sha not in seed_commit_weights:
                continue

            w = seed_commit_weights[sha]

            if clean_cand not in candidates:
                candidates[clean_cand] = {
                    "co_w": 0.0,
                    "raw_count": 0,
                    "last_ts": ts,
                    "evidence": [],
                    "seen_shas": set(),
                }

            entry = candidates[clean_cand]
            if sha not in entry["seen_shas"]:
                entry["seen_shas"].add(sha)
                entry["co_w"] += w
                entry["raw_count"] += 1
                if ts > entry["last_ts"]:
                    entry["last_ts"] = ts

                # keep up to 5 evidence commits for the UI later
                if len(entry["evidence"]) < 5:
                    date_str = time.strftime("%Y-%m-%d", time.gmtime(ts))
                    first_line = (msg or "").strip().splitlines()[0][:100] if msg else ""
                    entry["evidence"].append(
                        EvidenceCommit(sha=sha, date=date_str, msg=first_line)
                    )

        results: Dict[str, CoChange] = {}
        for cand_path, data in candidates.items():
            conf = min(1.0, max(0.0, data["co_w"] / seed_w))
            results[cand_path] = CoChange(
                candidate=cand_path,
                confidence=round(conf, 6),
                raw_count=data["raw_count"],
                support=support,
                last_cochange_ts=data["last_ts"],
                evidence_commits=data["evidence"],
            )

        sorted_pairs = sorted(
            results.items(),
            key=lambda item: (item[1].confidence, item[1].raw_count),
            reverse=True,
        )
        return dict(sorted_pairs)


def build_head_cochange_edges(
    repo_name: str,
    target_files: Set[str],
    head_sha: str,
    head_ts: int,
    half_life_days: int = COCHANGE_HALF_LIFE_DAYS,
    db_path: Optional[Path] = None,
    min_count: int = 1,
    top_k_per_file: int = 10,
) -> List[Edge]:
    """
    Build CO_CHANGED_WITH edges as of HEAD for putting into Neo4j.

    We keep undirected pairs (min,max path) so A↔B isn't stored twice,
    and cap neighbors per file so the graph stays readable.
    """
    edges: List[Edge] = []
    seen_pairs: Set[Tuple[str, str]] = set()

    for file_path in sorted(target_files):
        # +1 so HEAD itself can contribute when mining at the pinned tip
        co_map = cochange(
            seed_path=file_path,
            cutoff_ts=head_ts + 1,
            half_life_days=half_life_days,
            repo=repo_name,
            db_path=db_path,
        )

        candidates_added = 0
        for cand_path, item in co_map.items():
            if cand_path not in target_files:
                continue
            if item.raw_count < min_count:
                continue

            pair = (min(file_path, cand_path), max(file_path, cand_path))
            if pair in seen_pairs:
                continue
            seen_pairs.add(pair)

            src_id = f"{repo_name}:File:{file_path}"
            dst_id = f"{repo_name}:File:{cand_path}"
            edges.append(
                Edge(
                    src=src_id,
                    dst=dst_id,
                    type="CO_CHANGED_WITH",
                    confidence=round(item.confidence, 4),
                    method="git",
                    source_commit=head_sha,
                    timestamp=head_ts,
                    is_deterministic=True,
                    properties={
                        "count": item.raw_count,
                        "support": item.support,
                        "confidence": round(item.confidence, 4),
                    },
                )
            )
            candidates_added += 1
            if candidates_added >= top_k_per_file:
                break

    return edges
