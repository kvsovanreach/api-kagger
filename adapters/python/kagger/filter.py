"""Remove from an OpenAPI document what an audience may not see.

    from kagger.filter import filter_spec

    visible = filter_spec(document, roles=["support"])

Operations marked ``x-internal: true`` (unless ``show_internal``) and
operations whose ``x-kagger-roles`` share no role with ``roles`` are taken
out (either marker may be written on the operation or on its whole path, and
operations inside callbacks are treated the same), together with every component (schema, parameter, response…) and tag
that only those operations used. The input is not modified.
``x-kagger-roles`` and ``x-internal`` are stripped from what remains, so role
names do not leak and the page shows all of it.

This is the same filter as ``filterSpec`` in the Node adapter and
``kagger filter`` on the command line; the three are tested against one set
of cases.
"""

import copy
import re
from typing import Any, Dict, Iterable, List, Optional, Set
from urllib.parse import unquote

__all__ = ["filter_spec"]

_METHODS = ("get", "put", "post", "delete", "options", "head", "patch", "trace")
_REF = re.compile(r"^#/(components/[^/]+|definitions|parameters|responses)/([^/]+)")


def _visible(operation: Any, item: Any, roles: List[str], show_internal: bool) -> bool:
    """Whether an audience may see an operation.

    The markers may be written on the operation or on the path item it belongs to, exactly as the
    page reads them: ``x-internal`` on either hides it, and the operation's own
    ``x-kagger-roles`` take precedence over the path item's.
    """
    if not isinstance(operation, dict):
        return True
    on_item = item if isinstance(item, dict) else {}
    if (operation.get("x-internal") is True or on_item.get("x-internal") is True) and not show_internal:
        return False
    wanted = operation.get("x-kagger-roles")
    if not isinstance(wanted, list):
        wanted = on_item.get("x-kagger-roles")
    if not isinstance(wanted, list) or not wanted:
        return True
    return any(role in roles for role in wanted)


def _references(node: Any, found: Optional[List[str]] = None) -> List[str]:
    """Every ``#/components/<type>/<name>`` reference under ``node``, as "type/name", in the order met."""
    if found is None:
        found = []
    if isinstance(node, list):
        for child in node:
            _references(child, found)
    elif isinstance(node, dict):
        for key, value in node.items():
            if key == "$ref" and isinstance(value, str):
                match = _REF.match(value)
                if match:
                    name = unquote(match.group(2)).replace("~1", "/").replace("~0", "~")
                    identifier = f"{match.group(1)}/{name}"
                    if identifier not in found:
                        found.append(identifier)
            elif key == "mapping" and isinstance(value, dict):
                # Discriminator mappings reference schemas by plain strings.
                for target in value.values():
                    _references({"$ref": target}, found)
            else:
                _references(value, found)
    return found


def filter_spec(document: Any, roles: Optional[Iterable[str]] = None, show_internal: bool = False) -> Any:
    """Return a copy of ``document`` without what this audience may not see."""
    if not isinstance(document, dict):
        return document
    allowed = list(roles or [])
    doc = copy.deepcopy(document)
    removed: List[Any] = []
    kept_tags: Set[Any] = set()
    removed_tags: Set[Any] = set()

    def prune(items: Any) -> None:
        """Filter a map of path items in place: ``paths``, ``webhooks``, or the body of a callback."""
        if not isinstance(items, dict):
            return
        for path in list(items):
            item = items[path]
            if not isinstance(item, dict):
                continue
            before = len(removed)
            for method in _METHODS:
                operation = item.get(method)
                if not operation:
                    continue
                tags = (operation.get("tags") or []) if isinstance(operation, dict) else []
                if _visible(operation, item, allowed, show_internal):
                    kept_tags.update(tags)
                    if isinstance(operation, dict):
                        # The decision has been made here, so the page is not asked to make it again.
                        operation.pop("x-kagger-roles", None)
                        operation.pop("x-internal", None)
                        # Callbacks describe requests the API makes; an internal one is withheld like any other.
                        callbacks = operation.get("callbacks")
                        if isinstance(callbacks, dict):
                            for name in list(callbacks):
                                callback = callbacks[name]
                                if not isinstance(callback, dict) or callback.get("$ref"):
                                    continue
                                had = len(callback)
                                prune(callback)
                                if had and not callback:
                                    del callbacks[name]
                            if not callbacks:
                                del operation["callbacks"]
                else:
                    removed.append(operation)
                    removed_tags.update(tags)
                    del item[method]
            item.pop("x-kagger-roles", None)
            item.pop("x-internal", None)
            # A path with no operations left says nothing, and its name alone may say too much.
            if len(removed) > before and not any(item.get(method) for method in _METHODS) and not item.get("$ref"):
                # What the path item itself referenced (shared parameters) goes with it.
                removed.append(item)
                del items[path]

    for group in ("paths", "webhooks"):
        prune(doc.get(group))
    if not removed:
        return doc

    def only_removed(tag: Any) -> bool:
        return tag in removed_tags and tag not in kept_tags

    if isinstance(doc.get("tags"), list):
        doc["tags"] = [tag for tag in doc["tags"] if not only_removed(tag.get("name") if isinstance(tag, dict) else None)]
    for group in doc.get("x-tagGroups") or []:
        if isinstance(group, dict) and isinstance(group.get("tags"), list):
            group["tags"] = [tag for tag in group["tags"] if not only_removed(tag)]

    stores: Dict[str, Any] = {}
    components = doc.get("components")
    if isinstance(components, dict):
        for kind, store in components.items():
            stores[f"components/{kind}"] = store
    for legacy in ("definitions", "parameters", "responses"):
        if isinstance(doc.get(legacy), dict):
            stores[legacy] = doc[legacy]

    def lookup(identifier: str) -> Any:
        for kind, store in stores.items():
            if identifier.startswith(kind + "/"):
                return store.get(identifier[len(kind) + 1 :]) if isinstance(store, dict) else None
        return None

    def closure(start: List[str]) -> Set[str]:
        """Follow references through the components: a schema used only by a removed schema goes too."""
        seen = list(start)
        index = 0
        while index < len(seen):
            for found in _references(lookup(seen[index])):
                if found not in seen:
                    seen.append(found)
            index += 1
        return set(seen)

    suspect = closure(_references(removed))
    rest = {key: value for key, value in doc.items() if key not in ("components", "definitions", "parameters", "responses")}
    reachable = closure(_references(rest))
    # Anything nobody referenced before stays: only what the removed operations brought in is dropped.
    for kind, store in stores.items():
        if not isinstance(store, dict) or kind == "components/securitySchemes":
            continue
        for name in list(store):
            identifier = f"{kind}/{name}"
            if identifier in suspect and identifier not in reachable:
                del store[name]
        if kind.startswith("components/") and not store:
            del doc["components"][kind[len("components/") :]]
    return doc
