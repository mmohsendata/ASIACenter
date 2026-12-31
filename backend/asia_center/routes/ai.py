"""AI insights: the browser calls the user's chosen provider directly with the user's own API key
(the key never reaches this server). This endpoint only records that an export happened."""
from .. import audit
from ..web.http import HttpError, router

PROVIDERS = {"anthropic", "openai", "azure-openai", "gemini"}
SCOPES = {"aggregated", "with-names"}


@router.post("/api/ai/log", permission="ai.use")
def log_ai_use(request):
    data = request.json()
    provider, scope = str(data.get("provider", "")), str(data.get("scope", ""))
    if provider not in PROVIDERS or scope not in SCOPES:
        raise HttpError(400, "invalid request")
    model = str(data.get("model", ""))[:80]
    size = data.get("payloadChars")
    detail = [{"field": "scope", "from": None, "to": scope},
              {"field": "model", "from": None, "to": model},
              {"field": "payloadChars", "from": None, "to": size if isinstance(size, int) else None}]
    audit.record(request.identity[1], [{
        "action": "query", "entity": "ai", "entityId": provider, "label": provider,
        "context": "بيانات مع أسماء" if scope == "with-names" else "ملخص إحصائي", "changes": detail,
    }], "ai", request.client_key())
    return {"ok": True}
