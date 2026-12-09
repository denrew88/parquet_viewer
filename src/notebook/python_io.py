"""Relative typed data IO for the readable exported notebook.

Parquet and CSV adapters stream bounded batches. Only requested data columns enter
ArrowDtype frames; cell-state sidecars remain in the typed snapshot. SQL execution,
filtering, statistics and chart construction are visible notebook cells, not here.
"""
from __future__ import annotations
import csv
import datetime as dt
from decimal import Decimal, localcontext
import json
import math
from pathlib import Path
import re
import pyarrow as pa
import pyarrow.parquet as pq

KEY = b"data-viewer.notebook.columns.v1"
SIDE = b"data-viewer.notebook.cell-sidecars.v1"
EPOCH = dt.datetime(1970, 1, 1)
BATCH_ROWS = 32768
ASCII_FOLD = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")


def relative(root, name):
    candidate = (root / name).resolve()
    if not candidate.is_relative_to(root.resolve()) or not candidate.is_file():
        raise ValueError("A bundle data path is missing or escapes its directory")
    return candidate


class _ParquetBatches:
    """Bounded ordinal projection; no application identities are reconstructed."""
    def __init__(self, path, positions, names):
        self.path = path
        stored = pq.ParquetFile(path)
        self.num_rows = stored.metadata.num_rows
        self.indices = positions
        if len(positions) != len(names) or any(i < 0 or i >= len(stored.schema_arrow) for i in positions):
            raise ValueError("A requested Parquet column position is unavailable")
        self.schema = pa.schema([stored.schema_arrow.field(i).with_name(name) for i, name in zip(positions, names)])
        self.num_columns = len(self.schema)
        # Choose a bound before Arrow decodes a batch. Dictionary encodings can
        # occupy very little encoded space but expand into large strings.
        worst = 1
        dictionary_without_size = False
        for group_index in range(stored.metadata.num_row_groups):
            group = stored.metadata.row_group(group_index)
            decoded = 0
            for column_index in range(group.num_columns):
                column = group.column(column_index)
                unencoded = getattr(column, "unencoded_byte_array_data_bytes", None) or 0
                dictionary_without_size |= not unencoded and column.physical_type == "BYTE_ARRAY" and "RLE_DICTIONARY" in column.encodings
                decoded += max(column.total_uncompressed_size, unencoded)
            worst = max(worst, (decoded + max(group.num_rows, 1)-1)//max(group.num_rows, 1))
        self.batch_rows = max(1, min(BATCH_ROWS, (8*1024**2)//(3*worst+24*len(stored.schema_arrow))))
        # PyArrow versions without the writer's decoded-string metadata need a
        # conservative initial size. The actual decoded check remains mandatory.
        if dictionary_without_size:
            self.batch_rows = min(self.batch_rows, 1024)

    def to_batches(self, max_chunksize=BATCH_ROWS):
        stored = pq.ParquetFile(self.path)
        rows = min(max_chunksize, self.batch_rows)
        for group in range(stored.metadata.num_row_groups):
            emitted = 0
            while True:
                scanned = 0
                retry = False
                for batch in stored.iter_batches(batch_size=rows, row_groups=[group]):
                    end = scanned + batch.num_rows
                    if end <= emitted:
                        scanned = end
                        continue
                    if self.indices is not None:
                        batch = pa.RecordBatch.from_arrays([batch.column(i) for i in self.indices], schema=self.schema)
                    if batch.nbytes > 8 * 1024**2:
                        if rows == 1:
                            raise ValueError("A decoded Parquet row exceeds the 8 MiB analysis allowance")
                        rows = max(1, min(rows//2, rows*(8*1024**2)//batch.nbytes))
                        del batch
                        retry = True
                        break
                    if scanned < emitted:
                        batch = batch.slice(emitted-scanned)
                    yield batch
                    emitted = end
                    scanned = end
                if not retry:
                    break

    def slice(self, offset, length):
        batches, seen, left = [], 0, length
        for batch in self.to_batches():
            if seen + batch.num_rows > offset and left:
                start = max(0, offset - seen)
                selected = batch.slice(start, min(left, batch.num_rows - start))
                batches.append(selected)
                left -= selected.num_rows
            seen += batch.num_rows
            if not left:
                break
        return pa.Table.from_batches(batches, schema=self.schema)


def arrow_type(column, profile=None):
    logical = column["logicalType"].lower().replace(" ", "")
    if logical in ("utf8", "largeutf8", "string", "text", "varchar"):
        return pa.string()
    if logical in ("boolean", "bool"):
        return pa.bool_()
    if logical in ("int64", "bigint", "integer"):
        return pa.int64()
    if logical in ("uint64", "ubigint"):
        return pa.uint64()
    if logical in ("float64", "float", "double"):
        return pa.float64()
    decimal_match = re.fullmatch(r"decimal(?:128)?\((\d+),(-?\d+)\)", logical)
    if decimal_match:
        return pa.decimal128(int(decimal_match[1]), int(decimal_match[2]))
    if logical in ("date", "date32", "date32(day)"):
        return pa.date32()
    if logical.startswith("timestamp"):
        unit = column.get("unit") or next((u for u in ("ns", "us", "ms", "s") if f"({u}" in logical or f"[{u}" in logical), "ns")
        return pa.timestamp(unit, tz=column.get("timezone"))
    if logical.startswith("duration"):
        return pa.duration(column.get("unit") or (profile or {}).get("durationUnit") or "ns")
    raise ValueError(f"CSV logical type {column['logicalType']} cannot be reproduced exactly; use Current results export")


DATE_FORMATS={"YYYY-MM-DD":"%Y-%m-%d","YYYY/MM/DD":"%Y/%m/%d","DD-MM-YYYY":"%d-%m-%Y"}
TIMESTAMP_FORMATS={"YYYY-MM-DDTHH:mm:ss","YYYY-MM-DD HH:mm:ss","YYYY-MM-DDTHH:mm:ssZ","YYYY-MM-DD HH:mm:ssZ"}


def temporal(text, profile, date_only=False):
    formats=profile.get("temporalFormats") or []
    if date_only:
        for name,pattern in DATE_FORMATS.items():
            if formats and name not in formats: continue
            try:
                value = dt.datetime.strptime(text,pattern).date()
                if value.strftime(pattern) == text: return value
            except ValueError: pass
        raise ValueError("Date does not match its saved formats")
    match = re.fullmatch(r"(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)?", text)
    if not match:
        raise ValueError("Timestamp is not a supported exact ISO timestamp")
    tag="YYYY-MM-DD"+("T" if text[10]=="T" else " ")+"HH:mm:ss"+("Z" if match[4] else "")
    if formats and tag not in formats: raise ValueError("Timestamp does not match its saved formats")
    base = dt.datetime.fromisoformat(match[1] + "T" + match[2])
    delta = base - EPOCH
    nanos = (delta.days * 86400 + delta.seconds) * 10**9 + int((match[3] or "").ljust(9, "0"))
    zone = match[4]
    if zone and zone != "Z":
        if int(zone[1:3]) > 23 or int(zone[4:6]) > 59: raise ValueError("Invalid timezone offset")
        minutes = int(zone[1:3]) * 60 + int(zone[4:6])
        nanos -= (1 if zone[0] == "+" else -1) * minutes * 60 * 10**9
    elif not zone and profile.get("timezonePolicy") == "fixedOffset":
        nanos -= profile["timezoneOffsetMinutes"] * 60 * 10**9
    suffix=zone
    if not suffix and profile.get("timezonePolicy")=="assumeUtc": suffix="Z"
    elif not suffix and profile.get("timezonePolicy")=="fixedOffset":
        offset=profile["timezoneOffsetMinutes"];suffix=f"{'+' if offset>=0 else '-'}{abs(offset)//60:02d}:{abs(offset)%60:02d}"
    canonical=match[1]+"T"+match[2]+("."+match[3] if match[3] else "")+(suffix or "")
    return nanos,canonical


def convert(raw, column, profile, ty):
    text = raw.strip() if profile.get("trim", False) else raw
    if text in profile.get("nullTokens", ["NULL", "N/A"]):
        return None, {"state": "null", "kind": "null"}
    if text == "":
        return "" if pa.types.is_string(ty) else None, {"state":"empty","kind":"string","display":"","sourceDisplay":"","raw":raw}
    kind = "string"
    try:
        if pa.types.is_string(ty):
            value = text
        elif pa.types.is_boolean(ty):
            kind = "boolean"
            if text in profile.get("trueTokens", ["true", "TRUE", "1"]): value = True
            elif text in profile.get("falseTokens", ["false", "FALSE", "0"]): value = False
            else: raise ValueError("Invalid boolean")
            text = "true" if value else "false"
        elif pa.types.is_integer(ty) or pa.types.is_floating(ty) or pa.types.is_decimal(ty):
            numeric = text
            if profile.get("thousandSeparator"): numeric = numeric.replace(profile["thousandSeparator"], "")
            numeric = numeric.replace(profile.get("decimalSeparator", "."), ".")
            if pa.types.is_integer(ty):
                kind = "int"
                if not re.fullmatch(r"[+-]?[0-9]+", numeric) or pa.types.is_unsigned_integer(ty) and numeric.startswith("-"): raise ValueError("Invalid integer")
                value = int(numeric)
                if not (0 <= value < 2**64 if pa.types.is_unsigned_integer(ty) else -(2**63) <= value < 2**63): raise ValueError("Integer overflow")
            elif pa.types.is_decimal(ty):
                kind = "decimal"
                if not re.fullmatch(r"[+-]?(?:[0-9]+|[0-9]*\.[0-9]+)",numeric): raise ValueError("Invalid decimal")
                with localcontext() as context:
                    context.prec = 80
                    value = Decimal(numeric)
                    exact = value.quantize(Decimal(1).scaleb(-ty.scale))
                    if exact != value or len(exact.as_tuple().digits) > ty.precision: raise ValueError("Decimal precision would be lost")
                    value = exact
            else:
                kind = "float"
                if not re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?",numeric): raise ValueError("Invalid float")
                value = float(numeric)
                if not math.isfinite(value): raise ValueError("Nonfinite CSV float")
            text = str(value)
        elif pa.types.is_date(ty):
            kind, value = "date", temporal(text, profile, True)
            text = value.isoformat()
        elif pa.types.is_timestamp(ty):
            kind = "timestamp"
            nanos, canonical = temporal(text, profile)
            divisor = {"s":10**9,"ms":10**6,"us":1000,"ns":1}[ty.unit]
            if nanos % divisor: raise ValueError("Timestamp precision would be lost")
            value = nanos // divisor
            text = canonical
        elif pa.types.is_duration(ty):
            kind = "duration"
            if profile.get("durationInputFormat") == "daysClock":
                match = re.fullmatch(r"([+-])?(?:([0-9]+)d )?([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{1,9}))?", text)
                if not match: raise ValueError("Invalid duration")
                if int(match[3]) > 23 or int(match[4]) > 59 or int(match[5]) > 59: raise ValueError("Invalid duration clock")
                nanos = ((int(match[2] or 0)*24+int(match[3]))*3600+int(match[4])*60+int(match[5]))*10**9+int((match[6] or "").ljust(9,"0"))
                nanos *= -1 if match[1] == "-" else 1
                divisor = {"s":10**9,"ms":10**6,"us":1000,"ns":1}[ty.unit]
                if nanos % divisor: raise ValueError("Duration precision would be lost")
                value = nanos//divisor
            else:
                if not re.fullmatch(r"[+-]?[0-9]+",text): raise ValueError("Invalid duration integer")
                value = int(text)
            if not -(2**63) <= value < 2**63: raise ValueError("Duration overflow")
            text = str(value)
        else:
            raise ValueError("Unsupported exact CSV type")
        sidecar = {"state":"empty" if text=="" else "valid","kind":kind,"display":text,"sourceDisplay":text,"raw":raw}
        if pa.types.is_duration(ty): sidecar.update(unit=ty.unit,timezone=None)
        return value, sidecar
    except (ValueError, OverflowError, ArithmeticError) as error:
        if profile.get("failurePolicy") == "fail": raise ValueError(f"CSV conversion failed for {column['name']}: {error}") from error
        return None, {"state":"null" if profile.get("failurePolicy")=="asNull" else "invalid","kind":kind,"raw":raw,"display":raw,"diagnostic":{"message":str(error)}}


class _CsvBatches:
    def __init__(self,path,settings):
        self.path,self.columns = path,settings["columns"]
        if not isinstance(settings.get("header"),bool): raise ValueError("CSV replay needs its effective delimiter/header decision")
        settings=dict(settings,headerUsed=settings["header"])
        self.settings=settings
        self.indices=[int(c["position"]) for c in self.columns]
        self.profiles=[c.get("parsing") or {} for c in self.columns]
        for profile in self.profiles:
            for fmt in profile.get("temporalFormats",[]):
                if fmt not in DATE_FORMATS and fmt not in TIMESTAMP_FORMATS: raise ValueError("This CSV temporal format cannot be replayed exactly; choose Current results export")
        generic_decimal=[i for i,c in enumerate(self.columns) if c["logicalType"].lower()=="decimal"]
        scales={i:0 for i in generic_decimal}
        if generic_decimal:
            with path.open(encoding="utf-8-sig",newline="") as stream:
                reader=csv.reader(stream,delimiter=settings["delimiter"])
                if settings["headerUsed"]: next(reader,None)
                for row in reader:
                    for i in generic_decimal:
                        profile=self.profiles[i];index=self.indices[i]
                        raw=row[index] if index<len(row) else ""
                        text=raw.strip() if profile.get("trim",False) else raw
                        if text in profile.get("nullTokens",["NULL","N/A"]):continue
                        if profile.get("thousandSeparator"):text=text.replace(profile["thousandSeparator"],"")
                        text=text.replace(profile.get("decimalSeparator","."),".")
                        if not re.fullmatch(r"[+-]?(?:[0-9]+|[0-9]*\.[0-9]+)",text): continue
                        try:
                            value=Decimal(text)
                            if value.is_finite():scales[i]=max(scales[i],-value.as_tuple().exponent)
                        except ArithmeticError:pass
        self.types=[pa.decimal128(38,scales[i]) if i in scales else arrow_type(c,p) for i,(c,p) in enumerate(zip(self.columns,self.profiles))]
        fields=[pa.field(c["name"],ty,nullable=True) for c,ty in zip(self.columns,self.types)]+[pa.field(f"_dvnb_cell_{i}",pa.string()) for i in range(len(self.columns))]
        self.schema=pa.schema(fields,metadata={KEY:json.dumps(self.columns).encode(),SIDE:b"true"})
        self.num_columns=len(fields)
        self.num_rows=settings.get("rows")
        if self.num_rows is None:
            with path.open(encoding="utf-8-sig",newline="") as stream: self.num_rows=sum(1 for _ in csv.reader(stream,delimiter=settings["delimiter"]))-int(settings["headerUsed"])

    def to_batches(self,max_chunksize=BATCH_ROWS):
        values=[[] for _ in self.columns];states=[[] for _ in self.columns]
        def batch():
            return pa.RecordBatch.from_arrays([pa.array(v,type=t) for v,t in zip(values,self.types)]+[pa.array(v,type=pa.string()) for v in states],schema=self.schema)
        with self.path.open(encoding="utf-8-sig",newline="") as stream:
            reader=csv.reader(stream,delimiter=self.settings["delimiter"])
            if self.settings["headerUsed"]: next(reader,None)
            approximate=0
            for row in reader:
                for position,(index,column,profile,ty) in enumerate(zip(self.indices,self.columns,self.profiles,self.types)):
                    raw=row[index] if index<len(row) else ""
                    value,state=convert(raw,column,profile,ty)
                    values[position].append(value);encoded=json.dumps(state,ensure_ascii=False);states[position].append(encoded);approximate+=len(raw.encode())+len(encoded.encode())+32
                if len(values[0])>=min(max_chunksize,BATCH_ROWS) or approximate>=4*1024**2:
                    yield batch();values=[[] for _ in self.columns];states=[[] for _ in self.columns];approximate=0
            if values and values[0]: yield batch()

    def slice(self,offset,length):
        return _ParquetBatches.slice(self,offset,length)


def unique_names(original_names):
    """Preserve unique labels; explicitly alias only duplicates and blank labels."""
    counts = {name: original_names.count(name) for name in original_names}
    used = {name for name in original_names if name}
    seen, names = {}, []
    for name in original_names:
        if name and counts[name] == 1:
            names.append(name)
            continue
        seen[name] = seen.get(name, 0) + 1
        base = name or "unnamed_column"
        alias = f"{base}__{seen[name]}"
        collision = 2
        while alias in used:
            alias = f"{base}__{seen[name]}_{collision}"
            collision += 1
        used.add(alias)
        names.append(alias)
    return names


def to_frame(table):
    """Names follow the ACTUAL SQL/Arrow output, including edited projections."""
    import pandas as pd
    original = list(table.schema.names)
    names = unique_names(original)
    if names != original:
        print("Duplicate or blank SQL output labels use these explicit aliases:")
        mapping = pd.DataFrame({"original_column": original, "notebook_column": names})
        try:
            from IPython.display import display
            display(mapping)
        except ImportError:
            print(mapping.to_string(index=False))
    return table.rename_columns(names).to_pandas(types_mapper=pd.ArrowDtype)


class TableInput:
    """A read-only typed file with ordinary names and fresh streaming readers."""
    def __init__(self, batches, names, originals):
        if not names or len(names) != len(set(names)) or any(not name for name in names):
            raise ValueError("Choose unique nonempty input column names")
        self._batches, self._names, self._originals = batches, list(names), list(originals)
        self.num_rows = batches.num_rows

    def column_mapping(self):
        import pandas as pd
        return pd.DataFrame({"original_column": self._originals, "notebook_column": self._names})

    def reader(self, names=None, columns=None):
        """A new reader each time; rerunning SQL does not reuse an exhausted stream."""
        selected = self._names if columns is None else list(columns)
        try:
            positions = [self._names.index(name) for name in selected]
        except ValueError as error:
            raise ValueError("A selected column was not included; update the analysis column name") from error
        names = selected if names is None else list(names)
        if not names or len(names) != len(positions) or len(set(names)) != len(names):
            raise ValueError("Choose unique names matching the selected data columns")
        schema = pa.schema([self._batches.schema.field(i).with_name(name) for i, name in zip(positions, names)])
        def batches():
            for batch in self._batches.to_batches():
                yield pa.RecordBatch.from_arrays([batch.column(i) for i in positions], schema=schema)
        return pa.RecordBatchReader.from_batches(schema, batches())

    def frame(self, columns=None):
        """Materialize selected data columns, not sidecars, using exact ArrowDtype."""
        import pandas as pd
        return self.reader(columns=columns).read_all().to_pandas(types_mapper=pd.ArrowDtype)


def open_parquet(path, settings=None, positions=None, names=None, root=None):
    root = Path.cwd() if root is None else Path(root)
    path = relative(root, path)
    if settings is not None:
        config = json.loads(relative(root, settings).read_text(encoding="utf-8"))
        columns = config["columns"]
        positions = [int(column["position"]) for column in columns]
        names = [column["name"] for column in columns]
        originals = [column.get("originalName", column["name"]) for column in columns]
    else:
        schema = pq.ParquetFile(path).schema_arrow
        positions = list(range(len(schema))) if positions is None else list(positions)
        originals = [schema.field(position).name for position in positions]
        names = unique_names(originals) if names is None else list(names)
    return TableInput(_ParquetBatches(path, positions, names), names, originals)


def open_csv(path, settings, root=None):
    root = Path.cwd() if root is None else Path(root)
    config = json.loads(relative(root, settings).read_text(encoding="utf-8"))
    names = [column["name"] for column in config["columns"]]
    originals = [column.get("originalName", column["name"]) for column in config["columns"]]
    return TableInput(_CsvBatches(relative(root, path), config), names, originals)


