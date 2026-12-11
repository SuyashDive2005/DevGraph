#!/usr/bin/env python3
"""
CLI to run DevGraph stages on a repo.

Stages: ingest | structural | evolution | all
Example:
  python scripts/index_repo.py --url pallets/click --stage all
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# so `devgraph` imports work when running this script directly
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import git

from devgraph.config import ensure_data_dirs
from devgraph.evolution.cochange import build_head_cochange_edges
from devgraph.evolution.miner import EvolutionMiner
from devgraph.extraction.structural import StructuralExtractor
from devgraph.graph.neo4j_store import Neo4jStore
from devgraph.ingestion.clone import clone
from devgraph.ingestion.github_meta import fetch_github_metadata


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="DevGraph repo indexer")
    parser.add_argument(
        "--url",
        type=str,
        required=True,
        help="Git URL or GitHub owner/repo (e.g. pallets/click)",
    )
    parser.add_argument(
        "--stage",
        type=str,
        choices=["ingest", "structural", "evolution", "all"],
        default="all",
        help="Which pipeline stage to run",
    )
    parser.add_argument(
        "--max-issues",
        type=int,
        default=300,
        help="Cap on GitHub issues to fetch",
    )
    parser.add_argument(
        "--max-prs",
        type=int,
        default=300,
        help="Cap on GitHub PRs to fetch",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Ignore GitHub JSON cache and re-fetch",
    )
    parser.add_argument(
        "--skip-neo4j",
        action="store_true",
        help="Don't write to Neo4j (useful for offline tests)",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    ensure_data_dirs()

    print(f"=== DevGraph Indexer: {args.url} (stage={args.stage}) ===")

    handle = clone(args.url)
    git_repo = git.Repo(handle.path)
    head_commit = git_repo.commit(handle.head_sha)
    head_ts = int(head_commit.committed_date)

    # ----- stage 1: ingest -----
    if args.stage in ("ingest", "all"):
        print("\n[Stage 1: INGESTION]")
        print(f"  checkout: {handle.path}")
        print(f"  pinned HEAD: {handle.head_sha}")

        print(f"  fetching GitHub metadata (max {args.max_issues} issues / {args.max_prs} PRs)...")
        try:
            meta = fetch_github_metadata(
                repo_identifier=args.url,
                max_issues=args.max_issues,
                max_prs=args.max_prs,
                force_refresh=args.force,
            )
            print(f"  got {meta['issue_count']} issues, {meta['pr_count']} PRs")
            print(f"  cached under {meta['repo']}")
        except Exception as e:
            print(f"  warning: GitHub metadata failed: {e}")
            print("  (set GITHUB_TOKEN in .env if you hit the rate limit)")

        print("ingestion done.")

    # ----- stage 2: structural -----
    existing_files: set[str] = set()
    if args.stage in ("structural", "all"):
        print("\n[Stage 2: STRUCTURAL EXTRACTION]")
        print(f"  parsing Python AST for '{handle.name}'...")
        extractor = StructuralExtractor(handle)
        artifacts, edges, stats = extractor.extract()
        existing_files = {a.path for a in artifacts if a.type == "File"}

        print("\n  structural stats:")
        print(f"    files={stats.num_files}  classes={stats.num_classes}  funcs={stats.num_functions}")
        print(
            f"    CONTAINS={stats.num_contains}  DEFINES={stats.num_defines}  "
            f"IMPORTS={stats.num_imports}  CALLS={stats.num_calls}  DEPENDS_ON={stats.num_depends_on}"
        )
        print(
            f"    imports: raw={stats.total_raw_imports}  "
            f"internal={stats.internal_candidate_imports}  "
            f"resolved={stats.resolved_internal_imports}  "
            f"rate={stats.resolved_import_rate:.2f}%"
        )

        if not args.skip_neo4j:
            print("\n  writing structural graph to Neo4j...")
            try:
                with Neo4jStore() as store:
                    store.ensure_schema()
                    store.clear_repo(handle.name)
                    n_nodes = store.save_artifacts(artifacts)
                    n_edges = store.save_edges(edges)
                    repo_stats = store.get_repo_stats(handle.name)
                    print(f"  saved {n_nodes} nodes, {n_edges} edges")
                    print(f"  DB nodes: {repo_stats['nodes']}")
                    print(f"  DB edges: {repo_stats['edges']}")
            except Exception as e:
                print(f"  Neo4j write failed: {e}")
                print("  (is the docker container running?)")
        else:
            print("\n  skipped Neo4j (--skip-neo4j)")

        print("structural done.")

    # ----- stage 3: evolution -----
    if args.stage in ("evolution", "all"):
        print("\n[Stage 3: EVOLUTION MINING]")
        print(f"  mining commits for '{handle.name}'...")

        # if we skipped structural, just collect .py paths from disk
        if not existing_files:
            for p in handle.path.rglob("*.py"):
                rel = str(p.relative_to(handle.path)).replace("\\", "/")
                existing_files.add(rel)

        miner = EvolutionMiner()
        evo_stats = miner.mine(handle)

        print("\n  evolution stats:")
        print(f"    commits={evo_stats.num_commits}  file_mods={evo_stats.num_commit_files}")
        print(
            f"    merges_skipped={evo_stats.num_merges_skipped}  "
            f"issue_links={evo_stats.num_issue_links}  "
            f"time={evo_stats.elapsed_seconds:.2f}s"
        )

        evo_artifacts, evo_edges = miner.build_graph_artifacts(
            repo_handle=handle,
            existing_file_paths=existing_files,
        )

        print("\n  computing CO_CHANGED_WITH as of HEAD...")
        cochange_edges = build_head_cochange_edges(
            repo_name=handle.name,
            target_files=existing_files,
            head_sha=handle.head_sha,
            head_ts=head_ts,
            min_count=1,
            top_k_per_file=10,
        )
        print(f"  {len(cochange_edges)} co-change edges")
        evo_edges.extend(cochange_edges)

        if not args.skip_neo4j:
            print("\n  writing evolution graph to Neo4j...")
            try:
                with Neo4jStore() as store:
                    store.ensure_schema()
                    n_nodes = store.save_artifacts(evo_artifacts)
                    n_edges = store.save_edges(evo_edges)
                    repo_stats = store.get_repo_stats(handle.name)
                    print(f"  saved {n_nodes} evolution nodes, {n_edges} edges")
                    print(f"  total DB nodes: {repo_stats['nodes']}")
                    print(f"  total DB edges: {repo_stats['edges']}")

                    samples = store.get_sample_cochanges(handle.name, limit=5)
                    if samples:
                        print("\n  sample co-change pairs:")
                        for s in samples:
                            print(
                                f"    {s['src']} <-> {s['dst']}  "
                                f"conf={s['confidence']:.4f} shared={s['count']} support={s['support']}"
                            )
            except Exception as e:
                print(f"  Neo4j write failed: {e}")
                print("  (is the docker container running?)")
        else:
            print("\n  skipped Neo4j (--skip-neo4j)")

        print("evolution done.")

    print("\n=== indexing finished ===")


if __name__ == "__main__":
    main()
