"""
CANTO Health Tech — Zoho Catalyst Data Store & Storage Client
Provides unified access to Catalyst Data Store (ZCQL & SDK) with local simulation support.
"""
import os
import uuid
import re
import threading
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional
from config import USE_LIVE_CATALYST_DATASTORE, STRATUS_PATIENT_BUCKET, STRATUS_PUBLIC_BUCKET
from catalyst_schema import TABLES_TOPOLOGICAL_ORDER, CATALYST_TABLE_SCHEMAS

# Enforce official India Data Centre URL defaults before importing zcatalyst_sdk.
# Project ID and Org ID are supplied dynamically via environment variables (AppSail / .env).
os.environ.setdefault("X_ZOHO_CATALYST_CONSOLE_URL", os.environ.get("CANTO_ZOHO_CONSOLE_URL") or "https://api.catalyst.zoho.in")
os.environ.setdefault("X_ZOHO_CATALYST_ACCOUNTS_URL", os.environ.get("CANTO_ZOHO_ACCOUNTS_URL") or "https://accounts.zoho.in")
os.environ.setdefault("CATALYST_ENVIRONMENT", os.environ.get("CANTO_ENV") or "Development")
_init_org = os.environ.get("CANTO_ORG_ID") or os.environ.get("CATALYST_ORG_ID")
if _init_org and not os.environ.get("X_ZOHO_CATALYST_ORG_ID"):
    os.environ["X_ZOHO_CATALYST_ORG_ID"] = _init_org

# Try importing official Catalyst SDK if running in live Catalyst environment
try:
    import zcatalyst_sdk
    from zcatalyst_sdk.exceptions import CatalystDatastoreError as CatalystDataStoreError
    HAS_CATALYST_SDK = True
except ImportError:
    HAS_CATALYST_SDK = False
    class CatalystDataStoreError(Exception):
        pass

class LocalCatalystTable:
    def __init__(self, table_name: str, schema: dict, parent_store):
        self.table_name = table_name
        self.schema = schema
        self.parent_store = parent_store
        self._rows: Dict[int, Dict[str, Any]] = {}
        self._lock = threading.Lock()

    def insert_row(self, row_data: dict) -> dict:
        with self._lock:
            # Check unique constraints
            for col in self.schema.get("columns", []):
                col_name = col["name"]
                if col.get("is_unique") and col_name in row_data:
                    val = row_data[col_name]
                    if val is not None:
                        for existing_row in self._rows.values():
                            if existing_row.get(col_name) == val:
                                raise CatalystDataStoreError(f"IsUnique: Duplicate value '{val}' for column '{col_name}' in table '{self.table_name}'")

            rowid = self.parent_store.generate_next_rowid()
            now_str = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
            
            new_row = dict(row_data)
            new_row["ROWID"] = rowid
            new_row["CREATEDTIME"] = now_str
            new_row["MODIFIEDTIME"] = now_str
            new_row["CREATORID"] = "1000000000000001"
            
            # Ensure id exists if schema has id
            if "id" not in new_row and any(c["name"] == "id" for c in self.schema.get("columns", [])):
                new_row["id"] = f"{self.table_name[:4]}-{uuid.uuid4().hex[:12]}"

            # Populate schema column defaults
            for col in self.schema.get("columns", []):
                col_name = col["name"]
                if col_name not in new_row and "default" in col:
                    new_row[col_name] = col["default"]

            self._rows[rowid] = new_row
            return dict(new_row)

    def get_row(self, rowid: int) -> Optional[dict]:
        with self._lock:
            row = self._rows.get(int(rowid))
            return dict(row) if row else None

    def update_row(self, row_data: dict) -> dict:
        with self._lock:
            rowid = int(row_data.get("ROWID", 0))
            if rowid not in self._rows:
                raise CatalystDataStoreError(f"Row {rowid} not found in {self.table_name}")
            
            current = self._rows[rowid]
            for col in self.schema.get("columns", []):
                col_name = col["name"]
                if col.get("is_unique") and col_name in row_data:
                    val = row_data[col_name]
                    if val is not None:
                        for existing_id, existing_row in self._rows.items():
                            if existing_id != rowid and existing_row.get(col_name) == val:
                                raise CatalystDataStoreError(f"IsUnique: Duplicate value '{val}' for column '{col_name}' in table '{self.table_name}'")

            current.update(row_data)
            current["MODIFIEDTIME"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
            return dict(current)

    def delete_row(self, rowid: int) -> bool:
        with self._lock:
            if int(rowid) in self._rows:
                del self._rows[int(rowid)]
                return True
            return False

class LocalCatalystDataStore:
    def __init__(self):
        self._current_rowid = 2136000000001000
        self._rowid_lock = threading.Lock()
        self._tables: Dict[str, LocalCatalystTable] = {}
        for tbl_name in TABLES_TOPOLOGICAL_ORDER:
            schema = CATALYST_TABLE_SCHEMAS.get(tbl_name, {"columns": []})
            self._tables[tbl_name] = LocalCatalystTable(tbl_name, schema, self)

    def generate_next_rowid(self) -> int:
        with self._rowid_lock:
            self._current_rowid += 1
            return self._current_rowid

    def table(self, table_name: str) -> LocalCatalystTable:
        if table_name not in self._tables:
            schema = CATALYST_TABLE_SCHEMAS.get(table_name, {"columns": []})
            self._tables[table_name] = LocalCatalystTable(table_name, schema, self)
        return self._tables[table_name]

    def execute_zcql_update(self, table_name: str, set_fields: dict, where_clause: str) -> list:
        tbl = self.table(table_name)
        updated_rows = []
        with tbl._lock:
            for rowid, row in list(tbl._rows.items()):
                # Evaluate simple WHERE predicates
                matches = self._evaluate_where(row, where_clause)
                if matches:
                    now_str = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
                    row.update(set_fields)
                    row["MODIFIEDTIME"] = now_str
                    updated_rows.append({table_name: dict(row)})
        # zcatalyst-sdk contract: returns list of updated row dicts, or [] if no match
        return updated_rows

    def execute_zcql_delete(self, table_name: str, where_clause: str) -> list:
        tbl = self.table(table_name)
        deleted = []
        with tbl._lock:
            for rowid, row in list(tbl._rows.items()):
                if self._evaluate_where(row, where_clause):
                    del tbl._rows[rowid]
                    deleted.append({table_name: {"ROWID": rowid}})
        return deleted

    def execute_zcql_select(self, query: str) -> list:
        # Basic SQL query parsing for local simulation
        match = re.search(r"SELECT\s+(.*?)\s+FROM\s+([a-zA-Z0-9_]+)(.*)", query, re.IGNORECASE | re.DOTALL)
        if not match:
            return []
        
        select_clause = match.group(1).strip()
        from_table = match.group(2).strip()
        rest = match.group(3).strip()
        
        where_match = re.search(r"WHERE\s+(.*?)(?:ORDER\s+BY|LIMIT|$)", rest, re.IGNORECASE | re.DOTALL)
        where_clause = where_match.group(1).strip() if where_match else ""

        limit_match = re.search(r"LIMIT\s+(\d+)", rest, re.IGNORECASE)
        limit_val = int(limit_match.group(1)) if limit_match else 200

        tbl = self.table(from_table)
        results = []
        with tbl._lock:
            for rowid, row in tbl._rows.items():
                if not where_clause or self._evaluate_where(row, where_clause):
                    results.append({from_table: dict(row)})
                    if len(results) >= limit_val:
                        break
        return results

    def _evaluate_single_cond(self, row: dict, cond: str) -> bool:
        cond = cond.strip()
        while cond.startswith("(") and cond.endswith(")"):
            cond = cond[1:-1].strip()
        in_match = re.match(r"([a-zA-Z0-9_]+)\s+IN\s*\((.*)\)$", cond, re.IGNORECASE)
        if in_match:
            col = in_match.group(1)
            raw_items = {x.strip().strip("'\"").lower() for x in in_match.group(2).split(",") if x.strip()}
            return str(row.get(col)).lower() in raw_items
        eq_match = re.match(r"([a-zA-Z0-9_]+)\s*(>=|<=|!=|<>|=|>|<|IS\s+NULL|IS\s+NOT\s+NULL)\s*(.*)", cond, re.IGNORECASE)
        if eq_match:
            col = eq_match.group(1)
            op = re.sub(r"\s+", " ", eq_match.group(2).upper())
            raw_val = eq_match.group(3).strip().strip("'\"")

            row_val = row.get(col)
            if col == "is_active" and row_val is None:
                row_val = True
            if op == "IS NULL":
                return row_val is None
            elif op == "IS NOT NULL":
                return row_val is not None
            elif op == "=":
                if str(raw_val).lower() in ("true", "false"):
                    return bool(row_val) == (str(raw_val).lower() == "true")
                return str(row_val).lower() == str(raw_val).lower()
            elif op in ("!=", "<>"):
                if str(raw_val).lower() in ("true", "false"):
                    return bool(row_val) != (str(raw_val).lower() == "true")
                return str(row_val).lower() != str(raw_val).lower()
            elif op in (">=", "<=", ">", "<"):
                if row_val is None:
                    return False
                try:
                    lhs_num = float(row_val)
                    rhs_num = float(raw_val)
                    if op == ">=":
                        return lhs_num >= rhs_num
                    if op == "<=":
                        return lhs_num <= rhs_num
                    if op == ">":
                        return lhs_num > rhs_num
                    return lhs_num < rhs_num
                except (ValueError, TypeError):
                    lhs_str = str(row_val)
                    rhs_str = str(raw_val)
                    if op == ">=":
                        return lhs_str >= rhs_str
                    if op == "<=":
                        return lhs_str <= rhs_str
                    if op == ">":
                        return lhs_str > rhs_str
                    return lhs_str < rhs_str
        return True

    def _evaluate_where(self, row: dict, where_clause: str) -> bool:
        if not where_clause:
            return True
        or_clauses = re.split(r"\s+OR\s+", where_clause, flags=re.IGNORECASE)
        if len(or_clauses) > 1:
            return any(self._evaluate_where(row, clause) for clause in or_clauses)
        conditions = re.split(r"\s+AND\s+", where_clause, flags=re.IGNORECASE)
        for cond in conditions:
            if not self._evaluate_single_cond(row, cond):
                return False
        return True

class LocalCatalystStratusBucket:
    def __init__(self, bucket_name: str):
        self.bucket_name = bucket_name

    def generate_presigned_url(self, key: str, url_action: str = "GET", expiry: int = 900) -> dict:
        action = url_action.upper()
        token = uuid.uuid4().hex
        return {
            "signature": f"https://stratus.catalystserverless.com/buckets/{self.bucket_name}/objects/{key}?action={action}&token={token}&expires_in={expiry}",
            "key": key,
            "expiry": expiry,
            "action": action
        }

class LocalCatalystStratus:
    def __init__(self):
        self._buckets = {
            STRATUS_PATIENT_BUCKET: LocalCatalystStratusBucket(STRATUS_PATIENT_BUCKET),
            STRATUS_PUBLIC_BUCKET: LocalCatalystStratusBucket(STRATUS_PUBLIC_BUCKET)
        }

    def bucket(self, name: str) -> LocalCatalystStratusBucket:
        if name not in self._buckets:
            self._buckets[name] = LocalCatalystStratusBucket(name)
        return self._buckets[name]

class CatalystClient:
    """
    Unified Zoho Catalyst SDK client for Catalyst API routes.
    Strictly requires live Catalyst Data Store outside CANTO_TEST_MODE=1 (no silent local fallback).
    """
    def __init__(self):
        from config import IS_TEST_MODE, CATALYST_PROJECT_ID, CATALYST_ORG_ID, CATALYST_PROJECT_DOMAIN, ENVIRONMENT
        self._is_test_mode = IS_TEST_MODE
        self.is_live = (not IS_TEST_MODE) and HAS_CATALYST_SDK
        self._local_store = LocalCatalystDataStore() if IS_TEST_MODE else None
        self._local_stratus = LocalCatalystStratus() if IS_TEST_MODE else None
        self._app = None

        if not IS_TEST_MODE and not HAS_CATALYST_SDK:
            raise RuntimeError(
                "zcatalyst_sdk is not installed. Silent fallback to local in-memory Data Store is strictly prohibited."
            )

        if self.is_live:
            os.environ.setdefault("X_ZOHO_CATALYST_CONSOLE_URL", os.environ.get("CANTO_ZOHO_CONSOLE_URL") or "https://api.catalyst.zoho.in")
            os.environ.setdefault("X_ZOHO_CATALYST_ACCOUNTS_URL", os.environ.get("CANTO_ZOHO_ACCOUNTS_URL") or "https://accounts.zoho.in")
            effective_org = (
                os.environ.get("CANTO_ORG_ID")
                or os.environ.get("CATALYST_ORG_ID")
                or os.environ.get("X_ZOHO_CATALYST_ORG_ID")
                or CATALYST_ORG_ID
            )
            if effective_org:
                os.environ["X_ZOHO_CATALYST_ORG_ID"] = effective_org

            init_err = None
            try:
                self._app = zcatalyst_sdk.initialize()
                print("[CATALYST] Initialized live Zoho Catalyst SDK via request context.")
            except Exception as e:
                init_err = e

            if not self._app:
                project_id = (
                    os.environ.get("CANTO_PROJECT_ID", "").strip()
                    or os.environ.get("CATALYST_PROJECT_ID", "").strip()
                    or CATALYST_PROJECT_ID
                ).strip()
                if project_id:
                    try:
                        options = {
                            "project_id": project_id,
                            "project_key": project_id,
                            "project_domain": (
                                os.environ.get("CANTO_PROJECT_DOMAIN", "").strip()
                                or os.environ.get("CATALYST_PROJECT_DOMAIN", "").strip()
                                or CATALYST_PROJECT_DOMAIN
                            ),
                            "environment": (
                                os.environ.get("CANTO_ENV", "").strip()
                                or os.environ.get("CATALYST_ENVIRONMENT", "").strip()
                                or ENVIRONMENT
                            ),
                        }
                        from catalyst_store import catalyst_store
                        access_token = catalyst_store._live.get_access_token()
                        from zcatalyst_sdk.credentials import AccessTokenCredential
                        cred = AccessTokenCredential({"access_token": access_token.strip()})
                        self._app = zcatalyst_sdk.initialize_app(credential=cred, options=options)
                        print("[CATALYST] Initialized live Zoho Catalyst SDK via initialize_app.")
                    except Exception as app_err:
                        init_err = app_err

            if not self._app:
                print(f"[CATALYST WARNING] SDK deferred initialization ({init_err}); requests will fail loudly with HTTP 503 until Catalyst is reachable.")
        else:
            print("[CATALYST] Isolated test mode active (CANTO_TEST_MODE=1).")

    def datastore(self):
        from catalyst_store import CatalystUnavailableError
        if self._is_test_mode:
            return self._local_store
        if not self._app:
            try:
                self._app = zcatalyst_sdk.initialize()
            except Exception as exc:
                raise CatalystUnavailableError(f"Zoho Catalyst Data Store is unavailable: {exc}") from exc
        if not self._app:
            raise CatalystUnavailableError("Zoho Catalyst Data Store is unavailable (SDK not initialized).")
        return self._app.datastore()

    def table(self, table_name: str):
        return self.datastore().table(table_name)

    def zcql(self):
        from catalyst_store import CatalystUnavailableError
        if self._is_test_mode:
            return self
        if not self._app:
            try:
                self._app = zcatalyst_sdk.initialize()
            except Exception as exc:
                raise CatalystUnavailableError(f"Zoho Catalyst ZCQL is unavailable: {exc}") from exc
        if not self._app:
            raise CatalystUnavailableError("Zoho Catalyst ZCQL is unavailable (SDK not initialized).")
        return self._app.zcql()

    def execute_query(self, query: str) -> list:
        if not self._is_test_mode:
            return self.zcql().execute_query(query)
        
        # Local ZCQL engine routing
        clean_q = query.strip()
        if clean_q.upper().startswith("SELECT"):
            return self._local_store.execute_zcql_select(clean_q)
        elif clean_q.upper().startswith("UPDATE"):
            # Parse UPDATE table SET col1 = val1, col2 = val2 WHERE ...
            m = re.match(r"UPDATE\s+([a-zA-Z0-9_]+)\s+SET\s+(.*?)\s+WHERE\s+(.*)", clean_q, re.IGNORECASE | re.DOTALL)
            if m:
                table_name = m.group(1).strip()
                set_part = m.group(2).strip()
                where_part = m.group(3).strip().rstrip(";")
                
                set_fields = {}
                for assignment in set_part.split(","):
                    if "=" in assignment:
                        k, v = assignment.split("=", 1)
                        k = k.strip()
                        v = v.strip().strip("'\"")
                        if v.upper() == "NULL":
                            v = None
                        set_fields[k] = v
                return self._local_store.execute_zcql_update(table_name, set_fields, where_part)
        elif clean_q.upper().startswith("DELETE"):
            m = re.match(r"DELETE\s+FROM\s+([a-zA-Z0-9_]+)\s+WHERE\s+(.*)", clean_q, re.IGNORECASE | re.DOTALL)
            if m:
                table_name = m.group(1).strip()
                where_part = m.group(2).strip().rstrip(";")
                return self._local_store.execute_zcql_delete(table_name, where_part)
        return []

    def stratus(self):
        from catalyst_store import CatalystUnavailableError
        if self._is_test_mode:
            return self._local_stratus
        if not self._app:
            try:
                self._app = zcatalyst_sdk.initialize()
            except Exception as exc:
                raise CatalystUnavailableError(f"Zoho Catalyst Stratus is unavailable: {exc}") from exc
        if not self._app:
            raise CatalystUnavailableError("Zoho Catalyst Stratus is unavailable (SDK not initialized).")
        return self._app.stratus()

# Singleton client instance
catalyst_client = CatalystClient()
