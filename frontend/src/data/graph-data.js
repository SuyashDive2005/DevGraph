/**
 * DevGraph – dependency graph data (mock).
 *
 * Shape is intentionally the same as what the backend should return, so the page
 * never needs to change when Neo4j replaces the mock:
 *
 *   GET /api/repositories/:repoId/graph
 *   -> {
 *        repo:    { id, name, url, branch, language, analyzedAt },
 *        nodes:   [{ id, type: "module"|"file"|"class"|"function", name, path, lines, parent }],
 *        edges:   [{ id, source, target, type: "imports"|"calls"|"uses"|"extends"|"contains" }],
 *        commits: [{ sha, title, by, days, touches: [nodeId] }],
 *        impact:  { [changedNodeId]: [{ id, risk, confidence, evidence: { structural?, semantic?, historical? } }] }
 *      }
 *
 * Edge direction: `source` depends on `target` (source -[:IMPORTS]-> target).
 *
 * Neo4j mapping (sketch):
 *   nodes   <- MATCH (n:Entity {repoId:$id}) RETURN n
 *   edges   <- MATCH (a:Entity)-[r:IMPORTS|CALLS|USES|EXTENDS|CONTAINS]->(b:Entity) RETURN a.id, b.id, type(r)
 *   commits <- MATCH (c:Commit)-[:TOUCHES]->(n:Entity) RETURN c, collect(n.id)
 *   impact  <- computed by the impact service (structural + embeddings + co-change mining)
 */

const N = (id, type, name, path, lines, parent = null) => ({ id, type, name, path, lines, parent });
const E = (source, type, target) => ({ id: `${source}:${type}:${target}`, source, target, type });

const nodes = [
  // modules
  N("m_api", "module", "api", "backend/api", 640),
  N("m_services", "module", "services", "backend/services", 1980),
  N("m_db", "module", "db", "backend/db", 520),

  // files
  N("f_routes", "file", "lineage.py", "backend/api/routes/lineage.py", 188, "m_api"),
  N("f_schemas", "file", "schemas.py", "backend/api/schemas.py", 142, "m_api"),
  N("f_lineage", "file", "lineage_service.py", "backend/services/lineage_service.py", 412, "m_services"),
  N("f_impact", "file", "impact_service.py", "backend/services/impact_service.py", 356, "m_services"),
  N("f_risk", "file", "risk_scoring.py", "backend/services/risk_scoring.py", 204, "m_services"),
  N("f_embed", "file", "embedding_service.py", "backend/services/embedding_service.py", 267, "m_services"),
  N("f_cochange", "file", "cochange_miner.py", "backend/services/cochange_miner.py", 233, "m_services"),
  N("f_base", "file", "base.py", "backend/services/base.py", 76, "m_services"),
  N("f_repo", "file", "graph_repository.py", "backend/db/graph_repository.py", 298, "m_db"),
  N("f_neo", "file", "neo4j_client.py", "backend/db/neo4j_client.py", 164, "m_db"),
  N("f_parser", "file", "ast_parser.py", "backend/analysis/ast_parser.py", 321),
  N("f_cache", "file", "cache.py", "backend/utils/cache.py", 88),
  N("f_config", "file", "config.py", "backend/core/config.py", 59),
  N("f_git", "file", "git_client.py", "backend/integrations/git_client.py", 174),

  // classes
  N("c_base", "class", "BaseAnalyzer", "backend/services/base.py", 48, "f_base"),
  N("c_lineage", "class", "LineageService", "backend/services/lineage_service.py", 301, "f_lineage"),
  N("c_impact", "class", "ImpactAnalyzer", "backend/services/impact_service.py", 262, "f_impact"),
  N("c_risk", "class", "RiskScorer", "backend/services/risk_scoring.py", 148, "f_risk"),
  N("c_embed", "class", "EmbeddingService", "backend/services/embedding_service.py", 190, "f_embed"),
  N("c_miner", "class", "CoChangeMiner", "backend/services/cochange_miner.py", 171, "f_cochange"),
  N("c_repo", "class", "GraphRepository", "backend/db/graph_repository.py", 231, "f_repo"),
  N("c_neo", "class", "Neo4jClient", "backend/db/neo4j_client.py", 118, "f_neo"),

  // functions
  N("fn_route", "function", "get_lineage", "backend/api/routes/lineage.py", 34, "f_routes"),
  N("fn_impactroute", "function", "get_impact", "backend/api/routes/lineage.py", 41, "f_routes"),
  N("fn_build", "function", "build_lineage_graph", "backend/services/lineage_service.py", 62, "f_lineage"),
  N("fn_trace", "function", "trace_upstream", "backend/services/lineage_service.py", 47, "f_lineage"),
  N("fn_propagate", "function", "propagate_impact", "backend/services/impact_service.py", 58, "f_impact"),
  N("fn_score", "function", "compute_risk", "backend/services/risk_scoring.py", 39, "f_risk"),
  N("fn_sim", "function", "find_similar_symbols", "backend/services/embedding_service.py", 44, "f_embed"),
  N("fn_mine", "function", "mine_cochanges", "backend/services/cochange_miner.py", 52, "f_cochange"),
  N("fn_cypher", "function", "run_cypher", "backend/db/neo4j_client.py", 28, "f_neo"),
  N("fn_parse", "function", "parse_module", "backend/analysis/ast_parser.py", 71, "f_parser"),
];

const relations = [
  // module level
  E("m_api", "imports", "m_services"),
  E("m_services", "imports", "m_db"),

  // file imports
  E("f_routes", "imports", "f_lineage"),
  E("f_routes", "imports", "f_impact"),
  E("f_routes", "imports", "f_schemas"),
  E("f_lineage", "imports", "f_repo"),
  E("f_lineage", "imports", "f_parser"),
  E("f_lineage", "imports", "f_cache"),
  E("f_lineage", "imports", "f_base"),
  E("f_impact", "imports", "f_lineage"),
  E("f_impact", "imports", "f_risk"),
  E("f_impact", "imports", "f_embed"),
  E("f_impact", "imports", "f_cochange"),
  E("f_impact", "imports", "f_repo"),
  E("f_impact", "imports", "f_base"),
  E("f_cochange", "imports", "f_git"),
  E("f_cochange", "imports", "f_repo"),
  E("f_cochange", "imports", "f_base"),
  E("f_repo", "imports", "f_neo"),
  E("f_neo", "imports", "f_config"),
  E("f_embed", "imports", "f_config"),
  E("f_embed", "imports", "f_cache"),
  E("f_risk", "imports", "f_config"),

  // class relations
  E("c_lineage", "extends", "c_base"),
  E("c_impact", "extends", "c_base"),
  E("c_miner", "extends", "c_base"),
  E("c_lineage", "uses", "c_repo"),
  E("c_impact", "uses", "c_lineage"),
  E("c_impact", "uses", "c_risk"),
  E("c_impact", "uses", "c_embed"),
  E("c_impact", "uses", "c_miner"),
  E("c_miner", "uses", "c_repo"),
  E("c_repo", "uses", "c_neo"),

  // function calls
  E("fn_route", "calls", "fn_build"),
  E("fn_impactroute", "calls", "fn_propagate"),
  E("fn_build", "calls", "fn_trace"),
  E("fn_build", "calls", "fn_parse"),
  E("fn_trace", "calls", "fn_cypher"),
  E("fn_propagate", "calls", "fn_trace"),
  E("fn_propagate", "calls", "fn_score"),
  E("fn_propagate", "calls", "fn_sim"),
  E("fn_propagate", "calls", "fn_mine"),
  E("fn_mine", "calls", "fn_cypher"),
];

const edges = [
  ...relations,
  // containment is derived from `parent`, exactly like (:File)-[:CONTAINS]->(:Class) in the graph
  ...nodes.filter((n) => n.parent).map((n) => E(n.parent, "contains", n.id)),
];

const commits = [
  { sha: "76b0f12", title: "Return lineage nodes in route schema", by: "Meera", days: 4, touches: ["f_routes", "f_schemas", "fn_route", "f_lineage"] },
  { sha: "a41f9c2", title: "Cache upstream traversal results", by: "Ananya", days: 3, touches: ["f_lineage", "fn_trace", "f_cache"] },
  { sha: "b7d02e1", title: "Add depth limit to lineage queries", by: "Rohan", days: 6, touches: ["f_lineage", "fn_build", "f_repo", "fn_cypher"] },
  { sha: "9ce1a07", title: "Expose impact endpoint", by: "Meera", days: 9, touches: ["f_routes", "fn_impactroute", "f_impact", "fn_propagate", "f_schemas"] },
  { sha: "5d83b4f", title: "Blend semantic similarity into risk score", by: "Rohan", days: 12, touches: ["f_risk", "fn_score", "f_embed", "fn_sim", "f_impact"] },
  { sha: "8e57b30", title: "Tune risk thresholds", by: "Ananya", days: 15, touches: ["f_risk", "fn_score", "f_config"] },
  { sha: "e20a6d8", title: "Mine co-change pairs from git history", by: "Meera", days: 18, touches: ["f_cochange", "fn_mine", "f_git", "f_repo"] },
  { sha: "3fa9c55", title: "Pool Neo4j connections", by: "Ananya", days: 24, touches: ["f_neo", "c_neo", "f_config", "f_repo"] },
  { sha: "c81d3e9", title: "Extract BaseAnalyzer", by: "Vikram", days: 33, touches: ["f_base", "c_base", "f_lineage", "f_impact", "f_cochange"] },
  { sha: "1d4c8ae", title: "Parse decorators in AST walker", by: "Vikram", days: 41, touches: ["f_parser", "fn_parse", "f_lineage"] },
];

/**
 * Predicted impact, keyed by the entity that is being changed.
 * Every evidence block is optional ("wherever available"); score is 0–1.
 * structural.path runs from the impacted entity towards the changed entity.
 * Entities without an entry here fall back to a structural-only estimate computed in the page.
 */
const impact = {
  f_lineage: [
    {
      id: "f_routes", risk: 82, confidence: 0.91,
      evidence: {
        structural: { score: 0.95, path: ["f_routes", "f_lineage"], detail: "Imports lineage_service directly and calls it from two route handlers." },
        semantic: { score: 0.62, detail: "Both describe lineage retrieval and share vocabulary such as “upstream” and “trace”." },
        historical: { score: 0.79, coChanges: 19, total: 24, detail: "Changed in the same commit 19 times out of 24 edits to lineage_service.py." },
      },
    },
    {
      id: "f_impact", risk: 74, confidence: 0.84,
      evidence: {
        structural: { score: 0.88, path: ["f_impact", "f_lineage"], detail: "Imports lineage_service and relies on its traversal output." },
        semantic: { score: 0.71, detail: "Impact propagation reuses the same graph-walking concepts and naming." },
        historical: { score: 0.55, coChanges: 13, total: 24, detail: "Changed together in 13 of the last 24 commits that touched lineage_service.py." },
      },
    },
    {
      id: "fn_route", risk: 68, confidence: 0.8,
      evidence: {
        structural: { score: 0.82, path: ["fn_route", "fn_build", "f_lineage"], detail: "Calls build_lineage_graph, which is defined in this file." },
        semantic: { score: 0.44, detail: "Handler docstring describes the same lineage response." },
      },
    },
    {
      id: "fn_propagate", risk: 61, confidence: 0.77,
      evidence: {
        structural: { score: 0.74, path: ["fn_propagate", "fn_trace", "f_lineage"], detail: "Calls trace_upstream to find affected entities." },
        semantic: { score: 0.58, detail: "Shares the traversal vocabulary used in lineage_service." },
        historical: { score: 0.44, coChanges: 10, total: 24, detail: "Edited alongside this file in 10 of 24 commits." },
      },
    },
    {
      id: "f_schemas", risk: 46, confidence: 0.58,
      evidence: {
        semantic: { score: 0.7, detail: "Response schemas mirror the node and edge fields produced here." },
        historical: { score: 0.6, coChanges: 14, total: 24, detail: "Usually updated in the same pull request, with no direct import between them." },
      },
    },
    {
      id: "f_risk", risk: 39, confidence: 0.52,
      evidence: {
        semantic: { score: 0.66, detail: "Scoring logic uses similar graph-depth terminology." },
        historical: { score: 0.41, coChanges: 7, total: 24, detail: "Changed together in 7 of 24 commits." },
      },
    },
    {
      id: "f_cochange", risk: 33, confidence: 0.47,
      evidence: {
        semantic: { score: 0.35, detail: "Overlapping repository-query patterns." },
        historical: { score: 0.5, coChanges: 12, total: 24, detail: "Both are often touched when the graph schema changes." },
      },
    },
  ],

  f_repo: [
    {
      id: "f_lineage", risk: 79, confidence: 0.88,
      evidence: {
        structural: { score: 0.92, path: ["f_lineage", "f_repo"], detail: "Imports GraphRepository for every lineage query." },
        historical: { score: 0.64, coChanges: 14, total: 22, detail: "Queries and callers were edited together in 14 of 22 commits." },
      },
    },
    {
      id: "f_cochange", risk: 66, confidence: 0.79,
      evidence: {
        structural: { score: 0.85, path: ["f_cochange", "f_repo"], detail: "Writes co-change pairs through GraphRepository." },
        semantic: { score: 0.4, detail: "Both manipulate Commit and File nodes." },
      },
    },
    {
      id: "f_impact", risk: 58, confidence: 0.7,
      evidence: {
        structural: { score: 0.78, path: ["f_impact", "f_repo"], detail: "Reads impact candidates through GraphRepository." },
        historical: { score: 0.37, coChanges: 8, total: 22, detail: "Edited together in 8 of 22 commits." },
      },
    },
  ],

  fn_trace: [
    {
      id: "fn_build", risk: 77, confidence: 0.86,
      evidence: {
        structural: { score: 0.93, path: ["fn_build", "fn_trace"], detail: "Calls trace_upstream to assemble the graph." },
        historical: { score: 0.7, coChanges: 9, total: 13, detail: "Changed together in 9 of 13 commits." },
      },
    },
    {
      id: "fn_propagate", risk: 63, confidence: 0.74,
      evidence: {
        structural: { score: 0.8, path: ["fn_propagate", "fn_trace"], detail: "Uses traversal results to rank affected entities." },
        semantic: { score: 0.6, detail: "Both reason about upstream and downstream reachability." },
      },
    },
  ],
};

export const dependencyGraphMock = {
  source: "mock",
  defaultFocus: "f_lineage",
  repo: {
    id: "devgraph-core",
    name: "devgraph-core",
    url: "github.com/acme/devgraph-core",
    branch: "main",
    language: "Python",
    analyzedAt: "2 hours ago",
  },
  nodes,
  edges,
  commits,
  impact,
};

export async function fetchRepositories(signal) {
  const res = await fetch("/api/repositories", { signal });
  if (!res.ok) throw new Error(`Repository request failed (${res.status})`);
  return res.json();
}

export async function fetchDependencyGraph(repoId, signal) {
  const res = await fetch(`/api/repositories/${encodeURIComponent(repoId)}/graph`, { signal });
  if (!res.ok) throw new Error(`Graph request failed (${res.status})`);
  return { source: "neo4j", ...(await res.json()) };
}

export async function submitRepository(url, signal) {
  const res = await fetch("/api/repositories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.detail || `Repository request failed (${res.status})`);
  return payload;
}

export async function fetchRepositoryJob(jobId, signal) {
  const res = await fetch(`/api/repository-jobs/${encodeURIComponent(jobId)}`, { signal });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.detail || `Indexing status request failed (${res.status})`);
  return payload;
}