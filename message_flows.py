"""Assemble the exchange diagrams from the reviewed rules and the current catalog."""
import hashlib
import json
import re
from collections import defaultdict
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from lxml import etree


ENVIRONMENTS = ("prod", "test")
LINK = re.compile(r"responseOn|messageUuid\d*|(?:идентификатор|ссылк[аи]).{0,55}(?:запрос|сообщени)|"
                  r"тип[а-я]*\s+сообщени[яй]\s*№?\s*\d+|сообщени[яе]\s+типа\s+\d+", re.I)
HEADING = re.compile(r"^Тип сообщения\s*№?\s*(\d+)\b", re.I)
PURPOSE = re.compile(r"предназнач|формируется в ответ|направляется в ответ|является ответом|"
                     r"передается в сообщении|направля[ею]тся страхователю", re.I)


def fingerprint(values):
    raw = json.dumps(sorted(set(values)), ensure_ascii=False).encode()
    return hashlib.sha256(raw).hexdigest()[:16]


def document_sections(raw):
    """Keep the text of each message separate in multi-message appendices."""
    with ZipFile(BytesIO(raw)) as archive:
        root = etree.fromstring(archive.read("word/document.xml"),
                               parser=etree.XMLParser(resolve_entities=False, no_network=True))
    sections = defaultdict(list)
    number = None
    for paragraph in root.iterfind(".//{*}p"):
        line = " ".join("".join(t.text or "" for t in paragraph.iterfind(".//{*}t")).split())
        if not line or "PAGEREF" in line or line.startswith("<"):
            continue
        heading = HEADING.match(line)
        if heading:
            number = heading[1]
        if PURPOSE.search(line) or LINK.search(line):
            sections[number].append(line)
    return sections


def signals(rows, number, fields, sections):
    purpose, relations, names = [], [], []
    for row in rows:
        names.append(row["title"])
        digest = row.get("document_sha256")
        if digest:
            parts = sections(digest)
            for line in parts.get(number, parts.get(None, [])):
                if PURPOSE.search(line):
                    purpose.append(line)
                if LINK.search(line):
                    relations.append(line)
        for field in fields.get(row.get("revision_id"), []):
            name = field["name"]
            description = field.get("doc") or ""
            if LINK.search(name) or LINK.search(description):
                relations.append(json.dumps([field["path"], description, field.get("min"),
                                             field.get("max"), field.get("type")]))
    return {"title": fingerprint(names), "purpose": fingerprint(purpose),
            "links": fingerprint(relations)}


def build_flows(catalog, rules, fields, objects):
    """Collect diagnostics without blocking publication on new or withdrawn types."""
    @lru_cache(maxsize=None)
    def sections(digest):
        return document_sections((objects / digest).read_bytes())

    scenarios = rules["scenarios"]
    numbers = set()
    ids = set()
    for scenario in scenarios:
        if scenario["id"] in ids:
            raise ValueError("Повтор сценария " + scenario["id"])
        ids.add(scenario["id"])
        for branch in scenario["branches"]:
            for step in branch["steps"]:
                if not re.fullmatch(r"[0-9]+", step["message"]) or step["direction"] not in ("to_sfr", "from_sfr"):
                    raise ValueError("Некорректный шаг " + str(step))
                numbers.add(step["message"])

    transitions = catalog.get("message_transitions", {})
    pairs = transitions.get("pairs", [])
    result = {"scenarios": scenarios, "contours": {}}
    for env in ENVIRONMENTS:
        current = defaultdict(list)
        for kind in ("revisions", "document_sources", "registry"):
            for row in catalog.get(kind, []):
                if row["environment"] == env and (row.get("listed_now", True) or row.get("source_type") == "manual"):
                    current[row["number"]].append(row)
        active = set(current)
        previous = defaultdict(list)
        for pair in pairs:
            if pair["current"] in active and pair["previous"] in active:
                previous[pair["current"]].append(pair["previous"])
        old = {n for group in previous.values() for n in group}
        # Looking up absent keys on a defaultdict would add empty entries in
        # hash-dependent set order and change the published catalog digest.
        covered = (numbers & active) | {n for target in numbers for n in previous.get(target, ())}
        reviewed = rules.get("reviewed", {}).get(env, {})
        changes = {}
        snapshots = {}
        for number in sorted(covered, key=int):
            rows = current[number]
            docs = [r for r in rows if "appendix" not in r or "schema_reason" in r] or rows
            snapshot = signals(docs, number, fields, sections)
            snapshot["transition"] = fingerprint(
                json.dumps([p["previous"], p["current"], p["scope"], p["source"],
                            transitions.get("sources", {}).get(p["source"], {}).get("production_retired_at")])
                for p in pairs if number in (p["current"], p["previous"]))
            snapshots[number] = snapshot
            baseline = reviewed.get(number, {})
            reasons = {"title": "Изменилось название", "purpose": "Изменилось описание назначения",
                       "links": "Изменились поля или ссылки на сообщения",
                       "transition": "Изменилось соответствие типов"}
            changed = [label for key, label in reasons.items() if baseline.get(key) != snapshot[key]]
            if changed:
                changes[number] = changed if baseline else ["Требуется проверить связь со сценарием"]
        result["contours"][env] = {
            "active": sorted(active, key=int), "old": sorted(old, key=int),
            "covered": sorted(covered, key=int), "unassigned": sorted(active - covered, key=int),
            "missing": sorted((numbers | set(reviewed)) - active, key=int),
            "changes": changes, "previous": dict(previous),
        }
        if "reviewed" not in rules:
            result["contours"][env]["snapshots"] = snapshots
    return result


def load_flows(root, catalog, fields):
    path = root / "data/message-flows.json"
    if path.exists():
        rules = json.loads(path.read_bytes())
        catalog["message_flows"] = build_flows(catalog, rules, fields, root / "state/objects")
