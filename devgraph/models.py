"""
Pydantic models used across the pipeline.

These are the shapes we pass around: a cloned repo handle, graph nodes,
edges with provenance, and the co-change / scoring results.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class RepoHandle(BaseModel):
    """Local checkout pinned to one commit SHA (needed for reproducible eval)."""

    path: Path
    head_sha: str
    name: str
    url: str


class Artifact(BaseModel):
    """One node in the knowledge graph (File, Function, Commit, ...)."""

    id: str  # format: {repo}:{Type}:{path}
    repo: str
    type: str
    name: str
    path: str
    created_at: Optional[int | str] = None
    properties: Dict[str, Any] = Field(default_factory=dict)


class Edge(BaseModel):
    """Typed link between two artifacts, with how/when we found it."""

    src: str
    dst: str
    type: str
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    method: str = "ast"  # ast, git, naming_heuristic, llm:...
    source_commit: Optional[str] = None
    timestamp: Optional[int] = None
    # True = we got it from parsing/git; False = model guessed
    is_deterministic: bool = True
    properties: Dict[str, Any] = Field(default_factory=dict)


class ScoredCandidate(BaseModel):
    """A file that might be impacted, with its score breakdown."""

    path: str
    score: float
    confidence: Optional[float] = None
    contributions: Dict[str, float] = Field(default_factory=dict)


class EvidenceBundle(BaseModel):
    """Stuff we show in the evidence panel for one seed→candidate pair."""

    seed: str
    candidate: str
    score: float
    confidence_calibrated: Optional[float] = None
    contributions: Dict[str, float] = Field(default_factory=dict)
    graph_path: List[str] = Field(default_factory=list)
    history: Dict[str, Any] = Field(default_factory=dict)
    linked_edges: List[Dict[str, Any]] = Field(default_factory=list)


class EvidenceCommit(BaseModel):
    """One past commit that touched both files (shown as evidence)."""

    sha: str
    date: str
    msg: str


class CoChange(BaseModel):
    """
    Result of an as-of co-change query.

    confidence = time-decayed P(candidate changed | seed changed)
    """

    candidate: str
    confidence: float = Field(ge=0.0, le=1.0)
    raw_count: int  # how many shared commits
    support: int  # how many valid commits touched the seed
    last_cochange_ts: Optional[int] = None
    evidence_commits: List[EvidenceCommit] = Field(default_factory=list)


class EvolutionStats(BaseModel):
    """Quick summary after mining git history."""

    num_commits: int = 0
    num_commit_files: int = 0
    num_merges_skipped: int = 0
    num_issue_links: int = 0
    num_cochange_pairs: int = 0
    elapsed_seconds: float = 0.0
