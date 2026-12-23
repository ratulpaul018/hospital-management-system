import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from psycopg import errors

from .config import settings
from .routers import admin, appointments, clinical, comms, knowledge, me, patients, public

logging.basicConfig(level=logging.INFO)
dev = settings().app_env != "production"
app = FastAPI(title="HealthCare AI API", version="1.0.0", docs_url="/api/docs" if dev else None, redoc_url=None,
              openapi_url="/api/openapi.json" if dev else None)


@app.middleware("http")
async def headers(request: Request, call_next):
    res = await call_next(request)
    res.headers.setdefault("Cache-Control", "no-store")
    res.headers["X-Content-Type-Options"] = "nosniff"
    return res


@app.exception_handler(errors.DataError)
@app.exception_handler(errors.ForeignKeyViolation)
def bad_value(request: Request, ex: Exception):
    return JSONResponse({"detail": "One of the values is not valid."}, 422)


for router in (public.r, me.r, appointments.r, patients.r, clinical.r, comms.r, knowledge.r, admin.r, admin.hook, admin.cloud):
    app.include_router(router)
