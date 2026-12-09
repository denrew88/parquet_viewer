//! Bound allocation-driving Compact Protocol lengths before the Parquet decoder.
//! This is a notebook import guard, not a claim to validate every codec bug.
use super::transaction::{check, io};
use crate::domain::DataError;
use parquet::arrow::arrow_reader::ParquetRecordBatchReaderBuilder;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
    sync::atomic::AtomicBool,
};

const FOOTER_BYTES: usize = 16 * 1024 * 1024;
const PAGE_HEADER_BYTES: usize = 64 * 1024;
const PAGE_BYTES: u64 = 8 * 1024 * 1024;
const PAGE_VALUES: u64 = 1_048_576;
const NODE_LIMIT: usize = 500_000;
const PAGE_LIMIT: usize = 1_000_000;

fn invalid(reason: impl std::fmt::Display) -> DataError {
    DataError::invalid_request(format!("Unsafe notebook Parquet metadata: {reason}"))
}
struct Compact<'a> {
    bytes: &'a [u8],
    at: usize,
    nodes: usize,
    page: bool,
    page_sizes: [Option<u64>; 2],
}
impl<'a> Compact<'a> {
    fn byte(&mut self) -> Result<u8, DataError> {
        let byte = *self
            .bytes
            .get(self.at)
            .ok_or_else(|| invalid("truncated Compact Protocol"))?;
        self.at += 1;
        Ok(byte)
    }
    fn varint(&mut self) -> Result<u64, DataError> {
        let mut value = 0u64;
        for shift in (0..70).step_by(7) {
            let byte = self.byte()?;
            if shift == 63 && byte > 1 {
                return Err(invalid("integer overflow"));
            }
            value |= u64::from(byte & 127) << shift;
            if byte & 128 == 0 {
                return Ok(value);
            }
        }
        Err(invalid("integer exceeds ten bytes"))
    }
    fn integer(&mut self) -> Result<i64, DataError> {
        let value = self.varint()?;
        Ok(((value >> 1) as i64) ^ (-((value & 1) as i64)))
    }
    fn charge(&mut self, count: u64) -> Result<(), DataError> {
        self.nodes = self
            .nodes
            .checked_add(usize::try_from(count).map_err(invalid)?)
            .filter(|n| *n <= NODE_LIMIT)
            .ok_or_else(|| invalid("metadata node/list budget exceeded"))?;
        Ok(())
    }
    fn structure(&mut self, depth: usize) -> Result<(), DataError> {
        if depth > 64 {
            return Err(invalid("metadata nesting limit exceeded"));
        }
        let mut field = 0i64;
        loop {
            let header = self.byte()?;
            if header == 0 {
                return Ok(());
            }
            let ty = header & 15;
            let delta = header >> 4;
            field = if delta == 0 {
                self.integer()?
            } else {
                field
                    .checked_add(delta as i64)
                    .ok_or_else(|| invalid("field ID overflow"))?
            };
            if !(1..=i16::MAX as i64).contains(&field) {
                return Err(invalid("invalid field ID"));
            }
            self.charge(1)?;
            if self.page
                && matches!(ty, 4..=6)
                && ((depth == 0 && matches!(field, 2 | 3))
                    || (depth == 1 && matches!(field, 1..=3)))
            {
                let value = self.integer()?;
                if value < 0 {
                    return Err(invalid("negative page size/value count"));
                }
                if depth == 0 {
                    self.page_sizes[(field - 2) as usize] = Some(value as u64);
                } else if value as u64 > PAGE_VALUES {
                    return Err(invalid(
                        "page value count exceeds bounded decoder allowance",
                    ));
                }
            } else {
                self.value(ty, depth, true)?;
            }
        }
    }
    fn value(&mut self, ty: u8, depth: usize, field: bool) -> Result<(), DataError> {
        if depth > 64 {
            return Err(invalid("Parquet metadata exceeds its depth budget."));
        }
        match ty {
            1 | 2 => {
                if !field && !matches!(self.byte()?, 1 | 2) {
                    return Err(invalid("invalid boolean"));
                }
            }
            3 => {
                self.byte()?;
            }
            4..=6 => {
                self.integer()?;
            }
            7 => {
                self.at = self
                    .at
                    .checked_add(8)
                    .filter(|v| *v <= self.bytes.len())
                    .ok_or_else(|| invalid("truncated double"))?;
            }
            8 => {
                let count = self.varint()?;
                if count > FOOTER_BYTES as u64 {
                    return Err(invalid("binary metadata length exceeds allowance"));
                }
                self.at = self
                    .at
                    .checked_add(count as usize)
                    .filter(|v| *v <= self.bytes.len())
                    .ok_or_else(|| invalid("truncated binary metadata"))?;
            }
            9 | 10 => {
                let header = self.byte()?;
                let count = if header >> 4 == 15 {
                    self.varint()?
                } else {
                    (header >> 4) as u64
                };
                self.charge(count)?;
                let element = header & 15;
                if element == 0 {
                    return Err(invalid("invalid list type"));
                }
                for _ in 0..count {
                    self.value(element, depth + 1, false)?;
                }
            }
            11 => {
                let count = self.varint()?;
                self.charge(
                    count
                        .checked_mul(2)
                        .ok_or_else(|| invalid("map overflow"))?,
                )?;
                if count > 0 {
                    let types = self.byte()?;
                    for _ in 0..count {
                        self.value(types >> 4, depth + 1, false)?;
                        self.value(types & 15, depth + 1, false)?;
                    }
                }
            }
            12 => self.structure(depth + 1)?,
            _ => return Err(invalid("unknown Compact Protocol type")),
        }
        Ok(())
    }
}

pub fn validate(path: &Path, cancel: &AtomicBool) -> Result<(), DataError> {
    check(cancel)?;
    let mut file = File::open(path).map_err(|e| io(path, e))?;
    let size = file.metadata().map_err(|e| io(path, e))?.len();
    if size < 12 {
        return Err(invalid("truncated file"));
    }
    let mut magic = [0; 4];
    file.read_exact(&mut magic).map_err(|e| io(path, e))?;
    if &magic != b"PAR1" {
        return Err(invalid("invalid file magic"));
    }
    let mut trailer = [0; 8];
    file.seek(SeekFrom::End(-8)).map_err(|e| io(path, e))?;
    file.read_exact(&mut trailer).map_err(|e| io(path, e))?;
    if &trailer[4..] != b"PAR1" {
        return Err(invalid("invalid footer magic"));
    }
    let footer = u32::from_le_bytes(trailer[..4].try_into().expect("fixed trailer")) as usize;
    if footer > FOOTER_BYTES || footer as u64 > size - 12 {
        return Err(invalid("footer length exceeds its allowance"));
    }
    let footer_start = size - 8 - footer as u64;
    let mut bytes = vec![0; footer];
    file.seek(SeekFrom::Start(footer_start))
        .map_err(|e| io(path, e))?;
    file.read_exact(&mut bytes).map_err(|e| io(path, e))?;
    let mut compact = Compact {
        bytes: &bytes,
        at: 0,
        nodes: 0,
        page: false,
        page_sizes: [None, None],
    };
    compact.structure(0)?;
    if compact.at != bytes.len() {
        return Err(invalid("unexpected footer data"));
    }
    drop(bytes);
    check(cancel)?;
    // Allocation-driving metadata lengths were checked without constructing
    // vectors. It is now safe to use the existing typed metadata decoder.
    let builder =
        ParquetRecordBatchReaderBuilder::try_new(file.try_clone().map_err(|e| io(path, e))?)
            .map_err(invalid)?;
    let metadata = builder.metadata();
    if metadata.file_metadata().num_rows() < 0
        || metadata.file_metadata().num_rows() as u64 > 9_007_199_254_740_991
        || metadata.file_metadata().schema_descr().num_columns() > 16_384
    {
        return Err(invalid("schema/row count exceeds bounds"));
    }
    let mut pages = 0usize;
    let mut buffer = vec![0; PAGE_HEADER_BYTES];
    for row_group in metadata.row_groups() {
        for column in row_group.columns() {
            check(cancel)?;
            if column.file_path().is_some_and(|path| !path.is_empty()) {
                return Err(invalid("external column files are not supported"));
            }
            let first = column
                .dictionary_page_offset()
                .unwrap_or(column.data_page_offset());
            let length = column.compressed_size();
            if first < 4 || length < 0 {
                return Err(invalid("invalid column chunk range"));
            }
            let mut at = first as u64;
            let end = at
                .checked_add(length as u64)
                .filter(|v| *v <= footer_start)
                .ok_or_else(|| invalid("column chunk escapes data area"))?;
            while at < end {
                check(cancel)?;
                pages += 1;
                if pages > PAGE_LIMIT {
                    return Err(invalid("page count exceeds allowance"));
                }
                file.seek(SeekFrom::Start(at)).map_err(|e| io(path, e))?;
                let count = (end - at).min(PAGE_HEADER_BYTES as u64) as usize;
                file.read_exact(&mut buffer[..count])
                    .map_err(|e| io(path, e))?;
                let mut header = Compact {
                    bytes: &buffer[..count],
                    at: 0,
                    nodes: 0,
                    page: true,
                    page_sizes: [None, None],
                };
                header.structure(0)?;
                let uncompressed =
                    header.page_sizes[0].ok_or_else(|| invalid("page has no uncompressed size"))?;
                let compressed =
                    header.page_sizes[1].ok_or_else(|| invalid("page has no compressed size"))?;
                if uncompressed > PAGE_BYTES || compressed > PAGE_BYTES + 1024 * 1024 {
                    return Err(invalid(
                        "page allocation exceeds the notebook's bounded decoder allowance",
                    ));
                }
                let next = at
                    .checked_add(header.at as u64)
                    .and_then(|v| v.checked_add(compressed))
                    .filter(|v| *v <= end && *v > at)
                    .ok_or_else(|| invalid("page range escapes column chunk"))?;
                at = next;
            }
        }
    }
    check(cancel)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn notebook_parquet_guard_limits_nested_collections_before_recursing() {
        let bytes = vec![0x19; 131]; // field LIST, then LIST-of-LIST, deliberately truncated
        let mut compact = Compact {
            bytes: &bytes,
            at: 0,
            nodes: 0,
            page: false,
            page_sizes: [None, None],
        };
        let error = compact.structure(0).unwrap_err();
        assert!(error.message.contains("depth budget"), "{}", error.message);
        assert!(compact.at < bytes.len());
    }
    #[test]
    fn notebook_parquet_guard_rejects_declared_list_bombs_before_decoder() {
        // Compact LIST field with an enormous declared element count and no
        // elements. No vector capacity is allocated from that declaration.
        let bytes = [0x19, 0xfc, 0xff, 0xff, 0xff, 0xff, 0x07, 0];
        let mut compact = Compact {
            bytes: &bytes,
            at: 0,
            nodes: 0,
            page: false,
            page_sizes: [None, None],
        };
        assert!(compact.structure(0).is_err());
    }
    #[test]
    fn notebook_parquet_guard_checks_page_allocations() {
        // PageHeader: type=0, uncompressed=INT_MAX, compressed=1, STOP.
        let bytes = [0x15, 0, 0x15, 0xfe, 0xff, 0xff, 0xff, 0x0f, 0x15, 2, 0];
        let mut compact = Compact {
            bytes: &bytes,
            at: 0,
            nodes: 0,
            page: true,
            page_sizes: [None, None],
        };
        compact.structure(0).unwrap();
        assert!(compact.page_sizes[0].unwrap() > PAGE_BYTES);
    }
}
