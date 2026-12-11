"""
Talk to Neo4j: schema, batch writes, and a few inspection queries.

Nodes get dual labels (:Artifact:File etc.) so we can query by type
or by the common Artifact label. Edges keep confidence + provenance.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Set
from neo4j import GraphDatabase, Driver

from devgraph.config import NEO4J_PASSWORD, NEO4J_URI, NEO4J_USER
from devgraph.models import Artifact, Edge

logger = logging.getLogger(__name__)

# keep these in sync with the schema in the guide
ALLOWED_NODE_TYPES: Set[str] = {
    "Repository",
    "File",
    "Class",
    "Function",
    "DocSection",
    "Commit",
    "Issue",
    "PullRequest",
    "Requirement",
    "TestArtifact",
}

ALLOWED_EDGE_TYPES: Set[str] = {
    "CONTAINS",
    "DEFINES",
    "IMPORTS",
    "CALLS",
    "DEPENDS_ON",
    "MODIFIES",
    "FIXES",
    "DISCUSSES",
    "CO_CHANGED_WITH",
    "VERIFIES",
    "DOCUMENTS",
    "IMPLEMENTS",
}


class Neo4jStore:
    """Thin wrapper around the neo4j driver for our graph ops."""

    def __init__(
        self,
        uri: str = NEO4J_URI,
        user: str = NEO4J_USER,
        password: str = NEO4J_PASSWORD,
    ) -> None:
        self.uri = uri
        self.user = user
        self.password = password
        self.driver: Driver = GraphDatabase.driver(uri, auth=(user, password))

    def verify_connectivity(self) -> None:
        self.driver.verify_connectivity()

    def close(self) -> None:
        self.driver.close()

    def __enter__(self) -> Neo4jStore:
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.close()

    def ensure_schema(self) -> None:
        """Unique id on Artifact + indexes on repo/path."""
        statements = [
            "CREATE CONSTRAINT artifact_id IF NOT EXISTS FOR (n:Artifact) REQUIRE n.id IS UNIQUE",
            "CREATE INDEX artifact_repo IF NOT EXISTS FOR (n:Artifact) ON (n.repo)",
            "CREATE INDEX artifact_path IF NOT EXISTS FOR (n:Artifact) ON (n.path)",
        ]
        with self.driver.session() as session:
            for stmt in statements:
                session.run(stmt)
        logger.info("Ensured Neo4j schema constraints and indexes.")

    def clear_repo(self, repo_name: str) -> int:
        """Delete everything for one repo so re-runs are idempotent."""
        cypher = """
        MATCH (n:Artifact {repo: $repo})
        DETACH DELETE n
        RETURN count(n) AS deleted
        """
        with self.driver.session() as session:
            result = session.run(cypher, repo=repo_name)
            record = result.single()
            deleted = record["deleted"] if record else 0
        logger.info("Deleted %d existing nodes for repo '%s'", deleted, repo_name)
        return deleted

    def save_artifacts(self, artifacts: List[Artifact], batch_size: int = 1000) -> int:
        """MERGE nodes in batches, grouped by type label."""
        if not artifacts:
            return 0

        by_type: Dict[str, List[Dict[str, Any]]] = {}
        for a in artifacts:
            node_type = a.type if a.type in ALLOWED_NODE_TYPES else "Artifact"
            props: Dict[str, Any] = {
                "id": a.id,
                "repo": a.repo,
                "type": a.type,
                "name": a.name,
                "path": a.path,
                "created_at": a.created_at,
            }
            for k, v in a.properties.items():
                if v is not None:
                    props[k] = v

            row = {"id": a.id, "props": props}
            by_type.setdefault(node_type, []).append(row)

        saved_total = 0
        with self.driver.session() as session:
            for node_type, rows in by_type.items():
                # type label is interpolated — only from our allowlist
                cypher = f"""
                UNWIND $rows AS r
                MERGE (n:Artifact:{node_type} {{id: r.id}})
                SET n += r.props
                """
                for i in range(0, len(rows), batch_size):
                    chunk = rows[i : i + batch_size]
                    session.run(cypher, rows=chunk)
                    saved_total += len(chunk)

        logger.info("Saved %d artifacts to Neo4j.", saved_total)
        return saved_total

    def save_edges(self, edges: List[Edge], batch_size: int = 1000) -> int:
        """MERGE relationships in batches, one rel-type at a time."""
        if not edges:
            return 0

        by_type: Dict[str, List[Dict[str, Any]]] = {}
        for e in edges:
            if e.type not in ALLOWED_EDGE_TYPES:
                logger.warning("Skipping edge with unrecognized type: %s", e.type)
                continue

            props: Dict[str, Any] = {
                "confidence": e.confidence,
                "method": e.method,
                "source_commit": e.source_commit,
                "timestamp": e.timestamp,
                "is_deterministic": e.is_deterministic,
            }
            for k, v in e.properties.items():
                if v is not None:
                    props[k] = v

            row = {"src": e.src, "dst": e.dst, "props": props}
            by_type.setdefault(e.type, []).append(row)

        saved_total = 0
        with self.driver.session() as session:
            for rel_type, rows in by_type.items():
                cypher = f"""
                UNWIND $rows AS r
                MATCH (a:Artifact {{id: r.src}})
                MATCH (b:Artifact {{id: r.dst}})
                MERGE (a)-[e:{rel_type}]->(b)
                SET e += r.props
                """
                for i in range(0, len(rows), batch_size):
                    chunk = rows[i : i + batch_size]
                    session.run(cypher, rows=chunk)
                    saved_total += len(chunk)

        logger.info("Saved %d edges to Neo4j.", saved_total)
        return saved_total

    def get_repo_stats(self, repo_name: str) -> Dict[str, Any]:
        """Node counts by type and edge counts by relationship name."""
        stats: Dict[str, Any] = {
            "nodes": {},
            "edges": {},
            "total_nodes": 0,
            "total_edges": 0,
        }
        with self.driver.session() as session:
            node_res = session.run(
                "MATCH (n:Artifact {repo: $repo}) RETURN n.type AS type, count(n) AS count",
                repo=repo_name,
            )
            for rec in node_res:
                t = rec["type"] or "Unknown"
                c = rec["count"]
                stats["nodes"][t] = c
                stats["total_nodes"] += c

            edge_res = session.run(
                """
                MATCH (a:Artifact {repo: $repo})-[r]->(b:Artifact {repo: $repo})
                RETURN type(r) AS type, count(r) AS count
                """,
                repo=repo_name,
            )
            for rec in edge_res:
                t = rec["type"]
                c = rec["count"]
                stats["edges"][t] = c
                stats["total_edges"] += c

        return stats

    def list_repositories(self) -> List[Dict[str, Any]]:
        """Return repository artifacts and their indexed snapshot metadata."""
        cypher = """
        MATCH (n:Artifact:Repository)
        RETURN n.repo AS id, n.name AS name, n.url AS url,
               n.snapshot_sha AS snapshot_sha, n.created_at AS analyzed_at
        ORDER BY name
        """
        repositories: List[Dict[str, Any]] = []
        with self.driver.session() as session:
            for record in session.run(cypher):
                repositories.append(dict(record))
        return repositories

    def get_repo_graph(self, repo_name: str) -> Dict[str, List[Dict[str, Any]]]:
        """Return structural artifacts and relationships for one repository."""
        node_types = ["File", "Class", "Function"]
        edge_types = ["IMPORTS", "DEPENDS_ON", "CALLS", "CONTAINS"]
        node_query = """
        MATCH (n:Artifact {repo: $repo})
        WHERE n.type IN $node_types
        RETURN properties(n) AS node
        ORDER BY n.path, n.type, n.name
        """
        edge_query = """
        MATCH (a:Artifact {repo: $repo})-[r]->(b:Artifact {repo: $repo})
        WHERE a.type IN $node_types AND b.type IN $node_types
          AND type(r) IN $edge_types
        RETURN a.id AS source, b.id AS target, type(r) AS type,
               properties(r) AS properties
        ORDER BY source, target, type
        """
        with self.driver.session() as session:
            nodes = [dict(record["node"]) for record in session.run(
                node_query, repo=repo_name, node_types=node_types
            )]
            edges = [dict(record) for record in session.run(
                edge_query,
                repo=repo_name,
                node_types=node_types,
                edge_types=edge_types,
            )]
        return {"nodes": nodes, "edges": edges}

    def get_sample_imports(self, repo_name: str, limit: int = 50) -> List[Dict[str, str]]:
        """A few IMPORTS edges for spot-checking."""
        cypher = """
        MATCH (f:File {repo: $repo})-[:IMPORTS]->(g:File {repo: $repo})
        RETURN f.path AS src, g.path AS dst
        LIMIT $limit
        """
        results: List[Dict[str, str]] = []
        with self.driver.session() as session:
            for rec in session.run(cypher, repo=repo_name, limit=limit):
                results.append({"src": rec["src"], "dst": rec["dst"]})
        return results

    def get_sample_cochanges(self, repo_name: str, limit: int = 20) -> List[Dict[str, Any]]:
        """Top CO_CHANGED_WITH edges (for the CLI sample printout)."""
        cypher = """
        MATCH (f:File {repo: $repo})-[r:CO_CHANGED_WITH]->(g:File {repo: $repo})
        RETURN f.path AS src, g.path AS dst, r.count AS count,
               r.support AS support, r.confidence AS confidence
        ORDER BY r.confidence DESC, r.count DESC
        LIMIT $limit
        """
        results: List[Dict[str, Any]] = []
        with self.driver.session() as session:
            for rec in session.run(cypher, repo=repo_name, limit=limit):
                results.append({
                    "src": rec["src"],
                    "dst": rec["dst"],
                    "count": rec["count"],
                    "support": rec["support"],
                    "confidence": rec["confidence"],
                })
        return results
