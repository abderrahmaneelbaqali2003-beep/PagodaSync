import sqlite3
from contextlib import ExitStack, closing
import pytest
from fastapi.testclient import TestClient

from app.import_ek0 import DEFAULT_SOURCE, check_integrity, copy_database, install, open_readonly
from app.main import create_app


@pytest.fixture(scope="session")
def snapshot(tmp_path_factory):
    if not DEFAULT_SOURCE.is_dir():
        pytest.skip("Le dossier privé EK0 est nécessaire aux tests d’intégration.")
    directory = tmp_path_factory.mktemp("ek0")
    target = directory / "seed.sqlite3"
    assert install(DEFAULT_SOURCE, target, directory / "legacy.sqlite3") is None
    return target


@pytest.fixture
def database(tmp_path, snapshot):
    target = tmp_path / "test.sqlite3"
    copy_database(snapshot, target)
    return target


@pytest.fixture
def client(database):
    with TestClient(create_app(database)) as test:
        yield test


def pagoda_ports(client, pagoda):
    return client.get(f"/api/pagodas/{pagoda['id']}/ports").json()


def assign(client, port, wire_id):
    return client.put(f"/api/ports/{port['id']}/assignment", json={"wire_reference_id": wire_id})


def test_full_inventory(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    wires = client.get("/api/wires").json()
    pagodas = client.get("/api/pagodas").json()
    assert len(wires) == len({wire["reference"] for wire in wires}) == 229
    assert len({wire["barcode_value"] for wire in wires}) == 229
    assert all(wire["reference"] == wire["barcode_value"] and wire["barcode_type"] == "CODE128" for wire in wires)
    outside = {wire["id"] for wire in wires if wire["outside_pagoda"]}
    assert len(outside) == 94
    assert [pagoda["code"] for pagoda in pagodas] == [f"S{i:02}" for i in range(1, 8)]
    ports = []
    expected = [f"{level}{position:02}" for level in "ABC" for position in range(1, 8)]
    for pagoda in pagodas:
        assert (pagoda["project"], pagoda["zone"], pagoda["status"]) == ("EK0", "P1", "PROVISOIRE")
        assert client.get(f"/api/pagodas/{pagoda['id']}").json() == pagoda
        group = pagoda_ports(client, pagoda)
        assert [port["code"] for port in group] == expected
        assert all(port["capacity"] == 4 for port in group)
        for port in group:
            if port["wire"]:
                assert port["wire"]["address_3level"] == f"EK0-{pagoda['code']}{port['code']}"
        ports.extend(group)
    assert len(ports) == len({port["id"] for port in ports}) == 147
    occupied = [port["wire"]["id"] for port in ports if port["wire"]]
    assert len(occupied) == 135 and not outside.intersection(occupied)
    assert sum(port["wire"] is None for port in ports) == 12


def test_search_filter_and_wire_detail(client):
    wire, = client.get("/api/wires", params={"q": "s007876020", "project": "ek0"}).json()
    assert wire["reference"] == wire["barcode_value"] == "S007876020"
    assert wire["address_3level"] == "EK0-S02B01"
    assert (wire["color_1"], wire["color_2"], wire["wire_type"], wire["storage_type"]) == (
        "G", "Y", "Single Wire", "Crochit")
    assert wire["family"] is None
    assert client.get(f"/api/wires/{wire['id']}").json() == wire
    assert client.get("/api/wires/99999").status_code == 404
    assert client.get("/api/wires", params={"q": "%"}).json() == []
    filtered = client.get("/api/wires", params={"wire_type": "Single Wire", "storage_type": "Box"}).json()
    assert filtered and all(item["wire_type"] == "Single Wire" and item["storage_type"] == "Box" for item in filtered)


def test_imported_constraints(database):
    with closing(sqlite3.connect(database)) as db:
        check_integrity(db)
        db.execute("PRAGMA foreign_keys=ON")
        with pytest.raises(sqlite3.IntegrityError, match="UNIQUE"):
            db.execute("INSERT INTO assignments(port_id,wire_reference_id,updated_at) "
                       "SELECT port_id,wire_reference_id,updated_at FROM assignments LIMIT 1")
        with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
            db.execute("UPDATE assignments SET wire_reference_id=99999 WHERE id=(SELECT min(id) FROM assignments)")
        with pytest.raises(sqlite3.IntegrityError, match="CHECK"):
            db.execute("UPDATE ports SET capacity=5 WHERE id=(SELECT min(id) FROM ports)")
        assert db.execute("SELECT count(*) FROM wire_source_details").fetchone() == (229,)
        assert db.execute("SELECT count(*) FROM candidate_location_validation").fetchone() == (135,)
        assert db.execute("SELECT count(*) FROM wire_source_details WHERE alternate_address IS NOT NULL "
                          "AND alternate_address != ''").fetchone() == (7,)


def test_replace_and_history(client):
    pagoda = client.get("/api/pagodas").json()[3]
    first, second = [port for port in pagoda_ports(client, pagoda) if port["wire"]][:2]
    new_wire = second["wire"]
    assert assign(client, first, new_wire["id"]).json() == {"changed": True}
    assert assign(client, first, new_wire["id"]).json() == {"changed": False}
    result = {port["id"]: port["wire"] for port in pagoda_ports(client, pagoda)}
    assert result[first["id"]] == result[second["id"]] == new_wire
    change, = client.get("/api/assignments/history").json()
    assert (change["pagoda"], change["port"]) == ("S04", first["code"])
    assert change["old_reference"] == first["wire"]["reference"]
    assert change["new_reference"] == new_wire["reference"]
    assert change["action"] == "replace"
    assert change["changed_by"] == "demo-supervisor"


def test_reject_unknown_ids(client):
    pagoda = client.get("/api/pagodas").json()[0]
    first = pagoda_ports(client, pagoda)[0]
    assert assign(client, {"id": 9999}, None).status_code == 404
    assert assign(client, first, 9999).status_code == 404
    assert assign(client, first, True).status_code == 422
    assert client.get("/api/assignments/history").json() == []


def test_restart_preserves_changes_without_source(database):
    with TestClient(create_app(database)) as client:
        pagoda = client.get("/api/pagodas").json()[2]
        port = next(item for item in pagoda_ports(client, pagoda) if item["wire"])
        assert assign(client, port, None).status_code == 200
    with TestClient(create_app(database)) as client:
        updated = next(item for item in pagoda_ports(client, pagoda) if item["id"] == port["id"])
        assert updated["wire"] is None
        assert len(client.get("/api/wires").json()) == 229
        assert len(client.get("/api/assignments/history").json()) == 1


def test_websocket_isolation_for_all_pagodas(client):
    pagodas = client.get("/api/pagodas").json()
    with ExitStack() as stack:
        sockets = [stack.enter_context(client.websocket_connect(f"/ws/pagodas/{item['id']}")) for item in pagodas]
        snapshots = [pagoda_ports(client, pagoda) for pagoda in pagodas]
        for socket, pagoda in zip(sockets, pagodas, strict=True):
            assert socket.receive_json() == {"type": "ready", "pagoda_id": pagoda["id"]}
        for index, (pagoda, socket) in enumerate(zip(pagodas, sockets, strict=True)):
            port = next(item for item in snapshots[index] if item["wire"])
            assert assign(client, port, None).status_code == 200
            assert socket.receive_json() == {"type": "assignment.changed", "pagoda_id": pagoda["id"], "port_id": port["id"]}
            following = (index + 1) % len(pagodas)
            if following:
                assert pagoda_ports(client, pagodas[following]) == snapshots[following]
        first_port = next(item for item in snapshots[0] if item["wire"])
        assert assign(client, first_port, first_port["wire"]["id"]).status_code == 200
        assert sockets[0].receive_json() == {
            "type": "assignment.changed", "pagoda_id": pagodas[0]["id"], "port_id": first_port["id"],
        }


def test_upgrade_keeps_legacy_and_backup_and_rejects_reinstall(database, tmp_path):
    with closing(sqlite3.connect(database)) as db:
        db.execute("DROP TABLE wire_source_details")
        db.commit()
    with TestClient(create_app(database)) as client:
        pagoda = client.get("/api/pagodas").json()[0]
        port = next(item for item in pagoda_ports(client, pagoda) if item["wire"])
        assert port["wire"]["outside_pagoda"] is None
        assert assign(client, port, None).status_code == 200
    before = database.read_bytes()
    upgraded = tmp_path / "new.sqlite3"
    backup = install(DEFAULT_SOURCE, upgraded, database)
    assert database.read_bytes() == before and backup.is_file()
    with closing(open_readonly(backup)) as db:
        assert db.execute("SELECT count(*) FROM assignment_history").fetchone() == (1,)
        assert not db.execute("SELECT name FROM sqlite_master WHERE name='wire_source_details'").fetchone()
    with closing(open_readonly(upgraded)) as db:
        assert db.execute("SELECT count(*) FROM assignment_history").fetchone() == (0,)
    upgraded_before = upgraded.read_bytes()
    with pytest.raises(FileExistsError):
        install(DEFAULT_SOURCE, upgraded, database)
    assert upgraded.read_bytes() == upgraded_before


def test_missing_database_and_private_source(tmp_path):
    target = tmp_path / "missing.sqlite3"
    with pytest.raises(RuntimeError, match="Base SQLite introuvable"):
        with TestClient(create_app(target)):
            pass
    with pytest.raises(FileNotFoundError, match="Dossier privé absent"):
        install(tmp_path / "missing", target, tmp_path / "legacy.sqlite3")
    assert not target.exists()
