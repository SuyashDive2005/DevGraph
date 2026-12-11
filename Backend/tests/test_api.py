from __future__ import annotations

import asyncio

import pytest
from fastapi import BackgroundTasks, HTTPException

import devgraph.api as api
from devgraph.api import serialize_graph


def test_add_repository_queues_and_tracks_indexing_job(monkeypatch: pytest.MonkeyPatch) -> None:
    def finish_job(job_id: str, url: str) -> None:
        with api._index_jobs_lock:
            api._index_jobs[job_id].update({"status": "completed", "repositoryId": "sample"})

    monkeypatch.setattr(api, "_index_repository", finish_job)
    tasks = BackgroundTasks()

    result = api.add_repository(api.RepositoryRequest(url="github.com/example/sample"), tasks)
    asyncio.run(tasks())

    job = api.get_repository_job(result["id"])
    assert result["status"] == "queued"
    assert api._index_jobs[result["id"]]["url"] == "https://github.com/example/sample.git"
    assert job["status"] == "completed"
    assert job["repositoryId"] == "sample"


def test_add_repository_rejects_non_github_host() -> None:
    with pytest.raises(HTTPException) as error:
        api.add_repository(api.RepositoryRequest(url="https://example.com/owner/repository"), BackgroundTasks())

    assert error.value.status_code == 422


def test_serialize_graph_maps_artifacts_and_deduplicates_dependency_edges() -> None:
    repo = {
        "id": "sample",
        "name": "sample",
        "url": "https://github.com/example/sample.git",
        "snapshot_sha": "abc123",
        "analyzed_at": 1_700_000_000,
    }
    graph = {
        "nodes": [
            {"id": "sample:File:src/a.py", "type": "File", "name": "a.py", "path": "src/a.py", "loc": 20},
            {"id": "sample:Class:src/a.py::A", "type": "Class", "name": "A", "path": "src/a.py", "start_line": 2, "end_line": 10},
            {"id": "sample:Function:src/a.py::A.run", "type": "Function", "name": "A.run", "path": "src/a.py", "start_line": 4, "end_line": 8},
            {"id": "sample:File:src/b.py", "type": "File", "name": "b.py", "path": "src/b.py", "loc": 12},
        ],
        "edges": [
            {"source": "sample:File:src/a.py", "target": "sample:Class:src/a.py::A", "type": "CONTAINS"},
            {"source": "sample:File:src/a.py", "target": "sample:Class:src/a.py::A", "type": "DEFINES"},
            {"source": "sample:Class:src/a.py::A", "target": "sample:Function:src/a.py::A.run", "type": "CONTAINS"},
            {"source": "sample:File:src/b.py", "target": "sample:File:src/a.py", "type": "IMPORTS"},
            {"source": "sample:File:src/b.py", "target": "sample:File:src/a.py", "type": "DEPENDS_ON"},
            {"source": "sample:Function:src/a.py::A.run", "target": "sample:Function:src/a.py::A.run", "type": "CALLS"},
        ],
    }

    result = serialize_graph(repo, graph)

    assert result["source"] == "neo4j"
    assert result["repo"]["snapshotSha"] == "abc123"
    assert result["defaultFocus"] == "sample:File:src/b.py"
    nodes = {node["id"]: node for node in result["nodes"]}
    assert nodes["sample:Class:src/a.py::A"]["parent"] == "sample:File:src/a.py"
    assert nodes["sample:Function:src/a.py::A.run"]["lines"] == 5
    assert nodes["sample:Function:src/a.py::A.run"]["parent"] == "sample:Class:src/a.py::A"
    assert len([edge for edge in result["edges"] if edge["type"] == "imports"]) == 1
    assert result["edges"][-1]["type"] == "calls"


def test_serialize_graph_rejects_repositories_without_files() -> None:
    with pytest.raises(HTTPException) as error:
        serialize_graph({"id": "empty"}, {"nodes": [], "edges": []})

    assert error.value.status_code == 404