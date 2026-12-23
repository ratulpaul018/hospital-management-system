"""Knowledge management: upload, approve, version, expire, and test what the assistant can find."""
import io
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from .. import llm, rag
from ..audit import audit
from ..auth import DB, User, require
from ..db import one, rows

r = APIRouter(prefix="/api/knowledge")
EDIT = require("admin", "nurse", "doctor")


@r.get("")
def documents(user: User = Depends(require("admin", "nurse", "doctor", "receptionist", "auditor")), conn=DB):
    docs = rows(conn, """select d.id, d.group_id, d.version, d.collection, d.title, d.source_name, d.status, d.expires_at, d.created_at, d.approved_at, d.content,
        coalesce(c.full_name,'') as owner, coalesce(a.full_name,'') as approver, d.expires_at < current_date as expired,
        (select count(*) from kb_chunks k where k.document_id = d.id) as chunks, exists (select 1 from kb_chunks k where k.document_id = d.id and k.embedding is not null) as embedded
        from kb_documents d left join users c on c.id = d.created_by left join users a on a.id = d.approved_by
        where d.status <> 'archived' and d.collection::text = any(%s) order by (d.status = 'pending') desc, d.title, d.version desc""", rag.ACCESS[user.role])
    return {"documents": docs, "embedding_model": llm.embed_model(), "ai_provider": llm.provider()}


@r.post("", status_code=201)
async def add(title: str = Form(min_length=3, max_length=200), collection: Literal["clinic_info", "clinical_approved", "internal"] = Form(),
              content: str = Form("", max_length=200_000), expires_at: date | None = Form(None), replaces: str = Form(""),
              file: UploadFile | None = File(None), user: User = Depends(EDIT), conn=DB):
    source = "typed"
    if file and file.filename:
        data = await file.read(10 * 1024 * 1024 + 1)
        if len(data) > 10 * 1024 * 1024:
            raise HTTPException(413, "The file is larger than 10 MB.")
        source = file.filename[:150]
        if data.startswith(b"%PDF-"):
            try:
                content = "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(data)).pages)
            except (PyPdfError, ValueError):
                raise HTTPException(422, "This PDF could not be read.")
        else:
            try:
                content = data.decode("utf-8-sig")
            except UnicodeDecodeError:
                raise HTTPException(415, "Upload a PDF, .txt or .md file.")
    content = content.replace("\x00", "").strip()
    if len(content) < 20:
        raise HTTPException(422, "No readable text was found. Scanned PDFs need typed text.")
    group, version = None, 1
    if replaces:
        old = one(conn, "select group_id, collection from kb_documents where id::text = %s", replaces)
        if not old:
            raise HTTPException(404, "The document to replace was not found")
        group, collection = old["group_id"], old["collection"]
        version = one(conn, "select max(version) + 1 as v from kb_documents where group_id = %s", group)["v"]
    d = one(conn, """insert into kb_documents (group_id, version, collection, title, source_name, content, expires_at, created_by)
        values (coalesce(%s::uuid, gen_random_uuid()),%s,%s,%s,%s,%s,%s,%s) returning id""", group, version, collection, title, source, content, expires_at, user.id)
    audit(conn, user, "knowledge.submitted", "kb_document", d["id"], version=version)
    return d


@r.post("/{doc_id}/approve")
def approve(doc_id: str, user: User = Depends(require("admin", "doctor")), conn=DB):
    d = one(conn, "select * from kb_documents where id::text = %s for update", doc_id)
    if not d or d["status"] != "pending":
        raise HTTPException(409, "This document is not waiting for approval.")
    if str(d["created_by"]) == user.id:
        raise HTTPException(403, "Someone other than the author must approve a document.")
    if d["collection"] == "clinical_approved" and user.role != "doctor":
        raise HTTPException(403, "Clinical documents must be approved by a doctor.")
    conn.execute("update kb_documents set status = 'archived' where group_id = %s and status = 'approved'", (d["group_id"],))
    conn.execute("update kb_documents set status = 'approved', approved_by = %s, approved_at = now() where id = %s", (user.id, d["id"]))
    embedded = rag.index_document(conn, d["id"], d["title"], d["content"])
    audit(conn, user, "knowledge.approved", "kb_document", d["id"], embedded=embedded)
    return {"embedded": embedded}


@r.post("/{doc_id}/archive")
def archive(doc_id: str, user: User = Depends(require("admin", "doctor")), conn=DB):
    conn.execute("update kb_documents set status = 'archived' where id::text = %s", (doc_id,))
    audit(conn, user, "knowledge.archived", "kb_document", doc_id)
    return {"ok": True}


@r.post("/reindex")
def reindex(user: User = Depends(require("admin")), conn=DB):
    """Needed after changing the embedding provider."""
    docs = rows(conn, "select id, title, content from kb_documents where status = 'approved'")
    n = sum(rag.index_document(conn, d["id"], d["title"], d["content"]) for d in docs)
    audit(conn, user, "knowledge.reindexed", "kb_document", None, documents=len(docs), embedded=n)
    return {"documents": len(docs), "embedded": n}


class Query(BaseModel):
    text: str = Field(min_length=2, max_length=500)
    audience: Literal["patient", "staff"] = "patient"


@r.post("/test")
def test(b: Query, user: User = Depends(require("admin", "nurse", "doctor", "receptionist")), conn=DB):
    role = "patient" if b.audience == "patient" else user.role
    return [{"text": n.node.text, "score": round(n.score, 4), **n.node.metadata} for n in rag.ApprovedKnowledgeRetriever(conn, role).retrieve(b.text)]
