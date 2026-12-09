"""Data Viewer Notebook analysis runtime.

Saved figures use the app's captured ChartData verbatim. calc_chart is editable,
deterministic Python/Arrow analysis: it does not delegate bins, quartiles, density,
outlier detection, sampling, or transforms to Plotly defaults.
"""
from __future__ import annotations

import bisect
import datetime as dt
import decimal
import html
import json
import math
import struct
from collections import defaultdict
from dataclasses import dataclass
from zoneinfo import ZoneInfo

MAX_POINTS = 20_000
MAX_GROUPS = 32
MAX_CATEGORIES = 65_536
MAX_SAMPLES = 2_048
MAX_OUTLIERS = 128
MAX_BINS = 48
MASK64 = (1 << 64) - 1
NANOS_PER_DAY = 86_400_000_000_000


class UnsupportedAnalysis(ValueError):
    """An unsupported source/setting is explicit; nothing is silently omitted."""


def sample_hash(value):
    value = (value + 0x9E3779B97F4A7C15) & MASK64
    value = ((value ^ (value >> 30)) * 0xBF58476D1CE4E5B9) & MASK64
    value = ((value ^ (value >> 27)) * 0x94D049BB133111EB) & MASK64
    return value ^ (value >> 31)


class Reservoir:
    def __init__(self, capacity):
        self.capacity, self.seen, self.values = capacity, 0, []

    def add(self, value):
        self.seen += 1
        if len(self.values) < self.capacity:
            self.values.append(value)
        else:
            slot = sample_hash(self.seen) % self.seen
            if slot < self.capacity:
                self.values[slot] = value

    @property
    def sampled(self):
        return self.seen > len(self.values)


def ratio(value, low, high):
    if low == high:
        return 0.0
    span = high - low
    value = ((value - low) / span if math.isfinite(span)
             else (value * .5 - low * .5) / (high * .5 - low * .5))
    return min(1.0, max(0.0, value))


def interpolate(low, high, fraction):
    if fraction == 0 or low == high:
        return low
    if fraction == 1:
        return high
    if math.isfinite(high - low):
        value = fused_multiply_add(high-low,fraction,low)
        return min(max(low, high), max(min(low, high), value))
    return low * (1 - fraction) + high * fraction


def fused_multiply_add(a,b,c):
    if hasattr(math,"fma"):
        return math.fma(a,b,c)
    with decimal.localcontext() as ctx:
        ctx.prec=2200
        return float(decimal.Decimal.from_float(a)*decimal.Decimal.from_float(b)+decimal.Decimal.from_float(c))


def percentile(ordered, probability):
    at = (len(ordered) - 1) * probability
    return interpolate(ordered[math.floor(at)], ordered[math.ceil(at)], at % 1)


class CompensatedSum:
    def __init__(self):
        self.sum, self.correction, self.scaled = 0.0, 0.0, False

    def add(self, value):
        maximum = float.fromhex("0x1.fffffffffffffp+1023")
        if self.scaled:
            value /= maximum
        elif not math.isfinite(self.sum + value):
            self.scaled = True
            self.sum /= maximum
            self.correction /= maximum
            value /= maximum
        total = self.sum + value
        self.correction += ((self.sum - total) + value if abs(self.sum) >= abs(value)
                            else (value - total) + self.sum)
        self.sum = total
        if not math.isfinite(total) or not math.isfinite(self.correction):
            raise UnsupportedAnalysis("Aggregate exceeds finite numeric range")

    def finish(self, divisor=1):
        value = self.sum / divisor + self.correction / divisor
        if self.scaled:
            value *= float.fromhex("0x1.fffffffffffffp+1023")
        if not math.isfinite(value):
            raise UnsupportedAnalysis("Aggregate exceeds finite numeric range")
        return value


def canonical_number(value):
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float):
        if not math.isfinite(value):
            return str(value)
        # Rust Display uses shortest decimal notation, including integral floats.
        text = format(decimal.Decimal(repr(value)), "f")
        return text.rstrip("0").rstrip(".") if "." in text else text
    return str(value)


@dataclass
class Cell:
    value: object = None
    kind: str = "missing"
    canonical: str | None = None
    display: str | None = None
    zoned: bool = False
    unit: str | None = None


def _temporal_from_sidecar(value):
    kind = value["kind"]
    text = value.get("sourceDisplay") or value.get("display")
    if kind == "date":
        return (dt.date.fromisoformat(text) - dt.date(1970, 1, 1)).days, False
    unit = value.get("unit")
    if unit:
        factor = {"s": 10**9, "ms": 10**6, "us": 1000, "ns": 1}.get(unit)
        if factor is None:
            raise UnsupportedAnalysis("Unknown temporal unit")
        return int(text) * factor, bool(value.get("timezone"))
    if kind == "duration":
        raise UnsupportedAnalysis("Duration has no exact raw unit")
    # Parse fractional seconds independently from datetime's microsecond limit.
    import re
    match = re.fullmatch(r"(.{19})(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)?", text)
    if match is None:
        raise UnsupportedAnalysis("Timestamp has no exact ISO representation")
    base = dt.datetime.fromisoformat(match[1])
    suffix = match[3]
    if suffix:
        base = base.replace(tzinfo=dt.timezone.utc if suffix == "Z" else
                            dt.timezone(dt.timedelta(minutes=(1 if suffix[0] == "+" else -1) *
                                                    (int(suffix[1:3]) * 60 + int(suffix[4:6])))))
        base = base.astimezone(dt.timezone.utc).replace(tzinfo=None)
    elapsed = base - dt.datetime(1970, 1, 1)
    return ((elapsed.days * 86400 + elapsed.seconds) * 10**9 +
            int((match[2] or "").ljust(9, "0") or "0")), suffix is not None


def _cell(array, row, sidecar=None):
    import pyarrow as pa
    if sidecar is not None:
        value = json.loads(sidecar[row].as_py())
        state, kind = value["state"], value["kind"]
        if state not in ("valid", "empty"):
            return Cell()
        text = value.get("sourceDisplay")
        if text is None:
            text = value.get("display")
        if kind == "int":
            native = int(text)
        elif kind == "decimal":
            native = decimal.Decimal(text)
        elif kind == "float":
            native = float(text)
        elif kind in ("date", "timestamp", "duration"):
            native, zoned = _temporal_from_sidecar(value)
            return Cell(native, kind, text, value.get("display"), zoned, "days" if kind == "date" else "ns")
        elif kind in ("string", "boolean"):
            native = text
        else:
            return Cell()
        return Cell(native, kind, text, value.get("display"))
    scalar = array[row]
    if not scalar.is_valid:
        return Cell()
    ty = array.type
    if pa.types.is_timestamp(ty) or pa.types.is_duration(ty):
        ticks = scalar.cast(pa.int64()).as_py()
        nanos = ticks * {"s": 10**9, "ms": 10**6, "us": 1000, "ns": 1}[ty.unit]
        kind = "timestamp" if pa.types.is_timestamp(ty) else "duration"
        timezone = getattr(ty, "tz", None)
        if kind == "timestamp":
            seconds, fraction = divmod(nanos, 10**9)
            date = dt.datetime(1970, 1, 1, tzinfo=dt.timezone.utc) + dt.timedelta(seconds=seconds)
            if timezone:
                try:
                    date = date.astimezone(ZoneInfo(timezone))
                except (KeyError, ValueError):
                    raise UnsupportedAnalysis("Install tzdata for the saved timezone")
            precision = {"s": 0, "ms": 3, "us": 6, "ns": 9}[ty.unit]
            display = date.strftime("%Y-%m-%d %H:%M:%S")
            if precision:
                display += "." + f"{fraction:09d}"[:precision]
            if timezone:
                display += f" [{timezone}]"
        else:
            display = str(nanos)
        return Cell(nanos, kind, str(ticks), display, bool(timezone), "ns")
    value = scalar.as_py()
    if pa.types.is_date(ty):
        if isinstance(value, dt.datetime):
            value = value.date()
        return Cell((value - dt.date(1970, 1, 1)).days, "date", value.isoformat(), value.isoformat(), False, "days")
    if pa.types.is_integer(ty):
        return Cell(value, "int", str(value), str(value))
    if pa.types.is_decimal(ty):
        return Cell(value, "decimal", str(value), str(value))
    if pa.types.is_floating(ty):
        return Cell(value, "float", canonical_number(value), canonical_number(value))
    if pa.types.is_boolean(ty):
        text = "true" if value else "false"
        return Cell(value, "boolean", text, text)
    if pa.types.is_string(ty) or pa.types.is_large_string(ty) or pa.types.is_string_view(ty):
        return Cell(value, "string", value, value)
    return Cell()


class Excluded(Exception):
    def __init__(self, scale=False):
        self.scale = scale


def scaled(value, mode):
    if not math.isfinite(value):
        raise Excluded()
    if mode == "linear":
        return value
    if mode in ("log", "log10") and value > 0:
        return math.log(value) if mode == "log" else math.log10(value)
    if mode == "log1p" and value > -1:
        return math.log1p(value)
    raise Excluded(True)


def absolute(cell):
    if cell.kind not in ("int", "decimal", "float"):
        raise Excluded()
    value = float(cell.value)
    if not math.isfinite(value):
        raise Excluded()
    return value


class Axis:
    def __init__(self):
        self.origin, self.origin_kind, self.label, self.unit, self.zoned = None, None, None, None, False

    def coordinate(self, cell, mode="linear"):
        if cell.kind not in ("int", "decimal", "float", "date", "timestamp", "duration"):
            raise Excluded()
        if cell.kind == "float" and not math.isfinite(cell.value):
            raise Excluded()
        if mode != "linear":
            if cell.kind == "decimal" and mode == "log1p" and float(cell.value) <= -.5:
                with decimal.localcontext() as ctx:
                    ctx.prec = 300
                    delta = float(cell.value + 1)
                if delta > 0:
                    return math.log(delta)
                raise Excluded(True)
            return scaled(absolute(cell), mode)
        if self.origin_kind is None:
            offset = (cell.kind == "int" and abs(cell.value) >= 1 << 52)
            if cell.kind == "decimal":
                digits = str(cell.value).lstrip("+-").replace(".", "").lstrip("0")
                offset = len(digits) > 15
            if offset or cell.kind in ("date", "timestamp", "duration"):
                self.origin, self.origin_kind = cell.value, cell.kind
                self.label = cell.display if cell.kind in ("timestamp", "duration") else cell.canonical
                self.unit, self.zoned = cell.unit, cell.zoned
            else:
                self.origin_kind = "absolute"
        if self.origin_kind == "absolute":
            return absolute(cell)
        if self.origin_kind != cell.kind or self.zoned != cell.zoned:
            raise Excluded()
        with decimal.localcontext() as ctx:
            ctx.prec = 300
            value = float(cell.value - self.origin)
        if not math.isfinite(value):
            raise Excluded()
        return value

    def annotate(self, output, name):
        if self.origin_kind not in (None, "absolute"):
            output[name + "Origin"] = self.label
            if self.unit:
                output[name + "Unit"] = self.unit


def _column_indices(table, card):
    metadata = table.schema.metadata or {}
    saved = json.loads(metadata.get(b"data-viewer.notebook.columns.v1", b"null"))
    def resolve(ref):
        if ref is None:
            return None
        if saved is not None:
            matches = [i for i, col in enumerate(saved) if col["id"] == ref["columnId"]]
            if len(matches) != 1:
                raise UnsupportedAnalysis("Saved chart column is missing or ambiguous")
            return matches[0]
        ordinal = ref.get("ordinal")
        if not isinstance(ordinal, int) or not 0 <= ordinal < table.num_columns:
            raise UnsupportedAnalysis("Source chart column ordinal is unavailable")
        return ordinal
    return resolve


def _rows(table, card):
    resolve = _column_indices(table, card)
    x, y = resolve(card.get("x")), resolve(card.get("y"))
    if x is None:
        raise UnsupportedAnalysis("Select an X column")
    filt = card.get("filter")
    f = resolve(filt["column"]) if filt else None
    options = card.get("options", {})
    label = resolve(options.get("scatterLabel"))
    sidecars = (table.schema.metadata or {}).get(b"data-viewer.notebook.cell-sidecars.v1") == b"true"
    logical = len(json.loads((table.schema.metadata or {}).get(b"data-viewer.notebook.columns.v1", b"[]")))
    def read(batch, index, row):
        if index is None:
            return Cell()
        sidecar = batch.column(logical + index) if sidecars else None
        return _cell(batch.column(index), row, sidecar)
    position = card.get("_row_origin", 0)
    for batch in table.to_batches(max_chunksize=32768):
        for row in range(batch.num_rows):
            position += 1
            yield position, read(batch, x, row), read(batch, y, row), read(batch, f, row), read(batch, label, row)


def _group_label(cell):
    if cell.kind in ("timestamp", "duration"):
        return cell.display
    if cell.kind == "float" and not math.isfinite(cell.value):
        return None
    return cell.canonical


def _scan(table, card, output):
    filt = card.get("filter")
    for row, x, y, f, label in _rows(table, card):
        output["totalRows"] += 1
        if filt and f.canonical != filt["equals"]:
            output["filteredRows"] += 1
            continue
        yield row, x, y, label


def _exclude(output, error, count=1):
    output["excludedRows"] += count
    if error.scale:
        output["scaleExcludedRows"] += count


def _point(xaxis, yaxis, x, y, xs, ys):
    # Evaluate both axes, even on invalid rows: origin is first readable value.
    errors = []
    values = []
    for axis, cell, scale in ((xaxis, x, xs), (yaxis, y, ys)):
        try:
            values.append(axis.coordinate(cell, scale))
        except Excluded as error:
            errors.append(error)
    if errors:
        raise Excluded(all(e.scale for e in errors))
    return values


class ScatterTiles:
    def __init__(self):
        self.minimum = [math.inf, math.inf]
        self.maximum = [-math.inf, -math.inf]
        self.exponents = [-1074, -1074]
        self.counts = {}

    @staticmethod
    def exponent(value):
        return max(-1074, math.frexp(abs(value))[1] - 1) if value else -1074

    def add(self, point):
        shifts = []
        for axis, value in enumerate(point):
            self.minimum[axis] = min(self.minimum[axis], value)
            self.maximum[axis] = max(self.maximum[axis], value)
            span = self.maximum[axis] - self.minimum[axis]
            span_exp = (self.exponent(span) if math.isfinite(span) else
                        self.exponent(self.maximum[axis] / 2 - self.minimum[axis] / 2) + 1)
            key_exp = self.exponent(max(abs(self.minimum[axis]), abs(self.maximum[axis]))) - 52
            new = max(self.exponents[axis], span_exp - 5, key_exp)
            shifts.append(new - self.exponents[axis])
            self.exponents[axis] = new
        if any(shifts):
            old, self.counts = self.counts, {}
            for (ix, iy), count in old.items():
                key = (ix >> min(63, shifts[0]), iy >> min(63, shifts[1]))
                self.counts[key] = self.counts.get(key, 0) + count
        key = tuple(math.floor(value / math.ldexp(1., exponent))
                    for value, exponent in zip(point, self.exponents))
        self.counts[key] = self.counts.get(key, 0) + 1

    def finish(self):
        result = []
        for (ix, iy), count in sorted(self.counts.items()):
            edges = []
            for axis, key in enumerate((ix, iy)):
                width = math.ldexp(1., self.exponents[axis])
                edges.extend([max(key * width, self.minimum[axis]),
                              min((key + 1) * width, self.maximum[axis])])
            result.append([*edges, float(count)])
        return result


def _histogram_edges(values_min, values_max, count, options, fixed):
    low, high = values_min, values_max
    if options and options.get("mode") == "width":
        width = options["width"]
        if not math.isfinite(width) or width <= 0:
            raise UnsupportedAnalysis("Histogram width must be finite and positive")
        edges = [low]
        for i in range(1, MAX_BINS + 1):
            edge = fused_multiply_add(width,float(i),low)
            if fixed and edge >= high:
                edges.append(high)
                return edges
            if not math.isfinite(edge) or edge <= edges[-1]:
                raise UnsupportedAnalysis("Histogram edges cannot be represented")
            if edge >= high or (math.nextafter(edge, math.inf) == high and high - edge <= width * 4 * math.ulp(1.)):
                edges.append(high if edge < high else edge)
                return edges
            edges.append(edge)
        raise UnsupportedAnalysis("Histogram width requires more than 48 bins")
    if low == high:
        return [low, high]
    bins = options["count"] if options else min(MAX_BINS, max(1, math.ceil(math.sqrt(count))))
    if not isinstance(bins, int) or not 1 <= bins <= MAX_BINS:
        raise UnsupportedAnalysis("Histogram count must be 1..48")
    edges = [interpolate(low, high, i / bins) for i in range(bins + 1)]
    unique = list(dict.fromkeys(edges))
    if options and len(unique) != bins + 1:
        raise UnsupportedAnalysis("Histogram count exceeds axis precision")
    return unique


def _distribution(values, count, minimum, maximum, card, output):
    ordered = sorted(values.values)
    summary = [minimum, percentile(ordered, .25), percentile(ordered, .5), percentile(ordered, .75), maximum]
    result = {"count": count, "summary": summary, "sampleCount": len(ordered),
              "whiskers": [minimum, maximum], "outlierCount": 0, "outliers": []}
    output["sampled"] |= values.sampled
    if not values.sampled and len(ordered) <= 128:
        result["observations"] = ordered
    if card["kind"] == "violin" and len(ordered) >= 2 and minimum != maximum:
        sample = [ratio(v, minimum, maximum) for v in ordered]
        mean = sum(sample) / len(sample)
        sigma = math.sqrt(sum((x - mean)**2 for x in sample) / (len(sample) - 1))
        bandwidth = max(1.06 * sigma * len(sample)**-.2, 1/128) * card.get("options", {}).get("violinBandwidth", 1)
        if not .25 <= card.get("options", {}).get("violinBandwidth", 1) <= 4:
            raise UnsupportedAnalysis("Violin bandwidth must be .25..4")
        heights = [sum(math.exp(-.5 * ((i / 40 - v) / bandwidth)**2) for v in sample) for i in range(41)]
        peak = max(heights)
        result["density"] = [[interpolate(minimum, maximum, i / 40), height / peak] for i, height in enumerate(heights)]
    return result


def _directory(output, entries):
    output["groupCount"] = len(entries)
    output["groupDirectory"] = {"total": len(entries), "offset": 0, "entries": entries[:MAX_GROUPS]}


def _envelope(points, slots, extent=None, visit_order=None):
    if not slots:
        return [], []
    low, high = extent if extent is not None else (min(p[0] for p in points), max(p[0] for p in points))
    groups = {}
    for point in points:
        index = min(slots - 1, int(ratio(point[0], low, high) * slots))
        if index not in groups:
            groups[index] = [point, point, point, point, point[3]]
        else:
            group = groups[index]
            if (point[0], point[2]) < (group[0][0], group[0][2]):
                group[0] = point
            if (point[0], point[2]) > (group[1][0], group[1][2]):
                group[1] = point
            if point[1] < group[2][1] or (visit_order and point[1] == group[2][1] and visit_order(point) < visit_order(group[2])):
                group[2] = point
            if point[1] > group[3][1] or (visit_order and point[1] == group[3][1] and visit_order(point) < visit_order(group[3])):
                group[3] = point
            group[4] += point[3]
    retained, buckets = {}, []
    for index, group in sorted(groups.items()):
        for p in group[:4]:
            retained[p[2]] = p
        buckets.append([interpolate(low, high, index / slots), interpolate(low, high, (index + 1) / slots), group[2][1], group[3][1], float(group[4])])
    return sorted(retained.values(), key=lambda p: (p[0], p[2])), buckets


def _calc_overview(table, card, line_range=None, line_index_extent=None):
    """Recalculate with app algorithms; returns ChartData, not a Plotly object.

    Rows remain in Arrow order. Bounded reservoirs and explicit summaries match
    the app. The Python environment owns the input table's memory independently.
    """
    kind = card.get("kind")
    if kind not in ("scatter", "line", "histogram", "box", "violin", "bar"):
        raise UnsupportedAnalysis("Select one of the six supported chart kinds")
    opts = card.get("options", {})
    xs, ys = opts.get("xScale", "linear"), opts.get("yScale", "linear")
    if xs not in ("linear", "log", "log10", "log1p") or ys not in ("linear", "log", "log10", "log1p"):
        raise UnsupportedAnalysis("Unknown axis transform")
    output = dict(totalRows=0, validRows=0, excludedRows=0, filteredRows=0,
                  scaleExcludedRows=0, groupsTruncated=False, sampled=False)
    xaxis, yaxis = Axis(), Axis()
    if kind == "scatter":
        sample, tiles, extent = Reservoir(MAX_POINTS), None, None
        for row, x, y, label in _scan(table, card, output):
            try:
                point = _point(xaxis, yaxis, x, y, xs, ys)
            except Excluded as error:
                _exclude(output, error)
                continue
            output["validRows"] += 1
            if extent is None:
                extent = [point[0], point[0], point[1], point[1]]
            else:
                extent = [min(extent[0], point[0]), max(extent[1], point[0]), min(extent[2], point[1]), max(extent[3], point[1])]
            if sample.seen >= MAX_POINTS:
                if tiles is None:
                    tiles = ScatterTiles()
                    for p, _ in sample.values:
                        tiles.add(p)
                tiles.add(point)
            def bounded(text):
                encoded=(text or "").encode("utf8")
                return text or "" if len(encoded)<=128 else encoded[:125].decode("utf8",errors="ignore")+"…"
            detail = {"row": row, "x": bounded(x.display if x.kind in ("timestamp", "duration") else x.canonical), "y": bounded(y.display if y.kind in ("timestamp", "duration") else y.canonical)}
            if label.canonical is not None:
                detail["label"] = bounded(label.canonical)
            sample.add((point, detail))
        output.update(points=[p for p, _ in sample.values], pointDetails=[d for _, d in sample.values], sampled=sample.sampled)
        if extent is not None:
            output["scatterExtent"] = extent
        if tiles:
            output["scatterTiles"] = tiles.finish()
    elif kind == "histogram":
        fixed = opts.get("histogramRange")
        minimum, maximum, cache = math.inf, -math.inf, []
        if fixed:
            output["histogramOutside"] = {"below": 0, "above": 0}
        def eligible():
            for _, x, _, _ in _scan(table, card, output):
                try:
                    value = xaxis.coordinate(x, xs)
                except Excluded as error:
                    _exclude(output, error)
                    continue
                if fixed:
                    if xaxis.origin_kind != "absolute":
                        raise UnsupportedAnalysis("Fixed histogram range requires an absolute axis")
                    side = "below" if value < fixed["min"] else "above" if value > fixed["max"] else None
                    if side:
                        output["histogramOutside"][side] += 1
                        output["excludedRows"] += 1
                        continue
                output["validRows"] += 1
                yield value
        for value in eligible():
            minimum, maximum = min(minimum, value), max(maximum, value)
            if len(cache) < MAX_POINTS:
                cache.append(value)
        if fixed:
            minimum, maximum = fixed["min"], fixed["max"]
        if not output["validRows"] and not fixed:
            output["bins"] = []
        else:
            edges = _histogram_edges(minimum, maximum, output["validRows"], opts.get("histogram"), bool(fixed))
            counts = [0] * (len(edges) - 1)
            if output["validRows"] <= MAX_POINTS:
                iterator = iter(cache)
            else:
                def second_pass():
                    filt = card.get("filter")
                    for _, x, _, f, _ in _rows(table, card):
                        if filt and f.canonical != filt["equals"]:
                            continue
                        try:
                            value = xaxis.coordinate(x, xs)
                        except Excluded:
                            continue
                        if fixed and not fixed["min"] <= value <= fixed["max"]:
                            continue
                        yield value
                iterator = second_pass()
            for value in iterator:
                counts[min(len(counts) - 1, max(0, bisect.bisect_right(edges, value) - 1))] += 1
            output["bins"] = [{"start": edges[i], "end": edges[i + 1], "count": count} for i, count in enumerate(counts)]
    elif kind in ("box", "violin"):
        groups, retained = {}, {}
        for _, x, y, _ in _scan(table, card, output):
            label = _group_label(x)
            if label is None or len(label.encode("utf8")) > 256:
                output["excludedRows"] += 1
                continue
            try:
                value = yaxis.coordinate(y, ys)
            except Excluded as error:
                _exclude(output, error)
                continue
            if label not in groups:
                if len(groups) >= MAX_CATEGORIES:
                    raise UnsupportedAnalysis("Distribution exceeds 65,536 groups")
                if len(groups) < MAX_GROUPS:
                    retained[label] = [Reservoir(MAX_SAMPLES), math.inf, -math.inf]
                groups[label] = 0
            groups[label] += 1
            if label in retained:
                sample, low, high = retained[label]
                sample.add(value)
                retained[label][1:] = min(low, value), max(high, value)
            output["validRows"] += 1
        output["groupsTruncated"] = len(groups) > MAX_GROUPS
        _directory(output, [{"label": label, "count": count} for label, count in sorted(groups.items())])
        results = {}
        for label, (sample, low, high) in sorted(retained.items()):
            result = _distribution(sample, groups[label], low, high, card, output)
            result["label"] = label
            results[label] = result
        # A second source-order scan uses sample quartile fences but exact counts.
        if opts.get("whiskers", "iqr") != "minmax":
            trackers = {}
            for label, result in results.items():
                low, q1, _, q3, high = result["summary"]
                radius = 1.5 * (q3 - q1)
                fences = [q1 - radius, q3 + radius]
                if low < fences[0] or high > fences[1]:
                    trackers[label] = [fences, [math.inf, -math.inf], Reservoir(MAX_OUTLIERS), [math.inf, -math.inf]]
            if trackers:
                filt = card.get("filter")
                for _, x, y, f, _ in _rows(table, card):
                    if filt and f.canonical != filt["equals"]:
                        continue
                    label = _group_label(x)
                    if label not in trackers:
                        continue
                    try:
                        value = yaxis.coordinate(y, ys)
                    except Excluded:
                        continue
                    fences, endpoints, sample, extrema = trackers[label]
                    if value < fences[0] or value > fences[1]:
                        sample.add(value)
                        extrema[:] = min(extrema[0], value), max(extrema[1], value)
                    else:
                        endpoints[:] = min(endpoints[0], value), max(endpoints[1], value)
                for label, (_, endpoints, sample, extrema) in trackers.items():
                    if endpoints[0] > endpoints[1]:
                        raise UnsupportedAnalysis("Distribution has no finite whisker endpoints")
                    values = sorted(sample.values)
                    if sample.sampled:
                        values[0], values[-1] = extrema
                        output["sampled"] = True
                    results[label].update(whiskers=endpoints, outlierCount=sample.seen, outliers=values)
        output["groups"] = list(results.values())
    elif kind == "bar":
        bar = opts.get("bar")
        aggregate = (bar or {}).get("aggregate", "sum" if card.get("y") else "count")
        groups, total = {}, CompensatedSum()
        for _, x, y, _ in _scan(table, card, output):
            label = _group_label(x)
            try:
                value = absolute(y) if card.get("y") else 1.
                if label is None or len(label.encode("utf8")) > 256:
                    raise Excluded()
            except Excluded as error:
                _exclude(output, error)
                continue
            if label not in groups:
                if len(groups) >= MAX_CATEGORIES:
                    raise UnsupportedAnalysis("Bar chart exceeds 65,536 categories")
                groups[label] = [0, CompensatedSum()]
            groups[label][0] += 1
            if aggregate != "count":
                groups[label][1].add(value)
            if bar and aggregate == "sum":
                total.add(value)
            output["validRows"] += 1
        entries = [{"label": label, "count": count, "value": float(count) if aggregate == "count" else value.finish(count if aggregate == "mean" else 1)} for label, (count, value) in sorted(groups.items())]
        sort = (bar or {}).get("sort", "category")
        if sort in ("asc", "desc"):
            entries.sort(key=lambda e: ((1 if sort == "asc" else -1) * e["value"], e["label"]))
        limit = (bar or {}).get("limit", MAX_GROUPS)
        if not 1 <= limit <= MAX_GROUPS:
            raise UnsupportedAnalysis("Bar limit must be 1..32")
        if bar:
            if aggregate == "count":
                output["barTotal"] = float(output["validRows"])
            elif aggregate == "sum":
                output["barTotal"] = total.finish()
        else:
            output["groupsTruncated"] = len(entries) > MAX_GROUPS
        output["groups"] = entries[:limit]
        _directory(output, entries)
    else:
        # Stable X order, source-order tie-break, UTC-aligned exact time buckets.
        line = opts.get("line", {})
        aggregate, bucket = line.get("aggregate", "raw"), line.get("bucketSeconds")
        if aggregate not in ("raw", "sum", "mean"):
            raise UnsupportedAnalysis("Unknown line aggregate")
        groups, points = {}, []
        minimum_x,maximum_x=math.inf,-math.inf
        for row, x, y, _ in _scan(table, card, output):
            try:
                if aggregate == "raw":
                    xx, yy = _point(xaxis, yaxis, x, y, xs, ys)
                    if line_range is not None and not line_range[0] <= xx <= line_range[1]:
                        continue
                    minimum_x,maximum_x=min(minimum_x,xx),max(maximum_x,xx)
                    if len(points)<MAX_POINTS:
                        points.append([xx, yy, row, 1])
                    output["validRows"] += 1
                else:
                    xx = xaxis.coordinate(x, xs)
                    yy = absolute(y)
                    key = x.value
                    if bucket is not None:
                        if x.kind not in ("date", "timestamp", "duration"):
                            raise UnsupportedAnalysis("Time buckets require a temporal X axis")
                        nanos = bucket * 10**9
                        rounded = round(nanos)
                        if not math.isfinite(nanos) or rounded < 1 or abs(nanos - rounded) > nanos * math.ulp(1.) * 2:
                            raise UnsupportedAnalysis("Time bucket is not whole positive nanoseconds")
                        factor = NANOS_PER_DAY if x.kind == "date" else 1
                        key = (x.value * factor // rounded) * rounded
                        xx = float(key - xaxis.origin * factor) / factor
                    if key not in groups:
                        if len(groups) >= MAX_CATEGORIES:
                            raise UnsupportedAnalysis("Line exceeds 65,536 distinct X values")
                        groups[key] = [xx, row, 0, CompensatedSum()]
                    group = groups[key]
                    group[2] += 1
                    group[3].add(yy)
            except Excluded as error:
                _exclude(output, error)
        if aggregate != "raw":
            for xx, row, count, total in groups.values():
                try:
                    yy = scaled(total.finish(count if aggregate == "mean" else 1), ys)
                except Excluded as error:
                    _exclude(output, error, count)
                    continue
                output["validRows"] += count
                if line_range is None or line_range[0] <= xx <= line_range[1]:
                    points.append([xx, yy, row, count])
        if line_range is not None:
            # Range detail counts only included records; invalid/outside/filter
            # diagnostics remain available in the separately computed overview.
            if aggregate != "raw":
                output["validRows"] = sum(p[3] for p in points)
            output.update(totalRows=output["validRows"], excludedRows=0,
                          scaleExcludedRows=0, filteredRows=0)
            minimum_x,maximum_x=line_range
        points.sort(key=lambda p: (p[0], p[2]))
        if aggregate=="raw" and output["validRows"]>MAX_POINTS:
            def second_line_scan():
                filt=card.get("filter")
                for row,x,y,f,_ in _rows(table,card):
                    if filt and f.canonical!=filt["equals"]:
                        continue
                    try:
                        xx,yy=_point(xaxis,yaxis,x,y,xs,ys)
                    except Excluded:
                        continue
                    if line_range is not None and not line_range[0] <= xx <= line_range[1]:
                        continue
                    yield [xx,yy,row,1]
            order=(lambda p:(min(255,int(ratio(p[0],*line_index_extent)*256)),p[2])) if line_index_extent is not None else None
            points,buckets=_envelope(second_line_scan(),MAX_POINTS//4,(minimum_x,maximum_x),order)
            output["sampled"]=True
        elif len(points) > MAX_POINTS:
            points, buckets = _envelope(points, MAX_POINTS // 4, line_range)
            output["sampled"] = True
        else:
            _, buckets = _envelope(points, MAX_POINTS // 4 if line_range is not None else min(len(points), MAX_POINTS // 4), line_range) if points else ([], [])
        output.update(points=[p[:2] for p in points], lineBuckets=buckets)
    xaxis.annotate(output, "x")
    yaxis.annotate(output, "y")
    return output


def _saved_detail(card):
    # Only the captured native inspection range changes included ChartData.
    # Percentage-only local zoom uses the renderer's saved domain; deriving
    # detail from data min/max would invent a different computation.
    return card.get("semanticDetail")


def _range_chart(table, card, overview, detail):
    kind, options = card["kind"], card.get("options", {})
    if detail.get("kind") != "range" or kind not in ("scatter", "line", "histogram"):
        raise UnsupportedAnalysis("This inspection mode requires an explicit group-detail calculation; clear semanticDetail to recalculate the overview")
    x = detail["x"]
    y = detail.get("y")
    for bounds in (x, y):
        if bounds is not None and (len(bounds) != 2 or not all(math.isfinite(v) for v in bounds) or bounds[0] > bounds[1]):
            raise UnsupportedAnalysis("Inspection bounds must be ordered finite coordinates")
    if kind == "line":
        original=overview.get("points",[])
        return _calc_overview(table, card, line_range=x,line_index_extent=[original[0][0],original[-1][0]] if original else None)
    output = dict(totalRows=0, validRows=0, excludedRows=0, filteredRows=0,
                  scaleExcludedRows=0, groupsTruncated=False, sampled=False)
    for key in ("xOrigin", "yOrigin", "xUnit", "yUnit"):
        if key in overview:
            output[key] = overview[key]
    if kind == "histogram" and options.get("histogram", {}).get("mode") == "width":
        bins = overview.get("bins", [])
        selected = [b for i,b in enumerate(bins) if b["start"] <= x[1] and (b["end"] > x[0] or (i+1 == len(bins) and b["end"] == x[0]))]
        output.update(bins=selected, totalRows=sum(b["count"] for b in selected), validRows=sum(b["count"] for b in selected))
        return output
    xs, ys = options.get("xScale", "linear"), options.get("yScale", "linear")
    def points():
        xa, ya = Axis(), Axis()
        filt = card.get("filter")
        for row, xx, yy, ff, label in _rows(table, card):
            if filt and ff.canonical != filt["equals"]:
                continue
            try:
                xy = _point(xa,ya,xx,yy,xs,ys) if kind == "scatter" else [xa.coordinate(xx,xs),0.]
            except Excluded:
                continue
            fixed = options.get("histogramRange")
            if kind == "histogram" and fixed and not fixed["min"] <= xy[0] <= fixed["max"]:
                continue
            if not x[0] <= xy[0] <= x[1] or (y is not None and not y[0] <= xy[1] <= y[1]):
                continue
            yield row, xy, xx, yy, label
    if kind == "histogram":
        bins=overview.get("bins",[])
        if not bins or bins[0]["start"] > x[1] or bins[-1]["end"] < x[0]:
            output["bins"]=[]
            return output
        count=sum(1 for _ in points())
        edges=_histogram_edges(max(bins[0]["start"],x[0]), min(bins[-1]["end"],x[1]), count, options.get("histogram"), False)
        counts=[0]*(len(edges)-1)
        for _,xy,_,_,_ in points():
            counts[min(len(counts)-1,max(0,bisect.bisect_right(edges,xy[0])-1))]+=1
        output.update(totalRows=count,validRows=count,bins=[{"start":edges[i],"end":edges[i+1],"count":n} for i,n in enumerate(counts)])
        return output
    extent=overview.get("scatterExtent")
    if extent is None:
        output["points"]=[]
        return output
    y=y or extent[2:]
    # Rust's disk index visits 32x32 partitions in Y/X order. Determine each
    # record's traversal ordinal with two streaming passes. An out-of-order
    # reservoir update keeps the latest ordinal assigned to each slot, exactly
    # matching the disk traversal without retaining all selected points.
    def tile(xy):
        return min(31,int(ratio(xy[1],extent[2],extent[3])*32))*32+min(31,int(ratio(xy[0],extent[0],extent[1])*32))
    counts=[0]*1024
    for _,xy,_,_,_ in points():
        counts[tile(xy)]+=1
    offsets, total=[],0
    for n in counts:
        offsets.append(total)
        total+=n
    seen=[0]*1024
    slots=[None]*min(total,MAX_POINTS)
    density=ScatterTiles()
    def bounded(text):
        raw=(text or "").encode("utf8")
        return text or "" if len(raw)<=128 else raw[:125].decode("utf8",errors="ignore")+"…"
    for row,xy,xx,yy,label in points():
        t=tile(xy);seen[t]+=1;ordinal=offsets[t]+seen[t]
        target=ordinal-1 if ordinal<=MAX_POINTS else sample_hash(ordinal)%ordinal
        if target<MAX_POINTS and (slots[target] is None or slots[target][0]<ordinal):
            d={"row":row,"x":bounded(xx.display if xx.kind in ("timestamp","duration") else xx.canonical),"y":bounded(yy.display if yy.kind in ("timestamp","duration") else yy.canonical)}
            if label.canonical is not None:
                d["label"]=bounded(label.canonical)
            slots[target]=(ordinal,xy,d)
        if total>MAX_POINTS:
            density.add(xy)
    output.update(totalRows=total,validRows=total,sampled=total>MAX_POINTS,points=[p[1] for p in slots],pointDetails=[p[2] for p in slots],scatterExtent=[*x,*y])
    if total>MAX_POINTS:
        output["scatterTiles"]=density.finish()
    return output


def calc_chart(table, card, *, extent="entire", row_origin=0):
    """Recalculate overview or the captured current inspection from typed data.

    row_origin is the saved block.selection.rowStart, not a Parquet row offset.
    Current scatter/line/histogram ranges rebuild detail from all included rows,
    preserving rare values absent from the overview sample.
    """
    if extent not in ("current", "entire") or not isinstance(row_origin,int) or row_origin < 0:
        raise UnsupportedAnalysis("Choose current/entire extent and a nonnegative integer row_origin")
    card=dict(card,_row_origin=row_origin)
    overview=_calc_overview(table,card)
    detail=_saved_detail(card) if extent=="current" else None
    return _range_chart(table,card,overview,detail) if detail else overview


def figure_from_data(data, card):
    """Plot explicitly computed data; no Plotly bin/KDE/quartile defaults."""
    import plotly.graph_objects as go
    kind, options = card["kind"], card.get("options", {})
    figure = go.Figure()
    category_axes={}
    fallback_domains={}
    if kind in ("scatter", "line"):
        points = data.get("points", [])
        xx, yy = ([p[0] for p in points], [p[1] for p in points])
        if kind == "scatter":
            details = data.get("pointDetails", [])
            custom = [[html.escape(str(d.get(k, ""))) for k in ("row", "x", "y", "label")] for d in details]
            figure.add_trace(go.Scattergl(x=xx, y=yy, mode="markers", marker={"size": options.get("appearance", {}).get("scatter", 5)}, customdata=custom or None, hovertemplate="row %{customdata[0]}<br>X %{customdata[1]}<br>Y %{customdata[2]}<br>%{customdata[3]}<extra></extra>" if custom else None))
            # Occupancy counts keep isolated source regions visible even if no
            # reservoir point was retained there.
            tiles = data.get("scatterTiles", [])
            if tiles:
                figure.add_trace(go.Scattergl(x=[(t[0]+t[1])/2 for t in tiles], y=[(t[2]+t[3])/2 for t in tiles], mode="markers", marker={"symbol":"square-open", "size":8,"color":"rgba(47,129,247,.45)"}, customdata=[int(t[4]) for t in tiles], hovertemplate="Source occupancy: %{customdata}<extra></extra>",name="Source occupancy"))
        else:
            gap = options.get("lineGap")
            if gap:
                nx, ny = [], []
                for i, (x, y) in enumerate(zip(xx, yy)):
                    if i and x - xx[i-1] > gap:
                        nx.append(None); ny.append(None)
                    nx.append(x); ny.append(y)
                xx, yy = nx, ny
            figure.add_trace(go.Scatter(x=xx, y=yy, mode="lines" if len(points)>4000 else "lines+markers", connectgaps=False, line={"width":options.get("appearance",{}).get("line",2)}))
    elif kind == "histogram":
        bins = data.get("bins", [])
        total = sum(b["count"] for b in bins)
        norm = options.get("histogramNormalization", "count")
        def height(b):
            if norm == "percent":
                return b["count"] / total * 100 if total else 0
            if norm == "density":
                return b["count"] / total / (b["end"] - b["start"]) if total and b["end"]>b["start"] else 0
            return b["count"]
        figure.add_trace(go.Bar(x=[(b["start"]+b["end"])/2 for b in bins],y=[height(b) for b in bins],width=[b["end"]-b["start"] or 1 for b in bins],customdata=[[b["start"],b["end"],b["count"]] for b in bins],hovertemplate="[%{customdata[0]}, %{customdata[1]}]<br>Count %{customdata[2]}<extra></extra>"))
        figure.update_layout(bargap=0)
        fallback_domains={"x":[bins[0]["start"],bins[-1]["end"]] if bins else None,"y":[0,max((height(b) for b in bins),default=0)]}
    else:
        groups = list(data.get("groups", []))
        captured_order=card.get("_categoryOrder")
        if captured_order is not None:
            if not isinstance(captured_order,list) or any(not isinstance(label,str) for label in captured_order) or len(set(captured_order))!=len(captured_order):
                raise UnsupportedAnalysis("CARD['_categoryOrder'] must be an explicit list of unique original labels")
            positions={label:i for i,label in enumerate(captured_order)}
            missing=[g["label"] for g in groups if g["label"] not in positions]
            if missing:
                raise UnsupportedAnalysis("New groups are missing from CARD['_categoryOrder']; edit that list explicitly before plotting: "+repr(missing[:8]))
            groups.sort(key=lambda group:positions[group["label"]])
        elif kind!="bar":
            raise UnsupportedAnalysis("Set CARD['_categoryOrder'] to the captured group labels in display order. The app uses locale collation; Python does not guess an ICU order")
        labels = [html.escape(g["label"]) for g in groups]
        if kind == "bar":
            horizontal = options.get("barOrientation", "horizontal") == "horizontal"
            values = [g["value"] for g in groups]
            arguments = dict(x=values,y=labels,orientation="h") if horizontal else dict(x=labels,y=values)
            total = data.get("barTotal")
            text = []
            for g in groups:
                parts=[]
                if options.get("barShowValues"):
                    parts.append(canonical_number(g["value"]))
                if options.get("barShowShare") and total:
                    parts.append(f"{g['value']/total*100:.2f}%")
                text.append(" · ".join(parts))
            figure.add_trace(go.Bar(**arguments,text=text,textposition="auto",width=options.get("appearance",{}).get("bar",60)/100))
            category_axis="y" if horizontal else "x"
            category_axes[category_axis]=(len(groups),horizontal)
            figure.update_layout(**{category_axis+"axis":{"categoryorder":"array","categoryarray":labels,"autorange":"reversed" if horizontal else True}})
        else:
            max_count = max((g["count"] for g in groups), default=1)
            densities=[]
            for group in groups:
                density=group.get("density",[])
                area=sum((b[0]-a[0])*(a[1]+b[1])/2 for a,b in zip(density,density[1:]))
                densities.append(area)
            minimum_area=min((a for a in densities if a>0),default=1)
            for i, group in enumerate(groups):
                summary=group["summary"]
                if kind == "box":
                    figure.add_trace(go.Box(x=[i],q1=[summary[1]],median=[summary[2]],q3=[summary[3]],lowerfence=[group.get("whiskers",summary[::4])[0]],upperfence=[group.get("whiskers",summary[::4])[1]],boxpoints=False,width=options.get("appearance",{}).get("box",55)/100,name=labels[i]))
                else:
                    density=group.get("density",[])
                    width=.42
                    mode=options.get("violinWidth","peak")
                    if mode=="count":
                        width*=group["count"]/max_count
                    elif mode=="area" and densities[i]>0:
                        width*=minimum_area/densities[i]
                    if density:
                        positions=[i-width*d[1] for d in density]+[i+width*d[1] for d in reversed(density)]
                        values=[d[0] for d in density]+[d[0] for d in reversed(density)]
                        figure.add_trace(go.Scatter(x=positions,y=values,fill="toself",mode="lines",name=labels[i],hovertemplate=labels[i]+"<br>Value %{y}<extra></extra>"))
                    figure.add_trace(go.Scatter(x=[i-.1,i+.1],y=[summary[2],summary[2]],mode="lines",name=labels[i]+" median",showlegend=False))
                if group.get("observations"):
                    observations=group["observations"]
                    figure.add_trace(go.Scattergl(x=[i+((sample_hash(j+1)%101)/100-.5)*.16 for j in range(len(observations))],y=observations,mode="markers",marker={"size":4,"opacity":.55},name=labels[i]+" observations",showlegend=False))
                if options.get("showOutliers",True) and group.get("outliers"):
                    figure.add_trace(go.Scattergl(x=[i]*len(group["outliers"]),y=group["outliers"],mode="markers",marker={"size":5,"symbol":"circle-open"},name=labels[i]+" outliers",showlegend=False))
            figure.update_xaxes(tickmode="array",tickvals=list(range(len(groups))),ticktext=labels)
            category_axes["x"]=(len(groups),False)
    def axis_title(which):
        ref=card.get(which) or {}
        title=html.escape(ref.get("name",which.upper()))
        if data.get(which+"Origin") is not None:
            title+=" (offset from "+html.escape(str(data[which+"Origin"]))+")"
        if data.get(which+"Unit"):
            title+=" ["+html.escape(data[which+"Unit"])+"]"
        scale=options.get(which+"Scale","linear")
        if scale!="linear":
            title+=" — "+scale+" transformed"
        return title
    figure.update_layout(title=html.escape(card.get("title",kind)),template="plotly_white",height=card.get("height",380),dragmode="zoom",xaxis_title=axis_title("x"),yaxis_title=axis_title("y"),showlegend=False)
    view=card.get("view")
    if view:
        for axis in ("x","y"):
            visible=view.get(axis,{})
            absolute_range="startValue" in visible and "endValue" in visible
            if not absolute_range and visible.get("start",0)==0 and visible.get("end",100)==100:
                continue
            if axis in category_axes:
                count,inverse=category_axes[axis]
                if not count:
                    continue
                start,end=([visible["startValue"],visible["endValue"]] if absolute_range else [(count-1)*visible["start"]/100,(count-1)*visible["end"]/100])
                # ECharts OrdinalScale.parse uses Math.round, not bankers' round.
                first,last=max(0,math.floor(start+.5)),min(count-1,math.floor(end+.5))
                bounds=[first-.5,last+.5]
                if inverse:
                    bounds.reverse()
            elif absolute_range:
                bounds=[visible["startValue"],visible["endValue"]]
            else:
                domain=card.get("plotDomain")
                if domain is not None:
                    if len(domain)!=4 or not all(math.isfinite(v) for v in domain):
                        raise UnsupportedAnalysis("Saved plotDomain must contain four finite coordinates")
                    low,high=domain[:2] if axis=="x" else domain[2:]
                elif fallback_domains.get(axis) is not None:
                    low,high=fallback_domains[axis]
                else:
                    raise UnsupportedAnalysis("Percentage zoom on numeric "+axis+" needs the captured CARD['plotDomain'] or explicit startValue/endValue; Python does not guess the app's rendered axis extent")
                a,b=visible["start"]/100,visible["end"]/100
                bounds=[low*(1-a)+high*a,low*(1-b)+high*b]
            if not all(math.isfinite(v) for v in bounds):
                raise UnsupportedAnalysis("Saved plot zoom coordinates must be finite")
            figure.update_layout(**{axis+"axis_range":bounds})
    return figure


def replot(table, card, *, extent="entire", row_origin=0):
    """Edit a portable card dictionary and rerun this cell to change analysis."""
    data=calc_chart(table,card,extent=extent,row_origin=row_origin)
    return figure_from_data(data,card),data
