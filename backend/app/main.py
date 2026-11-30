import asyncio
import logging
from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from uuid import UUID

from anyio import CancelScope
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import delete, literal, select
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from .database import (
    DATABASE, Assignment, AssignmentClearSnapshot, History, Pagoda, Port, Project, Wire, WireSourceDetail,
    create_database, install_snapshot_schema, is_pagoda_address, now, verify_schema,
)


logger = logging.getLogger(__name__)
DEMO_USER = "demo-supervisor"


class AssignmentUpdate(BaseModel):
    wire_reference_id: Annotated[int, Field(strict=True, gt=0)] | None


class ClearAssignmentsRequest(BaseModel):
    confirmation: str
    operation_id: UUID | None = None


class ClearAssignmentsResult(BaseModel):
    success: bool = True
    pagoda_id: int
    cleared_ports: int


def clear_pagoda(sessions, pagoda_id, request):
    with sessions.begin() as db:
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
        pagoda = require(db, Pagoda, pagoda_id, "Pagoda introuvable")
        if request.confirmation != pagoda.code:
            raise HTTPException(422, "Le code de confirmation doit correspondre exactement à la Pagoda.")
        operation_id = str(request.operation_id) if request.operation_id else None
        if operation_id:
            previous = db.scalar(select(AssignmentClearSnapshot)
                                 .where(AssignmentClearSnapshot.operation_id == operation_id))
            if previous:
                if previous.pagoda_id != pagoda_id:
                    raise HTTPException(409, "Cette demande concerne une autre Pagoda.")
                return len(previous.affected_ports), False

        assignments = db.execute(
            select(Assignment, Port, Wire).select_from(Assignment)
            .join(Port, Port.id == Assignment.port_id)
            .join(Wire, Wire.id == Assignment.wire_reference_id)
            .where(Port.pagoda_id == pagoda_id).order_by(Port.level, Port.position)
        ).all()
        if not assignments:
            return 0, False

        timestamp = now()
        db.add(AssignmentClearSnapshot(
            operation_id=operation_id, pagoda_id=pagoda.id, pagoda_code=pagoda.code,
            project_id=pagoda.project_id, project_code=db.get(Project, pagoda.project_id).code,
            changed_at=timestamp, changed_by=DEMO_USER,
            affected_ports=[{
                "port_id": port.id, "port_code": f"{port.level}{port.position:02}",
                "wire_reference_id": wire.id, "reference": wire.reference,
                "updated_at": assignment.updated_at,
            } for assignment, port, wire in assignments],
        ))
        db.flush()
        db.execute(delete(Assignment).where(Assignment.id.in_(
            [assignment.id for assignment, _, _ in assignments]
        )))
        db.add_all([
            History(port_id=port.id, old_wire_reference_id=wire.id, new_wire_reference_id=None,
                    action="clear", changed_by=DEMO_USER, changed_at=timestamp)
            for _, port, wire in assignments
        ])
    return len(assignments), True


def wire_data(wire, project, detail=None):
    data = {
        "id": wire.id, "reference": wire.reference, "project_id": wire.project_id,
        "project": project, "barcode_value": wire.barcode_value,
        "barcode_type": wire.barcode_type, "family": wire.family, "created_at": wire.created_at,
    }
    fields = ("wire_type", "color_1", "color_2", "length", "storage_type", "address_3level")
    data.update({field: (getattr(detail, field) or None) if detail else None for field in fields})
    data["outside_pagoda"] = not is_pagoda_address(detail.address_3level) if detail else None
    return data


def pagoda_data(pagoda, project):
    return {
        "id": pagoda.id, "code": pagoda.code, "name": pagoda.name,
        "zone": pagoda.zone, "status": pagoda.status, "project": project,
    }


def require(db, model, identifier, message):
    result = db.get(model, identifier)
    if result is None:
        raise HTTPException(404, message)
    return result


def create_app(database=DATABASE):
    database = Path(database)
    engine, sessions = create_database(database)
    subscribers: dict[int, set[asyncio.Queue]] = defaultdict(set)
    has_source_details = False

    def notify(pagoda_id, event):
        for queue in subscribers.get(pagoda_id, ()):
            if queue.full():
                if event["type"] != "assignments.cleared":
                    continue
                queue.get_nowait()
            queue.put_nowait(event)

    def with_wire_details(*columns):
        if not has_source_details:
            return select(*columns, literal(None))
        return select(*columns, WireSourceDetail)

    @asynccontextmanager
    async def lifespan(_app):
        nonlocal has_source_details
        if not database.is_file():
            raise RuntimeError(f"Base SQLite introuvable : {database}. Exécutez python -m app.import_ek0.")
        try:
            has_source_details = verify_schema(engine)
            install_snapshot_schema(engine)
            yield
        finally:
            engine.dispose()

    app = FastAPI(title="PagodaSync", version="1.2.0", lifespan=lifespan)

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/wires")
    def wires(q: str = "", project: str | None = None, wire_type: str | None = None,
              storage_type: str | None = None):
        if (wire_type or storage_type) and not has_source_details:
            return []
        statement = with_wire_details(Wire, Project.code).join(Project).order_by(Wire.reference)
        if has_source_details:
            statement = statement.outerjoin(WireSourceDetail, WireSourceDetail.wire_reference_id == Wire.id)
        if q.strip():
            statement = statement.where(Wire.reference.icontains(q.strip(), autoescape=True))
        if project:
            statement = statement.where(Project.code == project.upper())
        if wire_type:
            statement = statement.where(WireSourceDetail.wire_type == wire_type)
        if storage_type:
            statement = statement.where(WireSourceDetail.storage_type == storage_type)
        with sessions() as db:
            return [wire_data(wire, code, detail) for wire, code, detail in db.execute(statement)]

    @app.get("/api/wires/{id}")
    def wire(id: int):
        with sessions() as db:
            result = require(db, Wire, id, "Référence introuvable")
            detail = db.get(WireSourceDetail, id) if has_source_details else None
            return wire_data(result, db.get(Project, result.project_id).code, detail)

    @app.get("/api/pagodas")
    def pagodas():
        with sessions() as db:
            return [pagoda_data(pagoda, code) for pagoda, code in db.execute(
                select(Pagoda, Project.code).join(Project).order_by(Pagoda.code)
            )]

    @app.get("/api/pagodas/{id}")
    def pagoda(id: int):
        with sessions() as db:
            result = require(db, Pagoda, id, "Pagoda introuvable")
            return pagoda_data(result, db.get(Project, result.project_id).code)

    @app.get("/api/pagodas/{id}/ports")
    def ports(id: int):
        with sessions() as db:
            result = require(db, Pagoda, id, "Pagoda introuvable")
            project = db.get(Project, result.project_id).code
            statement = (with_wire_details(Port, Wire).outerjoin(Assignment, Assignment.port_id == Port.id)
                         .outerjoin(Wire, Wire.id == Assignment.wire_reference_id)
                         .where(Port.pagoda_id == id).order_by(Port.level, Port.position))
            if has_source_details:
                statement = statement.outerjoin(WireSourceDetail, WireSourceDetail.wire_reference_id == Wire.id)
            rows = db.execute(statement)
            return [{
                "id": port.id, "level": port.level, "position": port.position,
                "code": f"{port.level}{port.position:02}", "capacity": port.capacity,
                "wire": wire_data(wire, project, detail) if wire else None,
            } for port, wire, detail in rows]

    @app.put("/api/ports/{id}/assignment")
    async def update_assignment(id: int, update: AssignmentUpdate):
        with sessions.begin() as db:
            db.connection().exec_driver_sql("BEGIN IMMEDIATE")
            port = require(db, Port, id, "Port introuvable")
            pagoda_id = port.pagoda_id
            new_id = update.wire_reference_id
            if new_id is not None:
                wire = require(db, Wire, new_id, "Référence introuvable")
                if wire.project_id != db.get(Pagoda, pagoda_id).project_id:
                    raise HTTPException(422, "Cette référence appartient à un autre projet")
            active = db.scalar(select(Assignment).where(Assignment.port_id == id))
            old_id = active.wire_reference_id if active else None
            if old_id == new_id:
                return {"changed": False}
            timestamp = now()
            if new_id is None:
                db.delete(active)
            elif active:
                active.wire_reference_id = new_id
                active.updated_at = timestamp
            else:
                db.add(Assignment(port_id=id, wire_reference_id=new_id, updated_at=timestamp))
            action = "remove" if new_id is None else "replace" if old_id is not None else "assign"
            db.add(History(port_id=id, old_wire_reference_id=old_id, new_wire_reference_id=new_id,
                           action=action, changed_by=DEMO_USER, changed_at=timestamp))
        notify(pagoda_id, {"type": "assignment.changed", "pagoda_id": pagoda_id, "port_id": id})
        return {"changed": True}

    @app.post("/api/pagodas/{id}/clear-assignments")
    async def clear_assignments(id: int, request: ClearAssignmentsRequest) -> ClearAssignmentsResult:
        try:
            cleared, changed = await run_in_threadpool(clear_pagoda, sessions, id, request)
        except SQLAlchemyError:
            logger.exception("La libération des ports de la Pagoda %s a échoué", id)
            raise HTTPException(503, "La libération n’a pas pu être enregistrée. Réessayez.") from None

        if changed:
            notify(id, {"type": "assignments.cleared", "pagoda_id": id, "cleared_ports": cleared})
        return ClearAssignmentsResult(pagoda_id=id, cleared_ports=cleared)

    @app.get("/api/assignments/history")
    def history(limit: Annotated[int, Query(ge=1, le=200)] = 50):
        with sessions() as db:
            rows = db.execute(
                select(History, Port, Pagoda.code).select_from(History)
                .join(Port, Port.id == History.port_id).join(Pagoda, Pagoda.id == Port.pagoda_id)
                .order_by(History.id.desc()).limit(limit)
            )
            return [{
                "id": change.id, "pagoda": code, "port": f"{port.level}{port.position:02}",
                "old_reference": db.get(Wire, change.old_wire_reference_id).reference
                if change.old_wire_reference_id else None,
                "new_reference": db.get(Wire, change.new_wire_reference_id).reference
                if change.new_wire_reference_id else None,
                "action": change.action, "changed_by": change.changed_by, "changed_at": change.changed_at,
            } for change, port, code in rows]

    @app.websocket("/ws/pagodas/{id}")
    async def websocket(socket: WebSocket, id: int):
        with sessions() as db:
            exists = db.get(Pagoda, id) is not None
        if not exists:
            await socket.close(code=1008)
            return
        await socket.accept()
        queue = asyncio.Queue(maxsize=1)
        subscribers[id].add(queue)

        async def send_updates():
            await socket.send_json({"type": "ready", "pagoda_id": id})
            while True:
                await socket.send_json(await queue.get())

        async def receive_until_closed():
            while True:
                await socket.receive_text()

        tasks = [asyncio.create_task(send_updates()), asyncio.create_task(receive_until_closed())]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        except (WebSocketDisconnect, OSError, asyncio.CancelledError):
            pass
        finally:
            subscribers[id].discard(queue)
            if not subscribers[id]:
                subscribers.pop(id, None)
            for task in tasks:
                task.cancel()
            with CancelScope(shield=True):
                await asyncio.gather(*tasks, return_exceptions=True)

    return app


app = create_app()
