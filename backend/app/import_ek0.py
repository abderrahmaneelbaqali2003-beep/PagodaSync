"""Validate and install the private EK0 laboratory snapshot."""
import argparse
import csv
import os
import re
import sqlite3
import tempfile
import zipfile
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import CheckConstraint, UniqueConstraint

from .database import Base, DEFAULT_DATABASE, LEGACY_DATABASE, ROOT, is_pagoda_address

SOURCE_DB = "pagodasync_EK0_229.sqlite3"
CATALOGUE = "ek0_229_references_codes_barres.csv"
ASSIGNED = "ek0_135_affectations_pagodas_provisoires.csv"
OUTSIDE = "ek0_94_emplacements_hors_pagodas.csv"
ALTERNATIVES = "ek0_7_adresses_alternatives_a_valider.csv"
MATRIX = "ek0_matrice_source_toutes_colonnes.csv"
SOURCE_FILES = (SOURCE_DB, CATALOGUE, ASSIGNED, OUTSIDE, ALTERNATIVES, MATRIX)
DEFAULT_SOURCE = ROOT.parent / "pagodasync_import_private"
PAGODAS = {f"S{number:02}" for number in range(1, 8)}


def open_readonly(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def check_integrity(db):
    check(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "Intégrité SQLite invalide")
    check(not db.execute("PRAGMA foreign_key_check").fetchone(), "Clés étrangères SQLite invalides")


def validate_schema(db):
    for table in Base.metadata.sorted_tables:
        columns = db.execute("SELECT name, pk FROM pragma_table_info(?)", (table.name,)).fetchall()
        check(set(table.columns.keys()) <= {name for name, _ in columns},
              f"Colonnes SQLite manquantes : {table.name}")
        check({name for name, pk in columns if pk} == set(table.primary_key.columns.keys()),
              f"Clé primaire SQLite différente : {table.name}")
        foreign_keys = db.execute('SELECT "from", "table", "to" FROM pragma_foreign_key_list(?)',
                                  (table.name,)).fetchall()
        expected_keys = {(key.parent.name, key.column.table.name, key.column.name) for key in table.foreign_keys}
        check(set(foreign_keys) == expected_keys, f"Clés étrangères SQLite différentes : {table.name}")
        indexes = db.execute('SELECT name FROM pragma_index_list(?) WHERE "unique"=1 AND partial=0',
                             (table.name,)).fetchall()
        unique_columns = {
            tuple(name for (name,) in db.execute("SELECT name FROM pragma_index_info(?) ORDER BY seqno", (index,)))
            for (index,) in indexes
        }
        (definition,) = db.execute("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?",
                                   (table.name,)).fetchone()
        schema = re.sub(r"\s+", "", definition).upper()
        for constraint in table.constraints:
            if isinstance(constraint, UniqueConstraint):
                check(tuple(constraint.columns.keys()) in unique_columns, f"Contrainte UNIQUE absente : {table.name}")
            if isinstance(constraint, CheckConstraint):
                expression = re.sub(r"\s+", "", str(constraint.sqltext)).upper()
                check(f"CHECK({expression})" in schema, f"Contrainte CHECK absente : {table.name}")
        for column in table.columns:
            for constraint in column.constraints:
                if isinstance(constraint, CheckConstraint):
                    expression = re.sub(r"\s+", "", str(constraint.sqltext)).upper()
                    check(f"CHECK({expression})" in schema, f"Contrainte CHECK absente : {table.name}.{column.name}")


def read_csv(path, key, size):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = list(csv.DictReader(stream))
    indexed = {row[key]: row for row in rows}
    check(len(rows) == len(indexed) == size and all(indexed), f"Effectif ou doublon inattendu : {path.name}")
    return indexed


def unpack(archive, directory):
    with zipfile.ZipFile(archive) as zipped:
        check(zipped.testzip() is None, "Archive ZIP corrompue")
        for name in SOURCE_FILES:
            entry = "data/" + name
            check(zipped.namelist().count(entry) == 1, f"Fichier absent ou en double : {entry}")
            (directory / name).write_bytes(zipped.read(entry))


def validate_source(directory):
    for name in SOURCE_FILES:
        check((directory / name).is_file(), f"Fichier source absent : {directory / name}")
    catalogue = read_csv(directory / CATALOGUE, "reference", 229)
    assigned = read_csv(directory / ASSIGNED, "reference", 135)
    outside = read_csv(directory / OUTSIDE, "reference", 94)
    alternate = read_csv(directory / ALTERNATIVES, "reference", 7)
    matrix = read_csv(directory / MATRIX, "SNumbers P1", 229)
    check(set(catalogue) == set(matrix), "Références différentes entre catalogue et matrice")
    check(set(catalogue) == set(assigned) | set(outside) and not (set(assigned) & set(outside)),
          "Répartition des emplacements invalide")
    check(set(alternate) == {ref for ref, row in catalogue.items() if row["alternate_address"]},
          "Liste des adresses alternatives incohérente")
    check(all(row["alternate_address"] == catalogue[ref]["alternate_address"]
              and row["address_3level"] == catalogue[ref]["new_address_3level"] for ref, row in alternate.items()),
          "Valeurs d’adresses alternatives incohérentes")
    csv_slots = set()
    for ref, row in catalogue.items():
        address = row["new_address_3level"]
        check(row["project"] == "EK0" and row["barcode_type"] == "CODE128"
              and row["barcode_value"] == ref and ref.isascii() and ref.isprintable(),
              "Projet ou code-barres de démonstration invalide")
        check(address == matrix[ref]["New Adresse  3 Level"], "Adresse différente de la matrice source")
        check(is_pagoda_address(address) == (ref in assigned), "Classement d’une adresse incohérent")
        if ref in assigned:
            slot = assigned[ref]
            check(address == slot["address_3level"] ==
                  f'EK0-{slot["proposed_pagoda"]}{slot["level"]}{int(slot["port"]):02}',
                  "Port provisoire différent du catalogue")
            csv_slots.add((slot["proposed_pagoda"], slot["level"], int(slot["port"]), ref, address))
        else:
            check(address == outside[ref]["address_3level"], "Adresse hors Pagoda incohérente")

    source = directory / SOURCE_DB
    with closing(open_readonly(source)) as db:
        check_integrity(db)
        validate_schema(db)
        check(db.execute("SELECT code FROM projects").fetchall() == [("EK0",)], "Projet SQLite inattendu")
        pagodas = db.execute("SELECT pagodas.code, zone, status FROM pagodas JOIN projects ON projects.id=pagodas.project_id"
                            " WHERE projects.code='EK0'").fetchall()
        check(set(pagodas) == {(code, "P1", "PROVISOIRE") for code in PAGODAS}, "Pagodas SQLite inattendues")
        ports = db.execute("SELECT pagodas.code, level, position, capacity FROM ports JOIN pagodas ON pagodas.id=pagoda_id").fetchall()
        check(len(ports) == 147 and set(ports) == {(code, level, pos, 4) for code in PAGODAS
                                                   for level in "ABC" for pos in range(1, 8)}, "Grille SQLite invalide")
        wires = db.execute("""SELECT reference, barcode_value, barcode_type, projects.code, address_3level,
                                   alternate_address, wire_type, storage_type, color_1, color_2, length
                            FROM wire_references JOIN projects ON projects.id=project_id
                            JOIN wire_source_details AS details ON details.wire_reference_id=wire_references.id""").fetchall()
        check(db.execute("SELECT count(*) FROM wire_references").fetchone() == (229,) and len(wires) == 229,
              "Catalogue SQLite incomplet")
        expected = {(ref, *(row[key] or None for key in (
            "barcode_value", "barcode_type", "project", "new_address_3level", "alternate_address",
            "wire_type", "storage_type", "color_1", "color_2", "length"
        ))) for ref, row in catalogue.items()}
        check({tuple(value or None for value in row) for row in wires} == expected,
              "Catalogue SQLite différent du CSV")
        slots = db.execute("""SELECT pagodas.code, ports.level, ports.position, reference, validation.address_3level
                            FROM assignments JOIN ports ON ports.id=assignments.port_id
                            JOIN pagodas ON pagodas.id=ports.pagoda_id
                            JOIN wire_references ON wire_references.id=assignments.wire_reference_id
                            JOIN candidate_location_validation AS validation ON validation.port_id=ports.id
                            WHERE validation.status='PROVISOIRE_A_VALIDER_IE'""").fetchall()
        check(db.execute("SELECT count(*) FROM assignments").fetchone() == (135,) and len(slots) == 135
              and set(slots) == csv_slots, "Affectations SQLite différentes du CSV")
        check(db.execute("SELECT count(*) FROM assignment_history").fetchone() == (0,),
              "La base source contient déjà un historique")
    return source


def copy_database(source, target):
    """Publish a validated SQLite backup without replacing a destination."""
    if target.exists():
        raise FileExistsError(f"Base déjà présente : {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as staging:
        staged = Path(staging) / "snapshot.sqlite3"
        with closing(open_readonly(source)) as origin, closing(sqlite3.connect(staged)) as destination:
            origin.backup(destination)
            check_integrity(destination)
        os.link(staged, target)


def backup_legacy(legacy, directory):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    backup = directory / f"pagodasync-avant-v1.2-{stamp}.sqlite3"
    copy_database(legacy, backup)
    return backup


def install(source, target, legacy):
    if target.exists() or target.resolve() == legacy.resolve():
        raise FileExistsError(f"Destination existante ou réservée à la V1 : {target}")
    if source.is_file():
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            unpack(source, directory)
            return install_directory(directory, target, legacy)
    if not source.is_dir():
        raise FileNotFoundError(f"Dossier privé absent : {source}. Indiquez l’archive ZIP avec --source.")
    return install_directory(source / "data", target, legacy)


def install_directory(directory, target, legacy):
    database = validate_source(directory)
    backup = backup_legacy(legacy, legacy.parent / "backups") if legacy.is_file() else None
    copy_database(database, target)
    return backup


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="Archive ZIP ou dossier privé extrait")
    parser.add_argument("--target", type=Path, default=DEFAULT_DATABASE)
    args = parser.parse_args()
    try:
        backup = install(args.source, args.target, LEGACY_DATABASE)
    except (OSError, ValueError, KeyError, sqlite3.Error, zipfile.BadZipFile) as error:
        parser.exit(1, f"Import arrêté : {error}\n")
    if backup:
        print(f"Sauvegarde V1 : {backup}")
    print(f"Base EK0 installée : {args.target} (229 références, 7 Pagodas, 147 ports)")


if __name__ == "__main__":
    main()
