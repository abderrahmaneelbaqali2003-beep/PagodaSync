from fastapi.testclient import TestClient
import pytest

from app.database import SOURCE, read_seed
from app.main import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "test.sqlite3")) as test:
        yield test


def pagoda_and_ports(client):
    pagoda, = client.get("/api/pagodas").json()
    return pagoda, client.get(f"/api/pagodas/{pagoda['id']}/ports").json()


def assign(client, port, wire_id):
    return client.put(f"/api/ports/{port['id']}/assignment", json={"wire_reference_id": wire_id})


def test_import(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    pagoda, ports = pagoda_and_ports(client)
    assert (pagoda["code"], pagoda["project"], pagoda["zone"], pagoda["status"]) == ("S03", "EK0", "P1", "PROVISOIRE")
    assert len(client.get("/api/wires").json()) == 10
    assert [port["code"] for port in ports] == [f"{level}{position:02}" for level in "ABC" for position in range(1, 8)]
    assert len([port for port in ports if not port["wire"]]) == 11
    assert all(port["capacity"] == 4 for port in ports)
    imported = {port["code"]: (port["wire"]["reference"], port["wire"]["barcode_value"])
                for port in ports if port["wire"]}
    assert imported == {f"{level}{position:02}": (reference, barcode)
                        for reference, level, position, barcode in read_seed(SOURCE)}
    assert client.get(f"/api/pagodas/{pagoda['id']}").json() == pagoda


def test_search_and_wire_detail(client):
    wire, = client.get("/api/wires", params={"q": "s007876360", "project": "ek0"}).json()
    assert wire["reference"] == wire["barcode_value"] == "S007876360"
    assert wire["barcode_type"] == "CODE128"
    assert wire["family"] is None
    assert client.get(f"/api/wires/{wire['id']}").json() == wire
    assert client.get("/api/wires", params={"q": "%"}).json() == []


def test_replace_and_history(client):
    _, ports = pagoda_and_ports(client)
    first, second = ports[:2]
    new_wire = second["wire"]
    assert assign(client, first, new_wire["id"]).json() == {"changed": True}
    assert assign(client, first, new_wire["id"]).json() == {"changed": False}
    _, updated = pagoda_and_ports(client)
    assert updated[0]["wire"] == updated[1]["wire"] == new_wire
    change, = client.get("/api/assignments/history").json()
    assert change["port"] == "A01"
    assert change["old_reference"] == first["wire"]["reference"]
    assert change["new_reference"] == new_wire["reference"]
    assert change["action"] == "replace"
    assert change["changed_by"] == "demo-supervisor"
    assert change["changed_at"].endswith("+00:00")


def test_reject_unknown_ids(client):
    _, ports = pagoda_and_ports(client)
    first = ports[0]
    assert assign(client, {"id": 4000}, first["wire"]["id"]).status_code == 404
    assert assign(client, first, 4000).status_code == 404
    assert assign(client, first, True).status_code == 422
    assert client.get("/api/assignments/history").json() == []


def test_restart_preserves_removed_seed_and_new_assignment(tmp_path):
    database = tmp_path / "persistent.sqlite3"
    with TestClient(create_app(database)) as first:
        _, ports = pagoda_and_ports(first)
        assert assign(first, ports[0], None).status_code == 200
        assert assign(first, ports[-1], ports[0]["wire"]["id"]).status_code == 200
    with TestClient(create_app(database)) as second:
        _, restarted = pagoda_and_ports(second)
        assert restarted[0]["wire"] is None
        assert restarted[-1]["wire"] == ports[0]["wire"]
        assert len(second.get("/api/assignments/history").json()) == 2


def test_websocket_notifies_after_commit(client):
    pagoda, ports = pagoda_and_ports(client)
    with client.websocket_connect(f"/ws/pagodas/{pagoda['id']}") as socket:
        assert socket.receive_json()["type"] == "ready"
        assert assign(client, ports[0], ports[1]["wire"]["id"]).status_code == 200
        assert socket.receive_json() == {
            "type": "assignment.changed", "pagoda_id": pagoda["id"], "port_id": ports[0]["id"],
        }
        assert pagoda_and_ports(client)[1][0]["wire"] == ports[1]["wire"]


def test_bad_seed_leaves_database_unmodified(tmp_path):
    database = tmp_path / "test.sqlite3"
    source = tmp_path / "seed.csv"
    with pytest.raises(RuntimeError, match="CSV introuvable"):
        with TestClient(create_app(database, source)):
            pass
    rows = SOURCE.read_text(encoding="utf-8").splitlines()
    rows[-1] = rows[1]
    source.write_text("\n".join(rows), encoding="utf-8")
    with pytest.raises(ValueError, match="dupliquées"):
        with TestClient(create_app(database, source)):
            pass
    assert not database.exists()

