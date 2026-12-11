"""
Loads settings from .env and sets up the folders we write data into.

Everything that needs a path or API key should come from here so we
don't hardcode secrets in random files.
"""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# project root = parent of the devgraph/ package
BASE_DIR: Path = Path(__file__).resolve().parent.parent

# where clones, caches, neo4j volume, etc. live
DATA_DIR: Path = Path(os.getenv("DATA_DIR", str(BASE_DIR / "data"))).resolve()
REPOS_DIR: Path = DATA_DIR / "repos"
CHROMA_DIR: Path = DATA_DIR / "chroma"
EVOLUTION_DB_PATH: Path = DATA_DIR / "evolution.sqlite"
LLM_CACHE_DIR: Path = DATA_DIR / "llm_cache"
GITHUB_DIR: Path = DATA_DIR / "github"
NEO4J_DATA_DIR: Path = DATA_DIR / "neo4j"
RESULTS_DIR: Path = BASE_DIR / "results"

GITHUB_TOKEN: str = os.getenv("GITHUB_TOKEN", "")

NEO4J_URI: str = os.getenv("NEO4J_URI", "bolt://localhost:7687")
NEO4J_USER: str = os.getenv("NEO4J_USER", "neo4j")
NEO4J_PASSWORD: str = os.getenv("NEO4J_PASSWORD", "devgraph_pass")

# LLM stuff is read here even though we don't use it until later weeks
LLM_PROVIDER_BULK: str = os.getenv("LLM_PROVIDER_BULK", "groq")
LLM_MODEL_BULK: str = os.getenv("LLM_MODEL_BULK", "llama-3.3-70b-versatile")
LLM_PROVIDER_EXPLAIN: str = os.getenv("LLM_PROVIDER_EXPLAIN", "groq")
LLM_MODEL_EXPLAIN: str = os.getenv("LLM_MODEL_EXPLAIN", "llama-3.3-70b-versatile")
LLM_API_KEY_BULK: str = os.getenv("LLM_API_KEY_BULK", "")
LLM_API_KEY_EXPLAIN: str = os.getenv("LLM_API_KEY_EXPLAIN", "")
LLM_TEMPERATURE: float = float(os.getenv("LLM_TEMPERATURE", "0"))

EMBED_MODEL: str = os.getenv("EMBED_MODEL", "sentence-transformers/all-MiniLM-L6-v2")

# co-change: skip huge commits, and older commits count less
MAX_COMMIT_FILES: int = int(os.getenv("MAX_COMMIT_FILES", "30"))
COCHANGE_HALF_LIFE_DAYS: int = int(os.getenv("COCHANGE_HALF_LIFE_DAYS", "180"))

# files that look related but usually aren't real coupling signals
NOISE_FILE_PATTERNS: tuple[str, ...] = (
    r"(?i)^changes(\..*)?$",
    r"(?i)^changelog(\..*)?$",
    r"(?i)^history(\..*)?$",
    r"(?i)^news(\..*)?$",
    r".*\.lock$",
    r"(?i)^poetry\.lock$",
    r"(?i)^pipfile\.lock$",
    r"(?i)^package-lock\.json$",
    r"(?i)^yarn\.lock$",
    r"(?i)^manifest\.in$",
    r"(?i)^version(\..*)?$",
    r"(?i)^__version__\.py$",
    r"^\.gitignore$",
    r"^(?:docs/)?_build/.*",
    r".*\.(png|jpg|jpeg|gif|ico|svg|pyc|pyo|pyd|so|dylib|dll|exe|tar|gz|zip|whl)$",
)


def ensure_data_dirs() -> None:
    """Create the data folders if they are missing."""
    for d in (
        DATA_DIR,
        REPOS_DIR,
        CHROMA_DIR,
        LLM_CACHE_DIR,
        GITHUB_DIR,
        NEO4J_DATA_DIR,
        RESULTS_DIR,
    ):
        d.mkdir(parents=True, exist_ok=True)
