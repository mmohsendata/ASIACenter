"""Change log and trash (soft-deleted data) endpoints."""
from .. import audit, changes, trash
from ..storage import get_user_store
from ..web.http import Response, router


@router.get("/api/audit", permission="audit.view")
def list_audit(request):
    from urllib.parse import parse_qs, urlsplit
    q = {k: v[0] for k, v in parse_qs(urlsplit(request.handler.path).query).items()}

    def number(name, default, low, high):
        try:
            return max(low, min(high, int(q.get(name, default))))
        except ValueError:
            return default

    page, total = audit.search(
        entity=q.get("entity", ""), user=q.get("user", ""), action=q.get("action", ""),
        query=q.get("q", ""), date_from=q.get("from", ""), date_to=q.get("to", ""),
        limit=number("limit", 100, 1, 500), offset=number("offset", 0, 0, 10**9))
    users = sorted({e.get("user") for e in audit.read_all() if e.get("user")})
    return {"entries": page, "total": total, "users": users}


@router.get("/api/trash", permission="data.view")
def list_trash(request):
    items = trash.list_items()
    store = get_user_store()
    if "users.view" in request.identity[3]:
        for username, user in store["users"].items():
            if user.get("deleted"):
                items.append({"id": f"user:{username}", "entity": "user", "entityId": username,
                              "label": username, "context": None, "deletedAt": user.get("deletedAt"),
                              "deletedBy": user.get("deletedBy"), "restoredAt": None})
        for role in store["roles"]:
            if role.get("deleted"):
                items.append({"id": f"role:{role['id']}", "entity": "role", "entityId": role["id"],
                              "label": role["name"], "context": None, "deletedAt": role.get("deletedAt"),
                              "deletedBy": role.get("deletedBy"), "restoredAt": None})
    return {"items": items}


@router.post("/api/trash/restore", permission="data.view")
def restore(request):
    data = request.json()
    trash_id = str(data.get("id") or "")
    if trash_id.startswith(("user:", "role:")):
        from ..routes.admin import restore_account_item
        restore_account_item(request, trash_id)
        return {"ok": True}
    version = changes.restore_item(request.identity, trash_id, request.client_key())
    return Response({"ok": True, "version": version}, headers={"X-Data-Version": version})
