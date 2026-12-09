// Included only in notebook::tests. Extends the existing array; no runtime code.
struct ParameterFixture {
    reader: Arc<Rows>,
    path: std::path::PathBuf,
    columns: Vec<SnapshotColumn>,
}
impl ParameterFixture {
    fn new(directory:&Path,name:&str,columns:Vec<SnapshotColumn>,rows:Vec<Vec<DataValue>>)->Self{
        let path=directory.join(format!("{name}.parquet"));
        let reader=Arc::new(Rows{columns:columns.iter().map(|column|column.name.clone()).collect(),rows});
        let source=notebook_snapshot::memory_snapshot(&columns,&reader.rows).unwrap();
        notebook_snapshot::write_parquet(&source,&path,&(0..columns.len()).collect::<Vec<_>>(),&columns,None,&AtomicBool::new(false),&mut |_|Ok(())).unwrap();
        Self{reader,path,columns}
    }
    fn reference(&self,index:usize)->serde_json::Value{
        let column=&self.columns[index];serde_json::json!({"datasetId":"parameter-fixture","columnId":column.id,"ordinal":index,"name":column.name,"logicalType":column.logical_type})
    }
    fn record(&self,cases:&mut Vec<serde_json::Value>,name:&str,kind:&str,axes:(usize,Option<usize>),options:serde_json::Value,filter:Option<(usize,&str)>){
        let (x,y)=axes;
        let mut request=serde_json::json!({"requestId":format!("parameters-{name}"),"source":{"kind":"file","documentId":"parameter-oracle","sessionId":name},"kind":kind,"x":self.columns[x].name});
        if let Some(y)=y{request["y"]=serde_json::json!(self.columns[y].name);}
        for (key,value) in options.as_object().unwrap(){request[key]=if key=="scatterLabel"{serde_json::json!(self.columns[value["ordinal"].as_u64().unwrap() as usize].name)}else{value.clone()};}
        if let Some((index,equals))=filter{request["filter"]=serde_json::json!({"columnId":self.columns[index].name,"equals":equals});}
        let parsed:ChartRequest=serde_json::from_value(request).unwrap();let data=ChartStore::default().compute(&parsed,Some(self.reader.clone())).unwrap();
        let card=serde_json::json!({"id":"parameter-card","title":name,"kind":kind,"x":self.reference(x),"y":y.map(|index|self.reference(index)),"filter":filter.map(|(index,equals)|serde_json::json!({"column":self.reference(index),"equals":equals})),"options":options,"height":380,"view":null});
        cases.push(serde_json::json!({"name":format!("parameters-{name}"),"path":self.path.to_string_lossy(),"card":card,"data":data}));
    }
}
fn parameter_column(index:usize,name:&str,logical_type:&str)->SnapshotColumn{
    SnapshotColumn{id:format!("c{index}"),name:name.into(),logical_type:logical_type.into(),nullable:true}
}
fn append_parameter_oracles(directory:&Path,cases:&mut Vec<serde_json::Value>){
    let x=[-2.0,-1.0,-0.999999999999,0.0,0.1,0.5,1.0,2.0,3.0,5.0,9.0,10.0];
    let y=[-2.0,-1.0,-0.5,0.0,1.0,2.0,4.0,8.0,64.0,100.0,500.0,9000.0];
    let rows=(0..241).map(|index|vec![
        if index==13{DataValue::null()}else if index==17{DataValue::displayed(ValueKind::Float,"NaN")}else if index==18{DataValue::displayed(ValueKind::Float,"inf")}else{DataValue::displayed(ValueKind::Float,x[index%12].to_string())},
        if index==14{DataValue::null()}else if index==15{DataValue::invalid(ValueKind::Float,"bad","number","Not a number")}else{DataValue::displayed(ValueKind::Float,y[index%12].to_string())},
        if index==1{DataValue::null()}else if index==2{DataValue::empty("")}else{DataValue::displayed(ValueKind::String,if index==240{"Rare".into()}else{format!("Group{}",index%40)})}
    ]).collect();
    let mixed=ParameterFixture::new(directory,"parameters-mixed",vec![parameter_column(0,"x","Float64"),parameter_column(1,"y","Float64"),parameter_column(2,"category","Utf8")],rows);
    use serde_json::json as j;
    // Natural log and explicit numeric/category/empty filters were absent from
    // the original18. Every fixture also contains NULL/invalid and domain edges.
    mixed.record(cases,"scatter-log-filter-label","scatter",(0,Some(1)),j!({"xScale":"log","yScale":"log1p","scatterLabel":mixed.reference(2)}),Some((2,"Group1")));
    mixed.record(cases,"scatter-log10-numeric-filter","scatter",(0,Some(1)),j!({"xScale":"log10"}),Some((0,"2")));
    mixed.record(cases,"histogram-auto","histogram",(0,None),j!({}),None);
    mixed.record(cases,"histogram-width","histogram",(0,None),j!({"histogram":{"mode":"width","width":1.0}}),None);
    mixed.record(cases,"histogram-fixed-count-final-edge","histogram",(0,None),j!({"histogram":{"mode":"count","count":5},"histogramRange":{"min":0.0,"max":10.0}}),None);
    mixed.record(cases,"histogram-fixed-width-final-edge","histogram",(0,None),j!({"histogram":{"mode":"width","width":3.0},"histogramRange":{"min":0.0,"max":10.0}}),None);
    mixed.record(cases,"histogram-empty-category-filter","histogram",(0,None),j!({}),Some((2,"")));
    mixed.record(cases,"line-sum-repeated-x-filter","line",(0,Some(1)),j!({"line":{"aggregate":"sum"}}),Some((2,"Group2")));
    mixed.record(cases,"line-mean-repeated-x-log1p","line",(0,Some(1)),j!({"line":{"aggregate":"mean"},"yScale":"log1p"}),None);
    mixed.record(cases,"line-raw-filter-log","line",(0,Some(1)),j!({"xScale":"log10","yScale":"log"}),Some((2,"Group1")));
    mixed.record(cases,"box-minmax-log10","box",(2,Some(1)),j!({"whiskers":"minmax","yScale":"log10"}),None);
    mixed.record(cases,"box-iqr-log1p","box",(2,Some(1)),j!({"yScale":"log1p"}),None);
    mixed.record(cases,"violin-bandwidth-min-log","violin",(2,Some(1)),j!({"violinBandwidth":0.25,"yScale":"log"}),None);
    mixed.record(cases,"violin-bandwidth-max-filter","violin",(2,Some(1)),j!({"violinBandwidth":4.0,"yScale":"log1p"}),Some((2,"Group2")));
    mixed.record(cases,"bar-count-all-group-directory","bar",(2,None),j!({"bar":{"aggregate":"count","sort":"category","limit":32}}),None);
    mixed.record(cases,"bar-mean-minimum-eight","bar",(2,Some(1)),j!({"bar":{"aggregate":"mean","sort":"asc","limit":8}}),None);
    mixed.record(cases,"bar-mean-maximum-one","bar",(2,Some(1)),j!({"bar":{"aggregate":"mean","sort":"desc","limit":1}}),None);

    let ticks=[-3_000_000_001i64,-3_000_000_000,-1,0,1,2_999_999_999,3_000_000_000,3_000_000_001];
    let rows=(0..48).map(|index|{let tick=ticks[(index/2)%ticks.len()];vec![DataValue::converted(ValueKind::Timestamp,format!("tick {tick}"),tick.to_string()).with_source(tick.to_string()).with_temporal_metadata("ns",None),DataValue::displayed(ValueKind::Float,((index%7) as f64-1.0).to_string())]}).collect();
    let temporal=ParameterFixture::new(directory,"parameters-utc-ns",vec![parameter_column(0,"clock","Timestamp(Nanosecond, None)"),parameter_column(1,"value","Float64")],rows);
    temporal.record(cases,"line-utc-negative-sum-3seconds","line",(0,Some(1)),j!({"line":{"aggregate":"sum","bucketSeconds":3.0}}),None);
    temporal.record(cases,"line-utc-mean-nanosecond","line",(0,Some(1)),j!({"line":{"aggregate":"mean","bucketSeconds":0.000000001}}),None);
    temporal.record(cases,"line-utc-mean-halfsecond-log10","line",(0,Some(1)),j!({"line":{"aggregate":"mean","bucketSeconds":0.5},"yScale":"log10"}),None);
    let dates=["1969-12-30","1969-12-31","1970-01-01","1970-01-02"];
    let rows=(0..16).map(|index|vec![DataValue::displayed(ValueKind::Date,dates[(index/2)%4]),DataValue::displayed(ValueKind::Float,((index%5) as f64).to_string())]).collect();
    let dates=ParameterFixture::new(directory,"parameters-utc-dates",vec![parameter_column(0,"day","Date32"),parameter_column(1,"value","Float64")],rows);
    dates.record(cases,"line-date-utc-mean-day-bucket","line",(0,Some(1)),j!({"line":{"aggregate":"mean","bucketSeconds":86400.0},"yScale":"log1p"}),None);
    let values=["-1.000000000000000001","-1.000000000000000000","-0.999999999999999999","-0.500000000000000000","0.000000000000000000","1.000000000000000001"];
    let rows=values.iter().enumerate().map(|(index,value)|vec![DataValue::displayed(ValueKind::Decimal,*value),DataValue::displayed(ValueKind::Float,(index+1).to_string())]).collect();
    let decimals=ParameterFixture::new(directory,"parameters-decimal-log",vec![parameter_column(0,"exact","Decimal128(38, 18)"),parameter_column(1,"value","Float64")],rows);
    decimals.record(cases,"scatter-decimal-log1p-domain","scatter",(0,Some(1)),j!({"xScale":"log1p"}),None);
}
