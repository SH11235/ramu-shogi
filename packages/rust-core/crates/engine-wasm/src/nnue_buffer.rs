use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::ptr;

// Web の NNUE インポート上限（app-core の NNUE_MAX_SIZE_BYTES）に合わせる。
const MAX_NNUE_SIZE: usize = 300 * 1024 * 1024;

#[derive(Default)]
pub(super) struct NnueBuffers {
    buffers: HashMap<usize, Vec<u8>>,
    allocated: usize,
}

impl NnueBuffers {
    pub(super) fn alloc(&mut self, len: usize, reclaim: impl FnOnce() -> bool) -> *mut u8 {
        self.alloc_with(len, reclaim, |bytes, len| {
            bytes.try_reserve_exact(len).is_ok()
        })
    }

    fn alloc_with(
        &mut self,
        len: usize,
        reclaim: impl FnOnce() -> bool,
        mut reserve: impl FnMut(&mut Vec<u8>, usize) -> bool,
    ) -> *mut u8 {
        if len == 0 || len > MAX_NNUE_SIZE - self.allocated {
            return ptr::null_mut();
        }

        let mut bytes = Vec::new();
        let mut try_allocate = || self.buffers.try_reserve(1).is_ok() && reserve(&mut bytes, len);
        if !try_allocate() && (!reclaim() || !try_allocate()) {
            return ptr::null_mut();
        }

        bytes.resize(len, 0);
        let ptr = bytes.as_mut_ptr();
        self.buffers.insert(ptr as usize, bytes);
        self.allocated += len;
        ptr
    }

    pub(super) fn take(&mut self, ptr: *mut u8, len: usize) -> Result<Vec<u8>, &'static str> {
        let Entry::Occupied(entry) = self.buffers.entry(ptr as usize) else {
            return Err("Unknown or already consumed NNUE buffer");
        };
        if entry.get().len() != len {
            return Err("NNUE buffer size mismatch");
        }

        let bytes = entry.remove();
        self.allocated -= bytes.len();
        Ok(bytes)
    }

    pub(super) fn clear(&mut self) {
        self.buffers.clear();
        self.allocated = 0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allocation_is_zero_initialized_and_consumed_once() {
        let mut buffers = NnueBuffers::default();
        let ptr = buffers.alloc(8, || false);
        assert!(!ptr.is_null());
        assert_eq!(buffers.take(ptr, 8).unwrap(), [0; 8]);
        assert!(buffers.take(ptr, 8).is_err());
        assert_eq!(buffers.allocated, 0);
    }

    #[test]
    fn invalid_pointer_or_length_preserves_the_live_buffer() {
        let mut buffers = NnueBuffers::default();
        let ptr = buffers.alloc(8, || false);
        assert!(buffers.take(ptr::null_mut(), 8).is_err());
        assert!(buffers.take(ptr.wrapping_add(1), 8).is_err());
        assert!(buffers.take(ptr, 0).is_err());
        assert!(buffers.take(ptr, 9).is_err());
        assert_eq!(buffers.take(ptr, 8).unwrap().len(), 8);
    }

    #[test]
    fn total_limit_accounts_for_multiple_live_buffers() {
        let mut buffers = NnueBuffers::default();
        assert!(buffers.alloc(0, || false).is_null());
        assert!(buffers.alloc(MAX_NNUE_SIZE + 1, || false).is_null());
        let first = buffers.alloc(8, || false);
        let second = buffers.alloc(8, || false);
        assert_ne!(first, second);
        assert_eq!(buffers.allocated, 16);
        assert!(buffers.alloc(MAX_NNUE_SIZE - 8, || false).is_null());
        drop(buffers.take(first, 8).unwrap());
        assert_eq!(buffers.allocated, 8);
        assert_eq!(buffers.take(second, 8).unwrap().len(), 8);
    }

    #[test]
    fn invalid_or_successful_allocation_does_not_reclaim_cache() {
        let mut buffers = NnueBuffers::default();
        for len in [0, MAX_NNUE_SIZE + 1] {
            assert!(buffers.alloc(len, || panic!("invalid length")).is_null());
        }
        let ptr = buffers.alloc(8, || panic!("already allocated"));
        assert!(!ptr.is_null());
        assert!(
            buffers
                .alloc(MAX_NNUE_SIZE, || panic!("exceeds remaining budget"))
                .is_null()
        );
        assert_eq!(buffers.take(ptr, 8).unwrap(), [0; 8]);
    }

    #[test]
    fn failed_allocation_reclaims_once_then_returns_zeroed_buffer() {
        let mut buffers = NnueBuffers::default();
        let recovered = std::cell::Cell::new(false);
        let mut attempts = 0;
        let ptr = buffers.alloc_with(
            8,
            || !recovered.replace(true),
            |bytes, len| {
                attempts += 1;
                recovered.get() && bytes.try_reserve_exact(len).is_ok()
            },
        );
        assert_eq!(attempts, 2);
        assert!(!ptr.is_null());
        assert_eq!(buffers.allocated, 8);
        assert_eq!(buffers.take(ptr, 8).unwrap(), [0; 8]);
        assert_eq!(buffers.allocated, 0);
    }

    #[test]
    fn failed_allocation_retries_only_after_reclaim_and_preserves_existing_buffer() {
        let mut buffers = NnueBuffers::default();
        let existing = buffers.alloc(4, || false);
        assert!(!existing.is_null());
        for (reclaimed, expected_attempts) in [(false, 1), (true, 2)] {
            let mut attempts = 0;
            let mut calls = 0;
            let ptr = buffers.alloc_with(
                8,
                || {
                    calls += 1;
                    reclaimed
                },
                |_, _| {
                    attempts += 1;
                    false
                },
            );
            assert!(ptr.is_null());
            assert_eq!(attempts, expected_attempts);
            assert_eq!(calls, 1);
            assert_eq!(buffers.allocated, 4);
        }
        assert_eq!(buffers.take(existing, 4).unwrap(), [0; 4]);
    }

    #[test]
    fn clear_releases_all_live_buffers_and_resets_the_budget() {
        let mut buffers = NnueBuffers::default();
        let first = buffers.alloc(8, || false);
        let second = buffers.alloc(16, || false);
        buffers.clear();
        assert!(buffers.take(first, 8).is_err());
        assert!(buffers.take(second, 16).is_err());
        assert_eq!(buffers.allocated, 0);
        assert!(!buffers.alloc(8, || false).is_null());
    }
}
