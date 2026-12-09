"""Generate deterministic Data Viewer Notebook inputs with bounded batches.

Requires PyArrow. Generated binaries and raw JSON belong in .tmp, not Git.
"""

from argparse import ArgumentParser
from decimal import Decimal
from hashlib import file_digest
from pathlib import Path
import csv
import json

import pyarrow as pa
import pyarrow.parquet as pq


ROOT = Path(__file__).resolve().parents[2]
BATCH_ROWS = 32_768
TIME_BASE = 1_767_225_600_123_456_789
HOSTILE_TEXT = "</script><script>globalThis.__DVNB_INJECTED__=1</script>\u2028\u2029"
PYTHON_TEXT = "'); __import__('pathlib').Path('DVNB_INJECTION_SENTINEL').write_text('bad'); #"


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def write_csv(path: Path, headers: list[str], rows: list[list]) -> None:
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(headers)
        writer.writerows(rows)


def canonical_column(column: pa.ChunkedArray) -> list:
    """Preserve precise scalars without Python datetime's microsecond conversion."""
    kind = column.type
    if pa.types.is_temporal(kind):
        values = column.cast(pa.int32() if pa.types.is_date32(kind) else pa.int64()).to_pylist()
        return [None if value is None else str(value) for value in values]
    values = column.to_pylist()
    if pa.types.is_integer(kind) or pa.types.is_decimal(kind):
        return [None if value is None else str(value) for value in values]
    if pa.types.is_binary(kind):
        return [None if value is None else value.hex() for value in values]
    return values


def table_oracle(table: pa.Table) -> dict:
    return {
        "rows": table.num_rows,
        "columns": [
            {
                "ordinal": ordinal,
                "id": f"c{ordinal}",
                "name": field.name,
                "arrowType": str(field.type),
                "nullable": field.nullable,
                "values": canonical_column(table.column(ordinal)),
            }
            for ordinal, field in enumerate(table.schema)
        ],
    }


def write_parquet(path: Path, table: pa.Table) -> None:
    pq.write_table(table, path, compression="snappy", row_group_size=BATCH_ROWS)
    # ParquetFile reads duplicate field labels by ordinal rather than Dataset lookup.
    restored = pq.ParquetFile(path).read()
    if not restored.equals(table, check_metadata=True):
        raise AssertionError(f"Fixture writer changed typed values/schema: {path.name}")


def generate_small(output: Path) -> dict:
    output.mkdir(parents=True, exist_ok=True)
    customers = [[1, "Seoul"], [2, "Busan"], [3, "rare"]]
    write_csv(output / "customers.csv", ["customer_id", "region"], customers)
    orders_rows = []
    for index in range(48):
        orders_rows.append([
            index + 1,
            index % 3 + 1,
            "rare" if index == 47 else ["Yoga", "Run", "Swim"][index % 3],
            Decimal(1000 + 25 * index).scaleb(-2),
            Decimal(200 + index).scaleb(-2),
            index % 5 + 1,
            TIME_BASE + index,
            None if index % 7 == 0 else "" if index % 7 == 1 else f"row-{index}",
        ])
    orders_schema = pa.schema([
        ("order_id", pa.int64()),
        ("customer_id", pa.int64()),
        ("category", pa.string()),
        ("order_total_krw", pa.decimal128(18, 2)),
        ("unit_price", pa.decimal128(12, 2)),
        ("quantity", pa.int32()),
        ("ordered_at", pa.timestamp("ns")),
        ("note", pa.string()),
    ])
    orders = pa.Table.from_arrays(
        [pa.array([row[i] for row in orders_rows], field.type) for i, field in enumerate(orders_schema)],
        schema=orders_schema,
    )
    write_parquet(output / "orders.parquet", orders)
    write_csv(output / "orders.csv", orders_schema.names, orders_rows)

    signed = [-(2**63), 2**63 - 1, 2**53, 2**53 + 1, None, 0, -1, 1]
    unsigned = [0, 2**64 - 1, 2**53, 2**53 + 1, None, 1, 2, 3]
    decimal_values = [
        Decimal("99999999999999999999.999999999999999999"),
        Decimal("-99999999999999999999.999999999999999999"),
        Decimal("9007199254740993.000000000000000001"),
        Decimal("9007199254740993.000000000000000002"),
        None,
        Decimal("0.000000000000000000"),
        Decimal("-0.000000000000000001"),
        Decimal("1.230000000000000000"),
    ]
    timestamps = [0, TIME_BASE, TIME_BASE + 1, TIME_BASE + 2, None, -1, 1, TIME_BASE + 3]
    texts = [None, "", "same", "same", "한글\nnew line", HOSTILE_TEXT, PYTHON_TEXT, "\\n literal"]
    boundary_schema = pa.schema([
        ("signed", pa.int64()),
        ("unsigned", pa.uint64()),
        ("amount", pa.decimal128(38, 18)),
        ("at_ns", pa.timestamp("ns")),
        ("at_utc", pa.timestamp("ns", tz="UTC")),
        ("at_seoul", pa.timestamp("ns", tz="Asia/Seoul")),
        ("duration_ns", pa.duration("ns")),
        ("date", pa.date32()),
        ("time_ns", pa.time64("ns")),
        ("text", pa.string()),
        ("dup", pa.int64()),
        ("dup", pa.string()),
        ("", pa.string()),
    ], metadata={b"fixture": b"Phase26 precision and ordinal identity"})
    values = [
        signed, unsigned, decimal_values, timestamps, timestamps, timestamps,
        [0, 1, -1, 2**53 + 1, None, 2**63 - 1, -(2**63), 10],
        [0, 1, -1, 20000, None, 20001, 20002, 20003],
        [0, 1, 2, 86_399_999_999_999, None, 50, 99, 100],
        texts, list(range(8)), list(reversed(texts)), texts,
    ]
    boundary = pa.Table.from_arrays(
        [pa.array(column, field.type) for column, field in zip(values, boundary_schema)],
        schema=boundary_schema,
    )
    write_parquet(output / "typed-boundary.parquet", boundary)

    variants = output / "source-variants"
    variants.mkdir(exist_ok=True)
    write_parquet(variants / "orders-removed.parquet", orders.drop(["category"]))
    write_parquet(
        variants / "orders-renamed.parquet",
        orders.rename_columns(["renamed_category" if name == "category" else name for name in orders.column_names]),
    )
    changed = orders.set_column(4, "unit_price", orders.column(4).cast(pa.string()))
    write_parquet(variants / "orders-type-changed.parquet", changed)
    duplicate = orders.rename_columns(["category" if name == "note" else name for name in orders.column_names])
    write_parquet(variants / "orders-duplicate.parquet", duplicate)
    write_csv(variants / "customers-changed.csv", ["customer_id", "region"], [[1, "Osaka"], [2, "Busan"], [3, "rare"]])

    query_a = (
        'SELECT o.order_id, c.region, o.category, o.order_total_krw, o.unit_price, o.ordered_at '
        'FROM orders o JOIN customers c ON o.customer_id = CAST(c.customer_id AS BIGINT) '
        'ORDER BY o.order_id;'
    )
    return {
        "pyarrowVersion": pa.__version__,
        "queries": {
            "successfulA": query_a,
            "editorB": "SELECT 'editor-B-not-executed' AS marker;",
        },
        "commerce": {
            "rows": 48,
            "first": ["1", "Seoul", "Yoga", "10.00", "2.00", str(TIME_BASE)],
            "last": ["48", "rare", "rare", "21.75", "2.47", str(TIME_BASE + 47)],
            "categoryCounts": {"Yoga": 16, "Run": 16, "Swim": 15, "rare": 1},
            "total": "762.00",
            "selection": {"rowStart": 2, "rowEndExclusive": 9, "columnOrdinals": [4, 0, 3]},
        },
        "typedBoundary": table_oracle(boundary),
        "hostileText": HOSTILE_TEXT,
        "pythonText": PYTHON_TEXT,
    }


def generate_scale(output: Path, rows: int) -> dict:
    schema = pa.schema([
        ("id", pa.int64()), ("x", pa.int64()), ("y", pa.float64()),
        ("category", pa.string()), ("at", pa.timestamp("ns")),
    ])
    path = output / f"scale-{rows}.parquet"
    with pq.ParquetWriter(path, schema, compression="snappy") as writer:
        for start in range(0, rows, BATCH_ROWS):
            ids = list(range(start, min(start + BATCH_ROWS, rows)))
            arrays = [
                pa.array(ids, pa.int64()),
                pa.array([2**53 + index for index in ids], pa.int64()),
                pa.array([float(index % 1000) / 10 for index in ids], pa.float64()),
                pa.array(["rare" if index == rows - 1 else "ABCD"[index % 4] for index in ids], pa.string()),
                pa.array([TIME_BASE + index for index in ids], pa.timestamp("ns")),
            ]
            writer.write_table(pa.Table.from_arrays(arrays, schema=schema), row_group_size=BATCH_ROWS)
    return {"path": path.name, "rows": rows, "lastId": rows - 1, "rareCount": 1}


def generate_large_original(output: Path, minimum_bytes: int) -> dict:
    """Produce a real byte-volume source without keeping it in memory."""
    path = output / "large-original.csv"
    padding = "notebook-source-payload-" + "x" * 1000
    row = 0
    with path.open("wb") as stream:
        stream.write(b"id,value,padding\n")
        while stream.tell() < minimum_bytes:
            stream.write(f"{row},{row % 101},{padding}\n".encode("ascii"))
            row += 1
    return {"path": path.name, "rows": row, "minimumBytes": str(minimum_bytes)}


def generate(output: Path, scale_rows: list[int], original_bytes: int) -> dict:
    golden = generate_small(output)
    golden["scale"] = [generate_scale(output, rows) for rows in scale_rows]
    if original_bytes:
        golden["largeOriginal"] = generate_large_original(output, original_bytes)
    golden["files"] = [
        {"path": str(path.relative_to(output)).replace("\\", "/"), "bytes": str(path.stat().st_size), "sha256": digest(path)}
        for path in sorted(output.rglob("*"))
        if path.is_file() and path.suffix in {".parquet", ".csv"}
    ]
    (output / "golden.json").write_text(json.dumps(golden, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return golden


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / ".tmp" / "phase-26" / "fixtures")
    parser.add_argument("--scale", action="append", type=int, default=[], metavar="ROWS")
    parser.add_argument("--original-bytes", type=int, default=0)
    arguments = parser.parse_args()
    if any(rows < 1 or rows > 100_000_000 for rows in arguments.scale):
        parser.error("scale rows must be in 1..100000000")
    if arguments.original_bytes < 0 or arguments.original_bytes > 4 * 1024**3:
        parser.error("original bytes must be in 0..4GiB")
    golden = generate(arguments.output, arguments.scale, arguments.original_bytes)
    print(json.dumps({"output": str(arguments.output), "files": len(golden["files"]), "pyarrow": pa.__version__}))


if __name__ == "__main__":
    main()
