"""Focused tests for exported IO; no notebook output is fabricated."""
from pathlib import Path
from decimal import Decimal
import importlib.util
import json
import tempfile
import unittest
import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("analysis_io",ROOT/"src/notebook/python_io.py")
io=importlib.util.module_from_spec(spec);spec.loader.exec_module(io)


def select_included(sql, table):
    """Exercise the same visible register/extract/execute sequence as the cells."""
    connection=duckdb.connect(config={"enable_external_access":"false","autoload_known_extensions":"false","autoinstall_known_extensions":"false","allow_unsigned_extensions":"false"})
    try:
        reader=table.reader() if hasattr(table,"reader") else table.to_reader()
        connection.register("current_result",reader)
        statements=connection.extract_statements(sql)
        if len(statements)!=1 or str(statements[0].type).split(".")[-1]!="SELECT":
            raise ValueError("Only one read-only SELECT/WITH statement may execute")
        return connection.execute(sql).to_arrow_table()
    finally:
        connection.close()


class ExportIo(unittest.TestCase):
    def test_original_parquet_keeps_precision_duplicate_names_and_order(self):
        path=ROOT/".tmp/phase-26/fixtures/typed-boundary.parquet"
        stored=pq.ParquetFile(path)
        data=io.open_parquet(path,positions=[11,10,0,1,2,4,9],root=ROOT)
        table=data.reader().read_all()
        self.assertEqual(table.column(2)[1].as_py(),2**63-1)
        self.assertEqual(table.column(3)[1].as_py(),2**64-1)
        self.assertEqual(table.column(4)[2].as_py(),Decimal("9007199254740993.000000000000000001"))
        self.assertEqual(table.column(5).cast(pa.int64())[2].as_py(),1767225600123456790)
        self.assertIsNone(table.column(6)[0].as_py());self.assertEqual(table.column(6)[1].as_py(),"")
        self.assertEqual(data.column_mapping().iloc[0]["original_column"],"dup")
        self.assertNotEqual(table.schema.names[0],table.schema.names[1])

    def test_csv_exact_custom_settings_and_invalid_sidecar(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/"typed.csv";path.write_text("amount;label;day\n9.007.199.254.740.993,000000000000000001;;31-12-2026\ninvalid;NULL;bad\n",encoding="utf8")
            source={"rows":2,"delimiter":";","header":True,"columns":[{"position":0,"name":"amount","logicalType":"Decimal128(38,18)","parsing":{"decimalSeparator":",","thousandSeparator":".","failurePolicy":"preserveInvalid"}},{"position":1,"name":"label","logicalType":"Utf8"},{"position":2,"name":"day","logicalType":"Date32","parsing":{"temporalFormats":["DD-MM-YYYY"],"failurePolicy":"preserveInvalid"}}]}
            settings=Path(directory)/"typed.read.json";settings.write_text(json.dumps(source),encoding="utf8")
            data=io.open_csv(path,settings,root=directory)
            table=data._batches.slice(0,2)
            self.assertEqual(table.column(0)[0].as_py(),Decimal("9007199254740993.000000000000000001"))
            self.assertEqual(table.column(1)[0].as_py(),"");self.assertIsNone(table.column(1)[1].as_py())
            self.assertEqual(json.loads(table.column(3)[1].as_py())["state"],"invalid")
            self.assertEqual(str(table.column(2)[0].as_py()),"2026-12-31")
            self.assertEqual(list(data.frame().columns),["amount","label","day"])

    def test_sql_relative_paths_and_read_only_policy(self):
        table=pa.table({"amount":pa.array([1,2,3],type=pa.int64())})
        result=select_included("SELECT sum(amount) AS total FROM current_result",table)
        self.assertEqual(result.column(0)[0].as_py(),6)
        with self.assertRaises(ValueError):select_included("COPY current_result TO 'unapproved.csv'",table)
        with self.assertRaises(ValueError):io.relative(ROOT,"../outside.csv")
        with self.assertRaises(Exception):select_included("SELECT * FROM read_csv('C:/Windows/win.ini')",table)

    def test_repeated_wide_strings_remain_streamed(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/"dictionary.parquet"
            table=pa.table({"label":["repeated-"+"x"*1000]*25003})
            pq.write_table(table,path,row_group_size=25003,use_dictionary=True)
            lazy=io.open_parquet(path,root=directory)
            batches=list(lazy.reader())
            self.assertEqual(sum(batch.num_rows for batch in batches),25003)
            self.assertTrue(all(batch.nbytes <= 8*1024**2 for batch in batches))

    def test_csv_duration_clock_and_empty_match_native_contract(self):
        column={"name":"duration"};profile={"durationInputFormat":"daysClock","failurePolicy":"preserveInvalid"}
        value,state=io.convert("-2d 01:02:03.123456789",column,profile,pa.duration("ns"))
        self.assertEqual(value,-176523123456789);self.assertEqual(state["state"],"valid")
        for raw in ["2 01:02:03","24:00:00","00:99:00","00:00:99"]:
            self.assertEqual(io.convert(raw,column,profile,pa.duration("ns"))[1]["state"],"invalid",raw)
        value,state=io.convert("",column,profile,pa.duration("ns"))
        self.assertIsNone(value);self.assertEqual(state["state"],"empty")

    def test_csv_numeric_grammar_rejects_python_only_literals(self):
        for ty,raw in [(pa.int64(),"１２３"),(pa.uint64(),"-0"),(pa.float64(),"1_000"),(pa.float64()," 1"),(pa.float64(),"1e999"),(pa.decimal128(10,2),"1e2")]:
            self.assertEqual(io.convert(raw,{"name":"number"},{},ty)[1]["state"],"invalid",(ty,raw))
        value,state=io.convert("",{"name":"number"},{},pa.float64())
        self.assertIsNone(value);self.assertEqual(state["state"],"empty")

    def test_sql_unicode_names_keep_duckdb_ascii_case_identity(self):
        table=pa.table({"ß":[11],"ss":[22]})
        result=select_included('SELECT "ß", "ss" FROM current_result',table)
        self.assertEqual(result.column(0)[0].as_py(),11)
        self.assertEqual(result.column(1)[0].as_py(),22)

    def test_human_frame_projects_physical_positions_and_excludes_sidecars(self):
        import pandas as pd
        with tempfile.TemporaryDirectory() as directory:
            raw=pa.table({"c0":pa.array([9007199254740993,None],type=pa.int64()),"c1":pa.array([Decimal("9007199254740993.000000000000000001"),None],type=pa.decimal128(38,18)),"c2":["",None],"_dvnb_cell_0":["{}","{}"]})
            path=Path(directory)/"selected.parquet";pq.write_table(raw,path)
            data=io.open_parquet(path,positions=[1,0,2],names=["decimal_amount","integer_amount","label"],root=directory)
            result=data.frame()
            self.assertEqual(list(result.columns),["decimal_amount","integer_amount","label"])
            self.assertTrue(all(isinstance(dtype,pd.ArrowDtype) for dtype in result.dtypes))
            self.assertEqual(result.loc[0,"integer_amount"],9007199254740993)
            self.assertEqual(result.loc[0,"decimal_amount"],Decimal("9007199254740993.000000000000000001"))
            self.assertEqual(result.loc[0,"label"],"");self.assertTrue(pd.isna(result.loc[1,"label"]))
            self.assertNotIn("_dvnb_cell_0",result.columns)
            with self.assertRaisesRegex(ValueError,"not included"):
                data.frame(columns=["missing"])

    def test_readable_frame_keeps_ns_timezone_and_raw_hugeint(self):
        table=pa.table({"instant":pa.array([1767225600123456789],type=pa.timestamp("ns",tz="Asia/Seoul")),"huge":pa.array([Decimal("12345678901234567890123456789012345678")],type=pa.decimal128(38,0))})
        result=io.to_frame(table)
        self.assertEqual(str(result["instant"].dtype.pyarrow_dtype),"timestamp[ns, tz=Asia/Seoul]")
        self.assertEqual(result["instant"].array.__arrow_array__().cast(pa.int64())[0].as_py(),1767225600123456789)
        self.assertEqual(result.loc[0,"huge"],Decimal("12345678901234567890123456789012345678"))

    def test_sql_edit_changes_actual_schema_order_and_duplicate_aliases_explicitly(self):
        table=pa.table({"amount":[1,2],"customer":["A","B"]})
        first=io.to_frame(select_included("SELECT amount, customer FROM current_result",table))
        edited=io.to_frame(select_included("SELECT customer, amount + 1 AS increased FROM current_result",table))
        self.assertEqual(list(first.columns),["amount","customer"])
        self.assertEqual(list(edited.columns),["customer","increased"])
        self.assertEqual(edited["increased"].tolist(),[2,3])
        duplicates=pa.Table.from_arrays([pa.array([1]),pa.array([2]),pa.array([3]),pa.array([4])],names=["same","same","same__1",""])
        frame=io.to_frame(duplicates)
        self.assertEqual(list(frame.columns),["same__1_2","same__2","same__1","unnamed_column__1"])
        self.assertEqual(frame.iloc[0].tolist(),[1,2,3,4])

    def test_original_reader_can_be_registered_again_after_consumption(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/"orders.parquet";pq.write_table(pa.table({"amount":[1,2,3]}),path)
            source=io.open_parquet(path,root=directory)
            for _ in range(2):
                self.assertEqual(select_included("SELECT sum(amount) AS total FROM current_result",source).column(0)[0].as_py(),6)


if __name__=="__main__":unittest.main()
