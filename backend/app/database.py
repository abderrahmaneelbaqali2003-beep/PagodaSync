import csv
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint, create_engine, event, select
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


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


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "data" / "wires_test_EK0_10_references.csv"
DATABASE = ROOT / "data" / "pagodasync.sqlite3"


def create_database(path):
    engine = create_engine(f"sqlite:///{path}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")

    return engine, sessionmaker(engine, expire_on_commit=False)


def read_seed(path):
    if not path.is_file():
        raise RuntimeError(f"CSV introuvable. Placez le fichier ici : {path}")
    required = {"reference", "pagoda", "niveau", "port", "barcode_value", "barcode_type"}
    rows = []
    references = set()
    slots = set()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not required.issubset(reader.fieldnames or []):
            raise ValueError(f"Colonnes CSV obligatoires : {', '.join(sorted(required))}")
        for number, row in enumerate(reader, 2):
            fields = {key: (row.get(key) or "").strip() for key in required}
            reference = fields["reference"]
            value = fields["barcode_value"]
            level = fields["niveau"]
            position = fields["port"]
            if (
                fields["pagoda"] != "S03" or level not in {"A", "B", "C"}
                or position not in {str(n) for n in range(1, 8)}
                or not reference or not value or not all(32 <= ord(char) <= 126 for char in value)
                or fields["barcode_type"] != "CODE128"
                or reference in references or (level, position) in slots
            ):
                raise ValueError(f"Données EK0 invalides ou dupliquées, ligne CSV {number}")
            references.add(reference)
            slots.add((level, position))
            rows.append((reference, level, int(position), value))
    if len(rows) != 10:
        raise ValueError("Le CSV EK0 doit contenir exactement 10 références distinctes.")
    return rows


def initialize(engine, sessions, source):
    rows = read_seed(source)
    Base.metadata.create_all(engine)
    with sessions.begin() as db:
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
        if db.scalar(select(Pagoda.id).where(Pagoda.code == "S03")) is not None:
            return
        project = Project(code="EK0", name="EK0")
        db.add(project)
        db.flush()
        pagoda = Pagoda(code="S03", project_id=project.id, zone="P1", name="Pagoda S03", status="PROVISOIRE")
        db.add(pagoda)
        db.flush()
        ports = {
            (level, pos): Port(pagoda_id=pagoda.id, level=level, position=pos)
            for level in ("A", "B", "C") for pos in range(1, 8)
        }
        db.add_all(ports.values())
        for reference, level, position, value in rows:
            wire = Wire(reference=reference, project_id=project.id, barcode_value=value, barcode_type="CODE128")
            db.add(wire)
            db.flush()
            db.add(Assignment(port_id=ports[level, position].id, wire_reference_id=wire.id))

