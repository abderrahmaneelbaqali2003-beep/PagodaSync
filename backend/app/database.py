import os
import re
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import JSON, CheckConstraint, ForeignKey, UniqueConstraint, create_engine, event, inspect
from sqlalchemy.engine import URL
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from sqlalchemy.schema import CreateTable


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class Base(DeclarativeBase):
    pass


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]


class Wire(Base):
    __tablename__ = "wire_references"
    id: Mapped[int] = mapped_column(primary_key=True)
    reference: Mapped[str] = mapped_column(unique=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"))
    barcode_value: Mapped[str]
    barcode_type: Mapped[str] = mapped_column(CheckConstraint("barcode_type = 'CODE128'"))
    family: Mapped[str | None]
    created_at: Mapped[str] = mapped_column(default=now)


class WireSourceDetail(Base):
    __tablename__ = "wire_source_details"
    wire_reference_id: Mapped[int] = mapped_column(ForeignKey("wire_references.id"), primary_key=True)
    wire_type: Mapped[str | None]
    color_1: Mapped[str | None]
    color_2: Mapped[str | None]
    length: Mapped[str | None]
    storage_type: Mapped[str | None]
    address_3level: Mapped[str | None]


class Pagoda(Base):
    __tablename__ = "pagodas"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(unique=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"))
    zone: Mapped[str]
    name: Mapped[str]
    status: Mapped[str]


class Port(Base):
    __tablename__ = "ports"
    __table_args__ = (UniqueConstraint("pagoda_id", "level", "position"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    pagoda_id: Mapped[int] = mapped_column(ForeignKey("pagodas.id"))
    level: Mapped[str] = mapped_column(CheckConstraint("level IN ('A','B','C')"))
    position: Mapped[int] = mapped_column(CheckConstraint("position BETWEEN 1 AND 7"))
    capacity: Mapped[int] = mapped_column(CheckConstraint("capacity BETWEEN 1 AND 4"), default=4)


class Assignment(Base):
    __tablename__ = "assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    port_id: Mapped[int] = mapped_column(ForeignKey("ports.id"), unique=True)
    wire_reference_id: Mapped[int] = mapped_column(ForeignKey("wire_references.id"))
    updated_at: Mapped[str] = mapped_column(default=now)


class History(Base):
    __tablename__ = "assignment_history"
    id: Mapped[int] = mapped_column(primary_key=True)
    port_id: Mapped[int] = mapped_column(ForeignKey("ports.id"))
    old_wire_reference_id: Mapped[int | None] = mapped_column(ForeignKey("wire_references.id"))
    new_wire_reference_id: Mapped[int | None] = mapped_column(ForeignKey("wire_references.id"))
    action: Mapped[str]
    changed_by: Mapped[str]
    changed_at: Mapped[str] = mapped_column(default=now)


class AssignmentClearSnapshot(Base):
    __tablename__ = "assignment_clear_snapshots"
    id: Mapped[int] = mapped_column(primary_key=True)
    operation_id: Mapped[str | None] = mapped_column(unique=True)
    pagoda_id: Mapped[int] = mapped_column(ForeignKey("pagodas.id"))
    pagoda_code: Mapped[str]
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"))
    project_code: Mapped[str]
    affected_ports: Mapped[list[dict]] = mapped_column(JSON)
    changed_at: Mapped[str]
    changed_by: Mapped[str]


ARCHIVE_TABLES = tuple(table for table in Base.metadata.sorted_tables
                       if table is not AssignmentClearSnapshot.__table__)


ROOT = Path(__file__).resolve().parents[2]
LEGACY_DATABASE = ROOT / "data" / "pagodasync.sqlite3"
DEFAULT_DATABASE = ROOT / "data" / "pagodasync_EK0_229.sqlite3"
DATABASE = Path(os.environ.get("PAGODASYNC_DATABASE", DEFAULT_DATABASE)).resolve()


def is_pagoda_address(address):
    return bool(address and re.fullmatch(r"EK0-S0[1-7][ABC]0[1-7]", address))


def create_database(path):
    engine = create_engine(URL.create("sqlite", database=str(path)), connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")

    return engine, sessionmaker(engine, expire_on_commit=False)


def verify_schema(engine):
    tables = set(inspect(engine).get_table_names())
    required = {table.name for table in ARCHIVE_TABLES} - {WireSourceDetail.__tablename__}
    if missing := required - tables:
        raise RuntimeError(f"Schéma PagodaSync incomplet : {', '.join(sorted(missing))}")
    return WireSourceDetail.__tablename__ in tables


def install_snapshot_schema(engine):
    with engine.begin() as connection:
        connection.execute(CreateTable(AssignmentClearSnapshot.__table__, if_not_exists=True))
