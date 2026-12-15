//! `runner.lock` の OS のファイルロック。runner が生きている間だけ握る。

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;

use crate::files::LOCK_FILE;

/// 取れたら握ったままのファイルを返す。他のプロセスが握っていれば `None`。
pub fn acquire(job_dir: &Path) -> io::Result<Option<File>> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(job_dir.join(LOCK_FILE))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(TryLockError::WouldBlock) => Ok(None),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

#[derive(Debug)]
pub enum LockProbe {
    /// だれも握っていない (lock のファイルがまだ無い場合を含む)。
    Free,
    Held,
    /// 競合以外の理由で確かめられなかった。
    Failed(io::Error),
}

/// 握れるかを確かめ、握れたらすぐ放す。lock のファイルは作らない。
pub fn probe(job_dir: &Path) -> LockProbe {
    let file = match OpenOptions::new()
        .read(true)
        .write(true)
        .open(job_dir.join(LOCK_FILE))
    {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return LockProbe::Free,
        Err(error) => return LockProbe::Failed(error),
    };
    match file.try_lock() {
        Ok(()) => {
            let _ = file.unlock();
            LockProbe::Free
        }
        Err(TryLockError::WouldBlock) => LockProbe::Held,
        Err(TryLockError::Error(error)) => LockProbe::Failed(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_tells_free_from_held() {
        let dir = std::env::temp_dir().join(format!("ramu-tools-lock-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        assert!(matches!(probe(&dir), LockProbe::Free));
        assert!(!dir.join(LOCK_FILE).exists());

        let held = acquire(&dir).unwrap().unwrap();
        assert!(matches!(probe(&dir), LockProbe::Held));
        assert!(acquire(&dir).unwrap().is_none());
        drop(held);
        assert!(matches!(probe(&dir), LockProbe::Free));

        std::fs::remove_dir_all(dir).unwrap();
    }
}
