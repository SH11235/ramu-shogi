//! 出力先どうしの重なりを比べるための、パスの正規化と包含の判定。

use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};

/// 存在する所までを実体に解決し、その先は字面でつなぐ。
pub fn normalize(path: &Path) -> PathBuf {
    let parts: Vec<Component<'_>> = path.components().collect();
    let (mut normalized, resolved_parts) = (0..=parts.len())
        .rev()
        .find_map(|count| {
            let prefix: PathBuf = parts[..count].iter().collect();
            Some((prefix.canonicalize().ok()?, count))
        })
        .unwrap_or((PathBuf::new(), 0));
    for part in &parts[resolved_parts..] {
        match part {
            Component::ParentDir => {
                normalized.pop();
            }
            Component::CurDir => {}
            other => normalized.push(other),
        }
    }
    normalized
}

fn same_name(a: &OsStr, b: &OsStr) -> bool {
    if cfg!(any(windows, target_os = "macos")) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

fn name_starts_with(name: &OsStr, prefix: &OsStr) -> bool {
    let (name, prefix) = (name.to_string_lossy(), prefix.to_string_lossy());
    if cfg!(any(windows, target_os = "macos")) {
        name.to_lowercase().starts_with(&prefix.to_lowercase())
    } else {
        name.starts_with(&*prefix)
    }
}

/// `path` が `dir` と同じか、その配下にあるか。両方とも正規化済みの前提。
pub fn is_within(path: &Path, dir: &Path) -> bool {
    let mut path_parts = path.components();
    dir.components().all(|part| {
        path_parts
            .next()
            .is_some_and(|other| same_name(other.as_os_str(), part.as_os_str()))
    })
}

/// 読み書きの先。`prefix` は「この文字列で始まる名前のファイル群」(分割の出力)。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    pub path: PathBuf,
    pub prefix: bool,
}

impl Target {
    pub fn new(path: &str, prefix: bool) -> Self {
        Self {
            path: normalize(Path::new(path)),
            prefix,
        }
    }

    /// prefix として、`other` (かその上位のディレクトリ) を名前の前方一致で含むか。
    fn covers_by_name(&self, other: &Path) -> bool {
        let (Some(parent), Some(stem)) = (self.path.parent(), self.path.file_name()) else {
            return false;
        };
        is_within(other, parent)
            && other
                .components()
                .nth(parent.components().count())
                .is_some_and(|part| name_starts_with(part.as_os_str(), stem))
    }

    pub fn overlaps(&self, other: &Target) -> bool {
        is_within(&self.path, &other.path)
            || is_within(&other.path, &self.path)
            || (self.prefix && self.covers_by_name(&other.path))
            || (other.prefix && other.covers_by_name(&self.path))
    }
}

/// `path` か、その存在する最も近い上位のディレクトリがある場所の空き。
pub fn available_bytes(path: &Path) -> Option<u64> {
    let mut existing = path;
    while !existing.exists() {
        existing = existing.parent()?;
    }
    imp::available_bytes(existing)
}

#[cfg(unix)]
mod imp {
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    pub fn available_bytes(path: &Path) -> Option<u64> {
        let path = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
        // SAFETY: 全部の欄が整数なので、0 で埋めた値は有効。
        let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
        // SAFETY: NUL で終わるパスと、書き込み先の `stat` を渡す。
        if unsafe { libc::statvfs(path.as_ptr(), &mut stat) } != 0 {
            return None;
        }
        (stat.f_bavail as u64).checked_mul(stat.f_frsize as u64)
    }
}

#[cfg(windows)]
mod imp {
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    pub fn available_bytes(path: &Path) -> Option<u64> {
        let dir = if path.is_dir() { path } else { path.parent()? };
        let wide: Vec<u16> = dir
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let mut available = 0u64;
        // SAFETY: NUL で終わるパスと、書き込み先の `available` を渡す。使わない出力は null。
        let ok = unsafe {
            GetDiskFreeSpaceExW(
                wide.as_ptr(),
                &mut available,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        (ok != 0).then_some(available)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ramu-tools-paths-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn normalize_resolves_what_exists_and_appends_the_rest() {
        let dir = temp_dir("normalize");
        std::fs::create_dir_all(dir.join("real")).unwrap();
        let odd = dir
            .join("real")
            .join("..")
            .join("real")
            .join("new")
            .join("out.psv");
        assert_eq!(
            normalize(&odd),
            dir.join("real").join("new").join("out.psv")
        );
        assert_eq!(
            normalize(&dir.join("a").join("..").join("b")),
            dir.join("b")
        );
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("real"), dir.join("link")).unwrap();
            assert_eq!(
                normalize(&dir.join("link").join("x")),
                dir.join("real").join("x")
            );
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn overlap_is_equality_or_containment_by_whole_names() {
        let dir = temp_dir("overlap");
        let target =
            |name: &str, prefix: bool| Target::new(dir.join(name).to_str().unwrap(), prefix);
        let file = target("out/a.psv", false);
        assert!(file.overlaps(&target("out/a.psv", false)));
        assert!(file.overlaps(&target("out", false)));
        assert!(target("out", false).overlaps(&file));
        assert!(!file.overlaps(&target("out/a.psv.bak", false)));
        assert!(!file.overlaps(&target("out2", false)));
        assert!(!file.overlaps(&target("ou", false)));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn prefix_overlaps_names_that_start_with_it() {
        let dir = temp_dir("prefix");
        let target =
            |name: &str, prefix: bool| Target::new(dir.join(name).to_str().unwrap(), prefix);
        let split = target("out/part_", true);
        assert!(split.overlaps(&target("out/part_000.psv", false)));
        assert!(target("out/part_000.psv", false).overlaps(&split));
        assert!(split.overlaps(&target("out/part_tmp/chunk", false)));
        assert!(split.overlaps(&target("out", false)));
        assert!(split.overlaps(&target("out/part_x", true)));
        assert!(split.overlaps(&target("out/pa", true)));
        assert!(!split.overlaps(&target("out/other_000.psv", false)));
        assert!(!split.overlaps(&target("out/other_", true)));
        assert!(!split.overlaps(&target("elsewhere/part_000.psv", false)));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn free_space_is_reported_for_a_path_that_does_not_exist_yet() {
        let dir = temp_dir("space");
        assert!(available_bytes(&dir.join("not").join("yet").join("out.psv")).is_some());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
