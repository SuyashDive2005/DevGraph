"""
Walk git history with PyDriller and store commits in SQLite.

Also builds Commit / Issue nodes and MODIFIES / FIXES / DISCUSSES edges
for Neo4j. Merge commits are skipped (they inflate co-change noise).

Note on renames: we keep whatever path Git reports at that commit
(new_path, or old_path if new is missing). Older names stay as separate
paths in the history tables.
"""

from __future__ import annotations

import logging
import re
import sqlite3
import time
from pathlib import Path
from typing import List, Optional, Set, Tuple

from pydriller import Repository

from devgraph.config import EVOLUTION_DB_PATH
from devgraph.models import Artifact, Edge, EvolutionStats, RepoHandle

logger = logging.getLogger(__name__)

# "fixes #12", "closed #3", "resolves #9", ...
FIXES_REGEX = re.compile(
    r"\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?)\s+#(\d+)\b",
    re.IGNORECASE,
)
# any bare #123 mention
DISCUSSES_REGEX = re.compile(r"#(\d+)\b")


def extract_issue_links(message: str) -> List[Tuple[int, str]]:
    """
    Pull issue numbers out of a commit message.

    FIXES wins over DISCUSSES if the same number appears both ways.
    """
    if not message:
        return []

    fix_numbers = {int(m) for m in FIXES_REGEX.findall(message)}
    all_numbers = {int(m) for m in DISCUSSES_REGEX.findall(message)}
    discuss_numbers = all_numbers - fix_numbers

    links: List[Tuple[int, str]] = []
    for num in sorted(fix_numbers):
        links.append((num, "FIXES"))
    for num in sorted(discuss_numbers):
        links.append((num, "DISCUSSES"))
    return links


class EvolutionMiner:
    """Mine commits into SQLite, then export graph pieces for Neo4j."""

    def __init__(self, db_path: Optional[Path] = None) -> None:
        self.db_path = Path(db_path or EVOLUTION_DB_PATH)
        self.init_db()

    def init_db(self) -> None:
        """Create tables + indexes if they aren't there yet."""
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("PRAGMA journal_mode = WAL;")
            conn.execute("PRAGMA synchronous = NORMAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS commits (
                    sha TEXT,
                    ts INTEGER,
                    author TEXT,
                    message TEXT,
                    n_files INTEGER,
                    is_merge INTEGER,
                    repo TEXT,
                    PRIMARY KEY (repo, sha)
                );
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS commit_files (
                    sha TEXT,
                    path TEXT,
                    change_type TEXT,
                    added INTEGER,
                    deleted INTEGER,
                    repo TEXT
                );
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_cf_path ON commit_files(path);")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_cf_sha ON commit_files(sha);")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_cf_repo ON commit_files(repo);")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_c_ts ON commits(ts);")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_c_repo ON commits(repo);")
            conn.commit()

    def clear_repo(self, repo_name: str) -> None:
        """Wipe one repo's rows so mining again doesn't duplicate data."""
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("DELETE FROM commits WHERE repo = ?", (repo_name,))
            conn.execute("DELETE FROM commit_files WHERE repo = ?", (repo_name,))
            conn.commit()
        logger.info("Cleared previous evolution data for repo '%s'", repo_name)

    def mine(self, repo_handle: RepoHandle) -> EvolutionStats:
        """Traverse commits (no merges) and batch-insert into SQLite."""
        t0 = time.time()
        self.clear_repo(repo_handle.name)

        commits_batch: List[Tuple[str, int, str, str, int, int, str]] = []
        files_batch: List[Tuple[str, str, str, int, int, str]] = []

        total_commits = 0
        total_files = 0
        merges_skipped = 0
        issue_links_count = 0

        repo_mining = Repository(
            str(repo_handle.path),
            only_no_merge=True,
            order="reverse",  # oldest → newest
        )

        with sqlite3.connect(self.db_path) as conn:
            cursor = conn.cursor()
            for commit in repo_mining.traverse_commits():
                if commit.merge:
                    merges_skipped += 1
                    continue

                sha = commit.hash
                ts = int(commit.author_date.timestamp())
                author = commit.author.name or ""
                message = commit.msg or ""
                n_files = len(commit.modified_files)

                links = extract_issue_links(message)
                issue_links_count += len(links)

                commits_batch.append(
                    (sha, ts, author, message, n_files, 0, repo_handle.name)
                )
                total_commits += 1

                for mf in commit.modified_files:
                    # renames: prefer new path
                    raw_path = mf.new_path or mf.old_path
                    if not raw_path:
                        continue
                    clean_path = raw_path.replace("\\", "/").lstrip("/")
                    change_type = mf.change_type.name if mf.change_type else "UNKNOWN"
                    added = mf.added_lines or 0
                    deleted = mf.deleted_lines or 0

                    files_batch.append(
                        (
                            sha,
                            clean_path,
                            change_type,
                            added,
                            deleted,
                            repo_handle.name,
                        )
                    )
                    total_files += 1

                if len(commits_batch) >= 500:
                    cursor.executemany(
                        """
                        INSERT OR REPLACE INTO commits
                            (sha, ts, author, message, n_files, is_merge, repo)
                        VALUES (?, ?, ?, ?, ?, ?, ?);
                        """,
                        commits_batch,
                    )
                    cursor.executemany(
                        """
                        INSERT INTO commit_files
                            (sha, path, change_type, added, deleted, repo)
                        VALUES (?, ?, ?, ?, ?, ?);
                        """,
                        files_batch,
                    )
                    commits_batch.clear()
                    files_batch.clear()

            if commits_batch:
                cursor.executemany(
                    """
                    INSERT OR REPLACE INTO commits
                        (sha, ts, author, message, n_files, is_merge, repo)
                    VALUES (?, ?, ?, ?, ?, ?, ?);
                    """,
                    commits_batch,
                )
            if files_batch:
                cursor.executemany(
                    """
                    INSERT INTO commit_files
                        (sha, path, change_type, added, deleted, repo)
                    VALUES (?, ?, ?, ?, ?, ?);
                    """,
                    files_batch,
                )
            conn.commit()

        elapsed = time.time() - t0
        stats = EvolutionStats(
            num_commits=total_commits,
            num_commit_files=total_files,
            num_merges_skipped=merges_skipped,
            num_issue_links=issue_links_count,
            elapsed_seconds=round(elapsed, 2),
        )
        logger.info(
            "Mined %d commits and %d file modifications in %.2fs for %s",
            total_commits,
            total_files,
            elapsed,
            repo_handle.name,
        )
        return stats

    def build_graph_artifacts(
        self,
        repo_handle: RepoHandle,
        existing_file_paths: Optional[Set[str]] = None,
        max_commits: Optional[int] = None,
    ) -> Tuple[List[Artifact], List[Edge]]:
        """
        Turn SQLite rows into Commit/Issue nodes and MODIFIES/FIXES/DISCUSSES.

        If existing_file_paths is set we only link MODIFIES to files that
        already exist as File nodes (avoids dangling edges).
        """
        artifacts: List[Artifact] = []
        edges: List[Edge] = []
        referenced_issues: Set[int] = set()

        query = """
            SELECT sha, ts, author, message, n_files
            FROM commits
            WHERE repo = ?
            ORDER BY ts DESC
        """
        params: list[object] = [repo_handle.name]
        if max_commits:
            query += " LIMIT ?"
            params.append(max_commits)

        with sqlite3.connect(self.db_path) as conn:
            cursor = conn.cursor()
            commits = cursor.execute(query, params).fetchall()

            for sha, ts, author, message, n_files in commits:
                commit_id = f"{repo_handle.name}:Commit:{sha}"
                artifacts.append(
                    Artifact(
                        id=commit_id,
                        repo=repo_handle.name,
                        type="Commit",
                        name=sha[:8],
                        path=sha,
                        created_at=ts,
                        properties={
                            "sha": sha,
                            "ts": ts,
                            "author": author,
                            "message": message[:500],
                            "n_files": n_files,
                        },
                    )
                )

                for issue_num, rel_type in extract_issue_links(message):
                    referenced_issues.add(issue_num)
                    issue_id = f"{repo_handle.name}:Issue:{issue_num}"
                    edges.append(
                        Edge(
                            src=commit_id,
                            dst=issue_id,
                            type=rel_type,
                            confidence=1.0,
                            method="git",
                            source_commit=sha,
                            timestamp=ts,
                            is_deterministic=True,
                            properties={"issue_number": issue_num},
                        )
                    )

                mod_files = cursor.execute(
                    "SELECT path, change_type FROM commit_files WHERE repo = ? AND sha = ?",
                    (repo_handle.name, sha),
                ).fetchall()

                for path, change_type in mod_files:
                    if existing_file_paths is not None and path not in existing_file_paths:
                        continue
                    file_id = f"{repo_handle.name}:File:{path}"
                    edges.append(
                        Edge(
                            src=commit_id,
                            dst=file_id,
                            type="MODIFIES",
                            confidence=1.0,
                            method="git",
                            source_commit=sha,
                            timestamp=ts,
                            is_deterministic=True,
                            properties={"change_type": change_type},
                        )
                    )

        for issue_num in referenced_issues:
            issue_id = f"{repo_handle.name}:Issue:{issue_num}"
            artifacts.append(
                Artifact(
                    id=issue_id,
                    repo=repo_handle.name,
                    type="Issue",
                    name=f"#{issue_num}",
                    path=str(issue_num),
                    properties={"number": issue_num},
                )
            )

        return artifacts, edges
