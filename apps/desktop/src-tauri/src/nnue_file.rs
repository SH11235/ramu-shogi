//! 評価関数ファイルの置き換えと、分割で受け取るときの合計サイズの上限。

use std::path::Path;

/// 受け取る評価関数ファイルの上限。Web 版の `NNUE_MAX_SIZE_BYTES` と揃える。
pub const NNUE_MAX_SIZE_BYTES: u64 = 300 * 1024 * 1024;

pub fn check_upload_size(current_len: u64, chunk_len: usize) -> Result<(), String> {
    let total = current_len.saturating_add(chunk_len as u64);
    if total > NNUE_MAX_SIZE_BYTES {
        return Err(format!(
            "NNUE file exceeds the size limit: {total} > {NNUE_MAX_SIZE_BYTES} bytes"
        ));
    }
    Ok(())
}

pub async fn discard_upload(temp_path: &Path, index_path: &Path) {
    let _ = tokio::fs::remove_file(temp_path).await;
    let _ = tokio::fs::remove_file(index_path).await;
}

/// 受け取り終えた一時ファイルで `dest_path` を置き換える。
///
/// 置き換え先を先に消さない。`std::fs::rename` は Windows でも
/// `MoveFileExW(MOVEFILE_REPLACE_EXISTING)` で既存のファイルを置き換えるので、
/// 改名に失敗しても既存の評価関数ファイルは残る。
pub async fn replace_with_upload(
    temp_path: &Path,
    index_path: &Path,
    dest_path: &Path,
) -> Result<(), String> {
    if let Err(e) = tokio::fs::rename(temp_path, dest_path).await {
        discard_upload(temp_path, index_path).await;
        return Err(format!("Failed to finalize NNUE file: {e}"));
    }
    let _ = tokio::fs::remove_file(index_path).await;
    Ok(())
}

/// `bytes` を `temp_path` に書いてから `dest_path` を置き換える。
///
/// 失敗したら `dest_path` は元のまま残し、書きかけの一時ファイルを消す。
pub async fn replace_with_bytes(
    temp_path: &Path,
    dest_path: &Path,
    bytes: &[u8],
) -> std::io::Result<()> {
    let mut result = tokio::fs::write(temp_path, bytes).await;
    if result.is_ok() {
        result = tokio::fs::rename(temp_path, dest_path).await;
    }
    if result.is_err() {
        let _ = tokio::fs::remove_file(temp_path).await;
    }
    result
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("nnue-file-test-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn path(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn size_limit_allows_exact_limit_and_rejects_more() {
        assert!(check_upload_size(NNUE_MAX_SIZE_BYTES - 10, 10).is_ok());
        assert!(check_upload_size(NNUE_MAX_SIZE_BYTES - 10, 11).is_err());
        assert!(check_upload_size(u64::MAX, 1).is_err());
    }

    #[tokio::test]
    async fn replaces_existing_file_with_same_id() {
        let dir = TempDir::new();
        let (temp, index, dest) = (dir.path("a.tmp"), dir.path("a.idx"), dir.path("a.nnue"));
        fs::write(&dest, b"old").unwrap();
        fs::write(&temp, b"new").unwrap();
        fs::write(&index, b"1").unwrap();

        replace_with_upload(&temp, &index, &dest).await.unwrap();

        assert_eq!(fs::read(&dest).unwrap(), b"new");
        assert!(!temp.exists());
        assert!(!index.exists());
    }

    #[tokio::test]
    async fn failed_rename_keeps_existing_file() {
        let dir = TempDir::new();
        let (temp, index, dest) = (dir.path("a.tmp"), dir.path("a.idx"), dir.path("a.nnue"));
        fs::write(&dest, b"old").unwrap();
        // 改名元が無いので、どの OS でも改名が失敗する。
        fs::write(&index, b"1").unwrap();

        assert!(replace_with_upload(&temp, &index, &dest).await.is_err());

        assert_eq!(fs::read(&dest).unwrap(), b"old");
        assert!(!index.exists());
    }

    #[tokio::test]
    async fn replaces_existing_file_with_bytes() {
        let dir = TempDir::new();
        let (temp, dest) = (dir.path("a.progress.tmp"), dir.path("a.progress"));
        fs::write(&dest, b"old").unwrap();

        replace_with_bytes(&temp, &dest, b"new").await.unwrap();

        assert_eq!(fs::read(&dest).unwrap(), b"new");
        assert!(!temp.exists());
    }

    #[tokio::test]
    async fn failed_replacement_with_bytes_leaves_no_temp_file() {
        let dir = TempDir::new();
        let (temp, dest) = (dir.path("a.progress.tmp"), dir.path("a.progress"));
        // 中身のあるディレクトリは、どの OS でもファイルで置き換えられない。
        fs::create_dir_all(dest.join("child")).unwrap();

        assert!(replace_with_bytes(&temp, &dest, b"new").await.is_err());

        assert!(!temp.exists());
        assert!(dest.join("child").exists());
    }

    /// 書き上げた直後の一時ファイルを、ウイルス対策ソフトなどが削除を許さずに
    /// 開いている状態を再現する。置き換え先は消せるが、改名は失敗する。
    #[cfg(windows)]
    #[tokio::test]
    async fn locked_upload_keeps_existing_file_on_windows() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 0x1;

        let dir = TempDir::new();
        let (temp, index, dest) = (dir.path("a.tmp"), dir.path("a.idx"), dir.path("a.nnue"));
        fs::write(&dest, b"old").unwrap();
        fs::write(&temp, b"new").unwrap();
        fs::write(&index, b"1").unwrap();
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(&temp)
            .unwrap();

        assert!(replace_with_upload(&temp, &index, &dest).await.is_err());
        drop(lock);

        assert_eq!(fs::read(&dest).unwrap(), b"old");
        assert!(!index.exists());
    }
}
