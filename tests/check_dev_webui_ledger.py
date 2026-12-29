"""Run explicitly as a non-root user with PostgreSQL 16 binaries, PyYAML and kustomize."""
import hashlib
import os
from pathlib import Path
import subprocess as sp
import tempfile

import yaml


OVERLAY = Path(__file__).resolve().parents[1] / "apps/60-services/txo-fabric/overlays/dev/webui"
LEDGER = "public.txo_fabric_webui_migrations"
DB = "txo_fabric_webui"


def exercise(work, env):
    docs = list(yaml.safe_load_all(sp.check_output(["kustomize", "build", OVERLAY])))
    job, = [d for d in docs if d["kind"] == "Job" and d["metadata"]["name"] == "txo-fabric-webui-schema-v1"]
    pod = job["spec"]["template"]["spec"]
    name, = [v["configMap"]["name"] for v in pod["volumes"] if v["name"] == "sql"]
    data, = [d["data"] for d in docs if d["kind"] == "ConfigMap" and d["metadata"]["name"] == name]
    files = work / "migrations"
    files.mkdir()
    for key, text in data.items():
        (files / key).write_bytes(text.encode())
    script = pod["containers"][0]["args"][0].replace("/migrations/", "./migrations/")

    # Unix socket only; the disposable client may be built without TLS.
    script = script.replace("export PGSSLMODE=require", "")

    def sql(statement):
        return sp.check_output(["psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", statement],
                               env=env, text=True).strip()

    def migrate(error=None):
        result = sp.run(["/bin/sh", "-ec", script], cwd=work, env=env, capture_output=True, text=True)
        if error is None:
            assert result.returncode == 0, result.stderr
        else:
            assert result.returncode != 0 and error in result.stderr, result.stderr

    sql("CREATE ROLE txo_fabric_webui_runtime")
    sql("CREATE ROLE migrator LOGIN")
    sql(f"CREATE DATABASE {DB} OWNER migrator")
    env.update(PGDATABASE=DB, PGUSER="migrator")
    last = files / sorted(data)[-1]
    last.write_bytes(last.read_bytes() + b"\nSELECT 1 / 0;\n")
    migrate("division by zero")
    assert sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0"
    print("PASS late SQL error: transaction rolled back")
    last.write_bytes(data[last.name].encode())
    migrate()
    assert sql(f"SELECT to_regclass('{LEDGER}') IS NOT NULL") == "t", "ledger missing"
    expected = [f"{key}|{hashlib.sha256(data[key].encode()).hexdigest()}" for key in sorted(data)]
    assert sql(f"SELECT version, checksum FROM {LEDGER} ORDER BY version").splitlines() == expected
    assert sql(f"SELECT has_table_privilege('txo_fabric_webui_runtime','{LEDGER}','INSERT')") == "f"
    assert sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "3"
    print("PASS empty: two application tables, three exact file digests, no runtime INSERT on ledger")

    snapshot = f"SELECT version, checksum, xmin FROM {LEDGER} ORDER BY version"
    before = sql(snapshot)
    migrate()
    assert sql(snapshot) == before
    print("PASS repeat: ledger rows and xmin unchanged")

    last.write_bytes(last.read_bytes() + b"\n-- changed\n")
    migrate("WebUI migration ledger mismatch")
    assert sql(snapshot) == before
    last.write_bytes(data[last.name].encode())
    print("PASS changed mounted SQL: refused")

    for column, value in [("checksum", "0" * 64), ("version", "999_unexpected.sql")]:
        first = sorted(data)[0]
        sql(f"UPDATE {LEDGER} SET {column}='{value}' WHERE version='{first}'")
        changed = sql(snapshot)
        migrate("WebUI migration ledger mismatch")
        assert sql(snapshot) == changed
        print(f"PASS {column} mismatch: refused, evidence unchanged")
        digest = hashlib.sha256(data[first].encode()).hexdigest()
        sql(f"UPDATE {LEDGER} SET version='{first}', checksum='{digest}' WHERE {column}='{value}'")

    sql("ALTER TABLE txo_fabric_webui_sessions RENAME TO displaced")
    migrate("WebUI migration ledger mismatch")
    sql("ALTER TABLE displaced RENAME TO txo_fabric_webui_sessions")
    print("PASS missing application table: refused")
    sql(f"DELETE FROM {LEDGER}")
    migrate("WebUI migration ledger mismatch")
    assert not sql(snapshot)
    print("PASS empty existing ledger: refused")
    sql(f"DROP TABLE {LEDGER}")
    migrate("WebUI schema without ledger")
    assert sql(f"SELECT to_regclass('{LEDGER}') IS NULL") == "t"
    print("PASS pre-ledger schema: refused without adoption")


def main():
    with tempfile.TemporaryDirectory(dir=Path.cwd()) as tmp:
        work = Path(tmp)
        env = {k: os.environ[k] for k in ("PATH", "LD_LIBRARY_PATH") if k in os.environ}
        env.update(HOME=tmp, TMPDIR=tmp, PGHOST=str(work / "db"), PGUSER="tester", PGDATABASE="postgres")
        sp.run(["initdb", "-D", "db", "-U", "tester", "--no-sync", "--no-locale", "-A", "trust"],
               cwd=work, env=env, check=True, stdout=sp.DEVNULL)
        ctl = ["pg_ctl", "-D", "db", "-w"]
        sp.run(ctl + ["-l", "server.log", "-o", "-F -c listen_addresses= -k .", "start"],
               cwd=work, env=env, check=True)
        try:
            exercise(work, env)
        finally:
            sp.run(ctl + ["-m", "fast", "stop"], cwd=work, env=env, check=True)


if __name__ == "__main__":
    main()
