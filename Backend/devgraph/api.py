"""HTTP API for repository and dependency-graph reads."""

from __future__ import annotations

import os
import logging
import re
from threading import Lock
from datetime import datetime, timezone
from typing import Any, Dict, List
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from devgraph.config import NEO4J_PASSWORD, NEO4J_URI, NEO4J_USER
from devgraph.extraction.structural import StructuralExtractor
from devgraph.graph.neo4j_store import Neo4jStore
from devgraph.ingestion.clone import clone

logger = logging.getLogger(__name__)

app = FastAPI(title="DevGraph API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "FRONTEND_ORIGINS", "http://localhost:5173,http://localhost:5174"
        ).split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


def _iso_timestamp(value: Any) -> str | None:
    if not isinstance(value, (int, float)) or value <= 0:
        return None
    return datetime.fromtimestamp(value, tz=timezone.utc).isoformat()


def serialize_graph(repo: Dict[str, Any], graph: Dict[str, List[Dict[str, Any]]]) -> Dict[str, Any]:
    """Translate stored graph records into the dependency view's API shape."""
    parents = {
        edge["target"]: edge["source"]
        for edge in graph["edges"]
        if edge["type"] == "CONTAINS"
    }
    nodes = []
    for artifact in graph["nodes"]:
        start = artifact.get("start_line")
        end = artifact.get("end_line")
        lines = artifact.get("loc")
        if lines is None and isinstance(start, int) and isinstance(end, int):
            lines = max(0, end - start + 1)
        nodes.append({
            "id": artifact["id"],
            "type": artifact["type"].lower(),
            "name": artifact["name"],
            "path": artifact["path"],
            "lines": lines,
            "parent": parents.get(artifact["id"]),
        })

    edge_types = {
        "IMPORTS": "imports",
        "DEPENDS_ON": "imports",
        "CALLS": "calls",
        "CONTAINS": "contains",
    }
    edges = []
    seen = set()
    for edge in graph["edges"]:
        edge_type = edge_types.get(edge["type"])
        if not edge_type:
            continue
        key = (edge["source"], edge_type, edge["target"])
        if key in seen:
            continue
        seen.add(key)
        edges.append({
            "id": f"{key[0]}:{key[1]}:{key[2]}",
            "source": key[0],
            "target": key[2],
            "type": edge_type,
        })

    files = [node for node in nodes if node["type"] == "file"]
    if not files:
        raise HTTPException(status_code=404, detail="No structural graph is indexed for this repository")
    connected_files = {edge["source"] for edge in edges if edge["type"] == "imports"}
    default_focus = next(
        (node["id"] for node in files if node["id"] in connected_files),
        files[0]["id"],
    )
    return {
        "source": "neo4j",
        "defaultFocus": default_focus,
        "repo": {
            "id": repo["id"],
            "name": repo.get("name") or repo["id"],
            "url": repo.get("url") or repo.get("name") or repo["id"],
            "branch": "HEAD",
            "language": "Python",
            "analyzedAt": _iso_timestamp(repo.get("analyzed_at")),
            "snapshotSha": repo.get("snapshot_sha"),
        },
        "nodes": nodes,
        "edges": edges,
        "commits": [],
        "impact": {},
    }


def _store() -> Neo4jStore:
    return Neo4jStore(uri=NEO4J_URI, user=NEO4J_USER, password=NEO4J_PASSWORD)


class RepositoryRequest(BaseModel):
    url: str


_index_jobs: Dict[str, Dict[str, Any]] = {}
_index_jobs_lock = Lock()


def _normalize_github_url(value: str) -> str:
    candidate = value.strip()
    if not candidate:
        raise ValueError("Enter a GitHub repository URL")
    if "://" not in candidate:
        candidate = f"https://{candidate}"

    parsed = urlsplit(candidate)
    if (
        parsed.scheme != "https"
        or parsed.netloc.lower() != "github.com"
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("Use a public GitHub URL such as https://github.com/owner/repository")

    parts = [part for part in parsed.path.strip("/").split("/") if part]
    if len(parts) != 2 or not all(re.fullmatch(r"[A-Za-z0-9_.-]+", part) for part in parts):
        raise ValueError("Use a GitHub repository URL with an owner and repository name")

    owner, repository = parts
    repository = repository.removesuffix(".git")
    if repository in {"", ".", ".."}:
        raise ValueError("Use a valid GitHub repository URL")
    return f"https://github.com/{owner}/{repository}.git"


def _index_repository(job_id: str, url: str) -> None:
    with _index_jobs_lock:
        _index_jobs[job_id]["status"] = "running"

    try:
        handle = clone(url)
        artifacts, edges, stats = StructuralExtractor(handle).extract()
        if stats.num_files == 0:
            raise ValueError("No Python source files were found in this repository")

        with _store() as store:
            store.ensure_schema()
            store.clear_repo(handle.name)
            store.save_artifacts(artifacts)
            store.save_edges(edges)

        with _index_jobs_lock:
            _index_jobs[job_id].update({
                "status": "completed",
                "repositoryId": handle.name,
                "counts": {
                    "files": stats.num_files,
                    "classes": stats.num_classes,
                    "functions": stats.num_functions,
                },
            })
    except Exception:
        logger.exception("Repository indexing failed for job %s", job_id)
        with _index_jobs_lock:
            _index_jobs[job_id].update({
                "status": "failed",
                "error": "Indexing failed. Check that the GitHub repository is accessible and contains Python files.",
            })


@app.get("/api/health")
def health() -> Dict[str, str]:
    with _store() as store:
        store.verify_connectivity()
    return {"status": "ok"}


@app.get("/api/repositories")
def list_repositories() -> List[Dict[str, Any]]:
    with _store() as store:
        repositories = store.list_repositories()
        for repo in repositories:
            repo["branch"] = "HEAD"
            repo["language"] = "Python"
            repo["analyzedAt"] = _iso_timestamp(repo.pop("analyzed_at", None))
            repo["snapshotSha"] = repo.pop("snapshot_sha", None)
    return repositories


@app.post("/api/repositories", status_code=202)
def add_repository(
    request: RepositoryRequest,
    background_tasks: BackgroundTasks,
) -> Dict[str, str]:
    try:
        url = _normalize_github_url(request.url)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    job_id = uuid4().hex
    with _index_jobs_lock:
        _index_jobs[job_id] = {"id": job_id, "url": url, "status": "queued"}
    background_tasks.add_task(_index_repository, job_id, url)
    return {"id": job_id, "status": "queued"}


@app.get("/api/repository-jobs/{job_id}")
def get_repository_job(job_id: str) -> Dict[str, Any]:
    with _index_jobs_lock:
        job = _index_jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Indexing job was not found")
        return dict(job)


@app.get("/api/repositories/{repo_id}/graph")
def get_repository_graph(repo_id: str) -> Dict[str, Any]:
    with _store() as store:
        repositories = {repo["id"]: repo for repo in store.list_repositories()}
        repo = repositories.get(repo_id)
        if repo is None:
            raise HTTPException(status_code=404, detail="Repository is not indexed")
        graph = store.get_repo_graph(repo_id)
    return serialize_graph(repo, graph)