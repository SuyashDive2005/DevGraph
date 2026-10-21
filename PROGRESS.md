# DevGraph Implementation Progress

## Week 1 — Foundations, Ingestion, Environment
- **What was built:** Project layout, docker-compose for Neo4j, config loader, pydantic models, git clone with SHA pin, GitHub issues/PRs cache, repos.yaml, index_repo CLI, ingestion tests.
- **What broke & fixes:** Had to start docker.socket via systemd first. Docker created `data/` as nobody — fixed with chown to our user (1000:1000).
- **Numbers obtained:** Cloned pallets/click (full history). HEAD pinned at `2247b35ea1c47c727d7a06e51fa280e12a863ff6`. Cached 10 issues + 10 PRs in the first run (cap is 300). Neo4j R/W worked. 5/5 ingestion tests passed.
- **Next phase:** Week 2 structural extraction.
- **Viva note:** We pin HEAD so every run (and every eval) uses the same snapshot — no future commits sneak in.

## Week 2 — Structural Extraction → First Graph in Neo4j
- **What was built:** Import resolver (src/ + relative), tree-sitter structural extractor (files/classes/funcs/imports/calls + DEPENDS_ON), Neo4j batch writer with provenance, structural tests, `--stage structural` on the CLI.
- **What broke & fixes:** Neo4j volume dirs owned by UID 7474 blocked constraint creation — fixed permissions. On Python 3.13, `node.text` / `start_point` crashed on deep ASTs — we now slice `content[start_byte:end_byte]` and count newlines for line numbers, and use QueryCursor.
- **Numbers obtained:** click (91 .py files) in ~1.23s → 91 Files, 181 Classes, 1897 Functions, 2078 CONTAINS, 2078 DEFINES, 165 IMPORTS, 436 CALLS, 165 DEPENDS_ON. 333/333 internal imports resolved (100%, DoD ≥ 80%). Neo4j: 2170 nodes, 5013 edges. All tests green.
- **Next phase:** Week 3 evolution miner.

## Week 3 — Evolution Miner & Temporal As-Of Queries
- **What was built:** PyDriller miner → SQLite (skip merges), FIXES/DISCUSSES regex, Commit/Issue/MODIFIES edges, co-change with half-life decay + noise filters, CO_CHANGED_WITH export, evolution tests, `--stage evolution`.
- **What broke & fixes:** Forgot DISCUSSES in ALLOWED_EDGE_TYPES at first. Renames need `new_path or old_path`. Guard for Δt ≤ 0 so bad timestamps can't leak.
- **Numbers obtained:** click → 2172 non-merge commits, 5434 file mods (~20.7s); 379 issue links (138 FIXES, 241 DISCUSSES); 632 CO_CHANGED_WITH edges; graph grew to 4625 nodes / 7523 edges. 14/14 tests passed.
- **Next phase:** Week 4 — Chroma, docs extraction, hybrid retrieval, baselines.
- **Viva note:** Confidence is `co_w / seed_w` (P(candidate | seed)), not divided by all-repo commits. Filter is strict `ts < cutoff_ts`.
