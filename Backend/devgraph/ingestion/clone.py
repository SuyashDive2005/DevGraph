"""
Clone a git repo with full history and remember the HEAD SHA.

We need the full history for co-change mining later, and pinning the SHA
means evaluation always runs on the same snapshot (no temporal leakage).
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Optional
import git

from devgraph.config import REPOS_DIR, ensure_data_dirs
from devgraph.models import RepoHandle


def normalize_repo_url(url: str) -> str:
    """Turn 'owner/repo' into a proper https clone URL if needed."""
    url = url.strip()
    if url.startswith("http://") or url.startswith("https://") or url.startswith("git@"):
        return url
    # github shorthand like pallets/click
    if re.match(r"^[\w-]+/[\w.-]+$", url):
        return f"https://github.com/{url}.git"
    return url


def extract_repo_name(url: str) -> str:
    """Last path segment of the url, without .git."""
    clean_url = url.strip().rstrip("/")
    if clean_url.endswith(".git"):
        clean_url = clean_url[:-4]
    parts = clean_url.split("/")
    return parts[-1]


def clone(
    url: str,
    dest_dir: Optional[Path] = None,
    target_sha: Optional[str] = None,
) -> RepoHandle:
    """
    Clone (or reopen) a repo. No shallow clones — we need all commits.

    If target_sha is set we checkout that commit before returning.
    """
    ensure_data_dirs()
    normalized_url = normalize_repo_url(url)
    repo_name = extract_repo_name(url)

    if dest_dir is None:
        dest_dir = REPOS_DIR / repo_name
    dest_dir = Path(dest_dir).resolve()

    if (dest_dir / ".git").exists():
        # already on disk from a previous run
        repo = git.Repo(dest_dir)
    else:
        dest_dir.parent.mkdir(parents=True, exist_ok=True)
        repo = git.Repo.clone_from(normalized_url, dest_dir)

    if target_sha:
        repo.git.checkout(target_sha)

    head_sha = repo.head.commit.hexsha

    return RepoHandle(
        path=dest_dir,
        head_sha=head_sha,
        name=repo_name,
        url=normalized_url,
    )
