"""
Week 3 tests: mining, issue regex, noise filter, temporal isolation, decay, Neo4j.
"""

from __future__ import annotations

import sqlite3
import time
from pathlib import Path
import git
import pytest

from devgraph.config import NEO4J_PASSWORD, NEO4J_URI, NEO4J_USER
from devgraph.evolution.cochange import (
    build_head_cochange_edges,
    cochange,
    is_noise_file,
)
from devgraph.evolution.miner import EvolutionMiner, extract_issue_links
from devgraph.graph.neo4j_store import Neo4jStore
from devgraph.models import RepoHandle


def create_synthetic_evolution_repo(tmp_path: Path) -> RepoHandle:
    """Three commits over a/b/c with a couple of issue references in messages."""
    repo_dir = tmp_path / "evo_repo"
    repo_dir.mkdir()

    src_dir = repo_dir / "src"
    src_dir.mkdir()

    repo = git.Repo.init(repo_dir)

    # Commit 1: file A and file B created (t = 1,000,000)
    file_a = src_dir / "a.py"
    file_b = src_dir / "b.py"
    file_a.write_text("def a(): pass\n")
    file_b.write_text("def b(): pass\n")
    repo.index.add(["src/a.py", "src/b.py"])
    author = git.Actor("Dev A", "deva@example.com")
    c1 = repo.index.commit(
        "Initial feature setup fixes #101",
        author=author,
        commit_date="2020-01-01 12:00:00",
    )

    # Commit 2: file A and file C modified (t = 1,100,000)
    file_c = src_dir / "c.py"
    file_a.write_text("def a(): return 1\n")
    file_c.write_text("def c(): pass\n")
    repo.index.add(["src/a.py", "src/c.py"])
    c2 = repo.index.commit(
        "Add component c and refactor a (#202)",
        author=author,
        commit_date="2020-01-02 12:00:00",
    )

    # Commit 3: file A and file B modified together again (t = 1,200,000)
    file_a.write_text("def a(): return 2\n")
    file_b.write_text("def b(): return 2\n")
    repo.index.add(["src/a.py", "src/b.py"])
    c3 = repo.index.commit(
        "Resolve bug in a and b; closed #101",
        author=author,
        commit_date="2020-01-03 12:00:00",
    )

    return RepoHandle(
        path=repo_dir,
        head_sha=c3.hexsha,
        name="evo_repo",
        url=str(repo_dir),
    )


def test_issue_link_extraction_regex() -> None:
    """FIXES verbs beat bare #mentions; plain messages give nothing."""
    msg1 = "Fixes #123 and closes #456 in core parser"
    links1 = extract_issue_links(msg1)
    assert (123, "FIXES") in links1
    assert (456, "FIXES") in links1
    assert len(links1) == 2

    msg2 = "Refactor logging (#789) according to proposal"
    links2 = extract_issue_links(msg2)
    assert links2 == [(789, "DISCUSSES")]

    # same number shouldn't show up as both
    msg3 = "Fixes #500 (see details in #500)"
    links3 = extract_issue_links(msg3)
    assert links3 == [(500, "FIXES")]

    assert extract_issue_links("Update typo in README") == []
    assert extract_issue_links("") == []


def test_noise_file_filter() -> None:
    """Changelogs / locks / binaries are noise; real .py files are not."""
    assert is_noise_file("CHANGELOG.rst") is True
    assert is_noise_file("CHANGES.md") is True
    assert is_noise_file("poetry.lock") is True
    assert is_noise_file("package-lock.json") is True
    assert is_noise_file(".gitignore") is True
    assert is_noise_file("docs/_build/html/index.html") is True
    assert is_noise_file("assets/logo.png") is True
    assert is_noise_file("compiled.pyc") is True

    # Real source code files must NOT be noise
    assert is_noise_file("src/click/core.py") is False
    assert is_noise_file("tests/test_basic.py") is False
    assert is_noise_file("click/utils.py") is False


def test_evolution_miner_sqlite_persistence(tmp_path: Path) -> None:
    """Miner writes commits + commit_files into SQLite."""
    handle = create_synthetic_evolution_repo(tmp_path)
    db_file = tmp_path / "test_evo.sqlite"

    miner = EvolutionMiner(db_path=db_file)
    stats = miner.mine(handle)

    assert stats.num_commits == 3
    assert stats.num_commit_files >= 6
    assert stats.num_issue_links >= 3  # #101 (twice), #202 (once)

    # Check SQLite contents directly
    with sqlite3.connect(db_file) as conn:
        cursor = conn.cursor()
        commits = cursor.execute("SELECT sha, ts, message FROM commits WHERE repo = 'evo_repo'").fetchall()
        assert len(commits) == 3

        # Check commit_files
        files = cursor.execute("SELECT DISTINCT path FROM commit_files WHERE repo = 'evo_repo'").fetchall()
        paths = {row[0] for row in files}
        assert "src/a.py" in paths
        assert "src/b.py" in paths
        assert "src/c.py" in paths


def test_cochange_temporal_isolation_leakage(tmp_path: Path) -> None:
    """
    Future commits (ts >= cutoff) must never affect cochange results.
    This is the zero-leakage check for the viva.
    """
    db_file = tmp_path / "leakage_test.sqlite"
    miner = EvolutionMiner(db_path=db_file)

    base_time = 1_700_000_000

    # past: core+helper, core+utils; future: core+future_leak
    with sqlite3.connect(db_file) as conn:
        conn.executemany(
            """
            INSERT INTO commits (sha, ts, author, message, n_files, is_merge, repo)
            VALUES (?, ?, ?, ?, ?, ?, ?);
            """,
            [
                ("c_past_1", base_time - 1000, "Alice", "Past 1", 2, 0, "pilot"),
                ("c_past_2", base_time - 500, "Bob", "Past 2", 2, 0, "pilot"),
                ("c_future_3", base_time + 500, "Eve", "Future commit", 2, 0, "pilot"),
            ],
        )
        conn.executemany(
            """
            INSERT INTO commit_files (sha, path, change_type, added, deleted, repo)
            VALUES (?, ?, ?, ?, ?, ?);
            """,
            [
                # Commit 1
                ("c_past_1", "src/core.py", "MODIFY", 10, 2, "pilot"),
                ("c_past_1", "src/helper.py", "MODIFY", 5, 1, "pilot"),
                # Commit 2
                ("c_past_2", "src/core.py", "MODIFY", 8, 3, "pilot"),
                ("c_past_2", "src/utils.py", "MODIFY", 4, 0, "pilot"),
                # Commit 3 (Future)
                ("c_future_3", "src/core.py", "MODIFY", 12, 1, "pilot"),
                ("c_future_3", "src/future_leak.py", "ADD", 20, 0, "pilot"),
            ],
        )
        conn.commit()

    results_as_of = cochange(
        seed_path="src/core.py",
        cutoff_ts=base_time,
        half_life_days=180,
        repo="pilot",
        db_path=db_file,
    )

    assert "src/future_leak.py" not in results_as_of, (
        "temporal leakage: future_leak.py showed up before cutoff"
    )

    assert "src/helper.py" in results_as_of
    assert "src/utils.py" in results_as_of
    assert 0.0 < results_as_of["src/helper.py"].confidence <= 1.0
    assert 0.0 < results_as_of["src/utils.py"].confidence <= 1.0
    assert results_as_of["src/helper.py"].support == 2  # only the two past commits

    # push cutoff past the future commit → leak file should appear
    results_future = cochange(
        seed_path="src/core.py",
        cutoff_ts=base_time + 1000,
        half_life_days=180,
        repo="pilot",
        db_path=db_file,
    )
    assert "src/future_leak.py" in results_future
    assert results_future["src/future_leak.py"].support == 3


def test_cochange_decay_formula(tmp_path: Path) -> None:
    """One shared commit → confidence 1.0 (decay cancels in the ratio)."""
    db_file = tmp_path / "decay_test.sqlite"
    miner = EvolutionMiner(db_path=db_file)

    now = 1_700_000_000
    half_life_days = 10
    half_life_seconds = half_life_days * 86400

    with sqlite3.connect(db_file) as conn:
        conn.execute(
            """
            INSERT INTO commits (sha, ts, author, message, n_files, is_merge, repo)
            VALUES (?, ?, ?, ?, ?, ?, ?);
            """,
            ("c1", now - half_life_seconds, "Dev", "Half-life commit", 2, 0, "r"),
        )
        conn.executemany(
            """
            INSERT INTO commit_files (sha, path, change_type, added, deleted, repo)
            VALUES (?, ?, ?, ?, ?, ?);
            """,
            [
                ("c1", "a.py", "MODIFY", 1, 1, "r"),
                ("c1", "b.py", "MODIFY", 1, 1, "r"),
            ],
        )
        conn.commit()

    res = cochange("a.py", cutoff_ts=now, half_life_days=half_life_days, repo="r", db_path=db_file)
    assert "b.py" in res
    assert res["b.py"].confidence == 1.0
    assert res["b.py"].raw_count == 1
    assert res["b.py"].support == 1


def test_neo4j_evolution_storage(tmp_path: Path) -> None:
    """Commit/Issue/MODIFIES/CO_CHANGED_WITH land in Neo4j."""
    from neo4j import GraphDatabase

    try:
        driver = GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASSWORD))
        driver.verify_connectivity()
    except Exception as e:
        pytest.skip(f"Neo4j service unreachable at {NEO4J_URI}: {e}")

    handle = create_synthetic_evolution_repo(tmp_path)
    db_file = tmp_path / "neo4j_evo.sqlite"

    miner = EvolutionMiner(db_path=db_file)
    miner.mine(handle)

    existing_files = {"src/a.py", "src/b.py", "src/c.py"}
    artifacts, edges = miner.build_graph_artifacts(handle, existing_file_paths=existing_files)

    # Add head co-change edges
    head_edges = build_head_cochange_edges(
        repo_name=handle.name,
        target_files=existing_files,
        head_sha=handle.head_sha,
        head_ts=1_200_000,
        db_path=db_file,
    )
    edges.extend(head_edges)

    with Neo4jStore() as store:
        store.ensure_schema()
        store.clear_repo(handle.name)

        saved_nodes = store.save_artifacts(artifacts)
        saved_edges = store.save_edges(edges)
        assert saved_nodes >= 3  # Commits + Issues
        assert saved_edges >= 1

        db_stats = store.get_repo_stats(handle.name)
        assert "Commit" in db_stats["nodes"]
        assert "Issue" in db_stats["nodes"]
        assert db_stats["total_nodes"] == saved_nodes

        # Cleanup
        store.clear_repo(handle.name)
