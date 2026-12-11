# DevGraph

> **An Evolution-Aware Multi-Artifact Repository Knowledge Graph for Explainable Change-Impact Prediction**

DevGraph fuses structural (AST/imports/calls), semantic (embeddings/LLM), and historical (Git co-change) evidence into an explainable multi-artifact knowledge graph to predict change impact across software repositories without future temporal leakage.

---

## Architecture Overview

```
User Layer:        React UI (Repo Explorer · Impact Q&A · Evidence Panel)
                         │ (REST via FastAPI)
Reasoning Layer:   Weighted Impact Scoring → Calibrated Confidence → Evidence Bundle → LLM Explanation
                         │
Hybrid Retrieval:  Graph Traversal (Neo4j) · Semantic Search (Chroma) · History Co-change (SQLite)
                         │
Extraction:        Tree-sitter AST · Markdown/RST Parser · PyDriller Miner · Retrieve-then-Classify
                         │
Ingestion:         Git History Clone (pinned SHA) · GitHub API (Issues / Pull Requests)
```

---

## Quickstart (Week 1 Setup)

### 1. Environment Setup
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

### 2. Start Graph Database (Neo4j)
```bash
docker compose up -d
```
Neo4j browser will be available at `http://localhost:7474` (Bolt: `bolt://localhost:7687`, default auth: `neo4j` / `devgraph_pass`).

### 3. Ingest Pilot Repository
```bash
python scripts/index_repo.py --url pallets/click --stage ingest
```
This will:
- Clone full git history to `data/repos/click`
- Pin and record the HEAD commit SHA
- Fetch and cache GitHub issues and PRs to `data/github/click.json`

### 4. Extract Structural Graph (Week 2)
```bash
python scripts/index_repo.py --url pallets/click --stage structural
```
This will:
- Parse Python code with Tree-sitter AST
- Extract files, classes, functions, imports, and calls
- Build the first dependency graph in Neo4j (165 IMPORTS, 436 CALLS, 165 DEPENDS_ON edges)

### 5. Mine Evolution & Co-Changes (Week 3)
```bash
python scripts/index_repo.py --url pallets/click --stage evolution
```
This will:
- Walk all Git commits (2,172 commits for Click)
- Extract file modifications and issue links
- Compute co-change confidence with exponential decay weighting
- Generate 632 CO_CHANGED_WITH edges for temporal impact analysis

### 6. Run Tests
```bash
# Week 1: Ingestion
pytest tests/test_ingestion.py -v

# Week 2: Structural Extraction
pytest tests/test_structural.py -v

# Week 3: Evolution Miner
pytest tests/test_evolution.py -v

# All tests
pytest tests/ -v
```

### 7. Full Pipeline (One Command)
```bash
python scripts/index_repo.py --url pallets/click --stage all
```
Runs ingestion → structural → evolution in sequence.

### 8. Start the API for the frontend
From the `Backend` directory, start Neo4j and index at least the structural graph, then run:
```bash
uvicorn devgraph.api:app --reload --host 0.0.0.0 --port 8000
```

The API exposes `GET /api/health`, `GET /api/repositories`, and
`GET /api/repositories/{repo_id}/graph`. `frontend-b` proxies `/api` requests to
`http://localhost:8000` in Vite development mode. Set `FRONTEND_ORIGINS` to a
comma-separated list of browser origins when the frontend is hosted separately.
