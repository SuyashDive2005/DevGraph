"""
Map Python import statements to files inside the repo.

External packages (stdlib / pip) are ignored. We also handle the common
src/ layout and relative imports (from . / from ..).
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Optional, Set


class ImportResolver:
    """Looks up dotted module names against the files we found on disk."""

    def __init__(self, repo_dir: Path) -> None:
        self.repo_dir = Path(repo_dir).resolve()
        self.module_to_file: Dict[str, str] = {}
        self.valid_repo_files: Set[str] = set()
        self.source_roots: List[Path] = []
        self.repo_packages: Set[str] = set()

        self._discover_files_and_roots()
        self._build_module_map()

    def _discover_files_and_roots(self) -> None:
        """Walk the tree and collect .py paths (skip venv, build, huge files)."""
        skip_dirs = {
            ".git",
            ".venv",
            "venv",
            "build",
            "dist",
            "node_modules",
            "__pycache__",
            ".pytest_cache",
            ".tox",
            ".mypy_cache",
            ".eggs",
        }

        # try both repo root and src/ if it exists
        self.source_roots.append(self.repo_dir)
        src_dir = self.repo_dir / "src"
        if src_dir.is_dir():
            self.source_roots.append(src_dir)

        for path in self.repo_dir.rglob("*.py"):
            if any(exc in path.parts for exc in skip_dirs):
                continue
            try:
                # skip generated / vendored monsters
                if path.stat().st_size > 1024 * 1024:
                    continue
            except OSError:
                continue

            rel_path = path.relative_to(self.repo_dir).as_posix()
            self.valid_repo_files.add(rel_path)

    def _build_module_map(self) -> None:
        """Build dotted-name → relative-path map for every .py we kept."""
        for root in self.source_roots:
            for rel_file in self.valid_repo_files:
                abs_file = self.repo_dir / rel_file
                if not abs_file.is_relative_to(root):
                    continue

                rel_to_root = abs_file.relative_to(root)
                parts = rel_to_root.parts

                if parts[-1] == "__init__.py":
                    dotted = ".".join(parts[:-1])
                elif parts[-1].endswith(".py"):
                    stem = parts[-1][:-3]
                    dotted = ".".join(parts[:-1] + (stem,))
                else:
                    continue

                if dotted:
                    self.module_to_file[dotted] = rel_file
                    top_pkg = dotted.split(".")[0]
                    self.repo_packages.add(top_pkg)

    def is_internal_candidate(
        self,
        module_name: Optional[str],
        level: int = 0,
    ) -> bool:
        """
        Relative imports always count as internal.
        Absolute ones only if the top-level package name is one of ours.
        """
        if level > 0:
            return True
        if not module_name:
            return False
        top_name = module_name.split(".")[0]
        return top_name in self.repo_packages

    def resolve_import(
        self,
        source_file: str,
        module_name: Optional[str] = None,
        level: int = 0,
        imported_symbol: Optional[str] = None,
    ) -> Optional[str]:
        """
        Resolve one import to a repo-relative file path, or None if we can't.

        level=0 means absolute; level=1 is '.', level=2 is '..', etc.
        """
        if level > 0:
            return self._resolve_relative(source_file, module_name, level, imported_symbol)
        return self._resolve_absolute(module_name, imported_symbol)

    def _resolve_relative(
        self,
        source_file: str,
        module_name: Optional[str],
        level: int,
        imported_symbol: Optional[str],
    ) -> Optional[str]:
        """Walk up from the importing file based on the number of dots."""
        source_path = Path(source_file)
        curr_dir = source_path.parent

        # level 1 = stay in current dir; each extra dot goes up one
        target_dir = curr_dir
        for _ in range(level - 1):
            target_dir = target_dir.parent

        if module_name:
            mod_parts = module_name.split(".")
            candidate_base = target_dir.joinpath(*mod_parts)

            py_path = candidate_base.with_suffix(".py").as_posix()
            if py_path in self.valid_repo_files:
                return py_path

            init_path = (candidate_base / "__init__.py").as_posix()
            if init_path in self.valid_repo_files:
                # maybe they imported a submodule from the package
                if imported_symbol:
                    sub_py = (candidate_base / f"{imported_symbol}.py").as_posix()
                    if sub_py in self.valid_repo_files:
                        return sub_py
                    sub_init = (candidate_base / imported_symbol / "__init__.py").as_posix()
                    if sub_init in self.valid_repo_files:
                        return sub_init
                return init_path

        # from . import foo
        if imported_symbol:
            sym_py = (target_dir / f"{imported_symbol}.py").as_posix()
            if sym_py in self.valid_repo_files:
                return sym_py

            sym_init = (target_dir / imported_symbol / "__init__.py").as_posix()
            if sym_init in self.valid_repo_files:
                return sym_init

        dir_init = (target_dir / "__init__.py").as_posix()
        if dir_init in self.valid_repo_files:
            return dir_init

        return None

    def _resolve_absolute(
        self,
        module_name: Optional[str],
        imported_symbol: Optional[str],
    ) -> Optional[str]:
        """Look up module[.symbol] in the map we built at init."""
        if not module_name:
            return None

        # from pkg import submodule  → try pkg.submodule as a file first
        if imported_symbol:
            full_dotted = f"{module_name}.{imported_symbol}"
            if full_dotted in self.module_to_file:
                return self.module_to_file[full_dotted]

        if module_name in self.module_to_file:
            return self.module_to_file[module_name]

        return None
