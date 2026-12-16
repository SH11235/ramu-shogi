//! 実行できるツールの置き場: 同梱物の写しと確認、外部のツール置き場、引数定義の取得と覚え。

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::capture::run_captured;
use crate::describe::{DESCRIBE_SCHEMA, Describe};
use crate::files::{SCHEMA, rename_with_retry, write_json_replace};

/// 外部のツール置き場で調べる実行ファイルの名前。
pub const TOOL_NAMES: [&str; 12] = [
    "tournament",
    "analyze_selfplay",
    "gensfen",
    "rescore_psv",
    "shuffle_psv",
    "split_psv",
    "merge_psv",
    "validate_psv",
    "psv_profile",
    "filter_teacher_data",
    "psv_dedup",
    "preprocess_psv",
];

pub const MANIFEST_FILE: &str = "manifest.json";
const INSTALL_RECORD_FILE: &str = "installed.json";
/// 同梱物に実行ファイルと並んで入る、manifest に載らない説明のテキスト。あれば一緒に写す。
pub const ATTACHED_FILES: [&str; 2] = ["SOURCE.txt", "LICENSE.txt"];
const REPAIR_LOCK_FILE: &str = ".repair.lock";
const BROKEN_PREFIX: &str = ".broken-";
const REPAIR_LOCK_WAIT: Duration = Duration::from_secs(30);
/// 同梱のエンジンが自動で読み、渡したオプションを上書きするファイル。
const FORBIDDEN_BUNDLE_FILES: [&str; 2] = ["engine_options.txt", "spsa.params"];
const DESCRIBE_TIMEOUT: Duration = Duration::from_secs(5);
const DESCRIBE_MAX_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Manifest {
    pub schema: u32,
    #[serde(default)]
    pub target: Option<String>,
    #[serde(default)]
    pub cpu: Option<String>,
    #[serde(default)]
    pub rshogi_commit: Option<String>,
    #[serde(default)]
    pub desktop_version: Option<String>,
    pub files: Vec<ManifestFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestFile {
    /// 実行ファイルの名前 (拡張子なし)。置かれるファイルの名前は、これに OS の拡張子を足したもの。
    pub name: String,
    /// `tool`・`engine`・`runner`
    pub kind: String,
    #[serde(default)]
    pub package: Option<String>,
    #[serde(default)]
    pub features: Vec<String>,
    pub sha256: String,
    pub bytes: u64,
}

pub fn executable_file_name(name: &str) -> String {
    format!("{name}{}", std::env::consts::EXE_SUFFIX)
}

pub fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex(&hasher.finalize()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Stamp {
    bytes: u64,
    modified_nanos: u64,
}

fn stamp(path: &Path) -> io::Result<Stamp> {
    let meta = fs::metadata(path)?;
    let modified = meta
        .modified()?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    Ok(Stamp {
        bytes: meta.len(),
        modified_nanos: modified.as_nanos() as u64,
    })
}

#[derive(Debug)]
pub struct InstalledBundle {
    pub bundle_id: String,
    pub dir: PathBuf,
    pub manifest: Manifest,
    /// 写したときのファイルの大きさと更新時刻。同じなら中身を確かめ直さない。
    verified: Mutex<HashMap<String, Stamp>>,
}

impl InstalledBundle {
    pub fn file(&self, kind: &str, name: Option<&str>) -> Option<&ManifestFile> {
        self.manifest
            .files
            .iter()
            .find(|file| file.kind == kind && name.is_none_or(|name| file.name == name))
    }

    /// 置き場の中身のうち manifest の一覧と合わないもの (余分なファイルと、無いファイル)。
    pub fn stray_files(&self) -> Result<Vec<String>, String> {
        mismatched_files(&self.dir, &self.manifest)
    }

    /// 置き場を同梱物 (`source`) から写し直す。今の置き場は別名に退避し、`discard_old` なら消す
    /// (そこから起動したプロセスがいないと呼ぶ側が確かめたとき)。退避した古い置き場も一緒に消す。
    pub fn reinstall(&self, source: &Path, discard_old: bool) -> Result<(), String> {
        let dist_root = self
            .dir
            .parent()
            .ok_or_else(|| "the bundle directory has no parent".to_owned())?;
        let _lock =
            crate::lock::acquire_within(&dist_root.join(REPAIR_LOCK_FILE), REPAIR_LOCK_WAIT)
                .map_err(|error| format!("failed to lock the tools directory: {error}"))?;
        if self.stray_files()?.is_empty() {
            self.reload_record();
            return Ok(());
        }
        let manifest_bytes = fs::read(source.join(MANIFEST_FILE))
            .map_err(|error| format!("failed to read the bundle manifest: {error}"))?;
        if hex(&Sha256::digest(&manifest_bytes))[..16] != self.bundle_id {
            return Err("the bundle changed while the app was running".to_owned());
        }
        let staged = stage_bundle(source, dist_root, &self.manifest, &manifest_bytes)?;
        let unique = UNIX_EPOCH.elapsed().unwrap_or_default().as_nanos();
        let aside = dist_root.join(format!(
            "{BROKEN_PREFIX}{}-{}-{unique}",
            self.bundle_id,
            std::process::id()
        ));
        if let Err(error) = rename_with_retry(&self.dir, &aside) {
            let _ = fs::remove_dir_all(&staged);
            return Err(format!(
                "{} has files not in the bundle and cannot be replaced: {error}",
                self.dir.display()
            ));
        }
        if let Err(error) = rename_with_retry(&staged, &self.dir) {
            let _ = fs::remove_dir_all(&staged);
            let _ = rename_with_retry(&aside, &self.dir);
            return Err(format!("failed to move the bundle into place: {error}"));
        }
        if discard_old {
            let old = fs::read_dir(dist_root).into_iter().flatten().flatten();
            for entry in old.filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(BROKEN_PREFIX)
            }) {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
        self.reload_record();
        Ok(())
    }

    fn reload_record(&self) {
        let record = read_record(&self.dir);
        *self
            .verified
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = record;
    }

    /// 使う前の確認。置き場に manifest に無いファイルがあれば使わない。大きさか更新時刻が記録と
    /// 違えば、sha256 を取り直す。
    pub fn verified_path(&self, file: &ManifestFile) -> Result<PathBuf, String> {
        let strays = self.stray_files()?;
        if !strays.is_empty() {
            return Err(format!(
                "{} does not match the bundle: {}",
                self.dir.display(),
                strays.join(", ")
            ));
        }
        let path = self.dir.join(executable_file_name(&file.name));
        let current = stamp(&path).map_err(|error| format!("{}: {error}", path.display()))?;
        let mut verified = self
            .verified
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if verified.get(&file.name) == Some(&current) {
            return Ok(path);
        }
        let actual = sha256_file(&path).map_err(|error| format!("{}: {error}", path.display()))?;
        if actual != file.sha256 || current.bytes != file.bytes {
            return Err(format!(
                "{} does not match the bundled file",
                path.display()
            ));
        }
        verified.insert(file.name.clone(), current);
        let _ = write_json_replace(&self.dir.join(INSTALL_RECORD_FILE), &*verified, false);
        Ok(path)
    }
}

/// 置き場の中身のうち manifest の一覧と合わないもの。Linux の実行ファイルは自分のディレクトリから
/// 共有ライブラリを探す (RUNPATH `$ORIGIN`) ので、余分に置かれたファイルが先に読まれる。
fn mismatched_files(dir: &Path, manifest: &Manifest) -> Result<Vec<String>, String> {
    let entries = fs::read_dir(dir).map_err(|error| format!("{}: {error}", dir.display()))?;
    let expected: Vec<String> = manifest
        .files
        .iter()
        .map(|file| executable_file_name(&file.name))
        .collect();
    let record_temp = format!("{INSTALL_RECORD_FILE}.tmp.");
    let mut seen = Vec::new();
    let mut mismatched = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| format!("{}: {error}", dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_file = entry.file_type().is_ok_and(|kind| kind.is_file());
        let known = expected.contains(&name)
            || [MANIFEST_FILE, INSTALL_RECORD_FILE].contains(&name.as_str())
            || ATTACHED_FILES.contains(&name.as_str())
            || name.starts_with(&record_temp);
        if known && is_file {
            seen.push(name);
        } else {
            mismatched.push(name);
        }
    }
    mismatched.extend(expected.into_iter().filter(|name| !seen.contains(name)));
    mismatched.sort();
    Ok(mismatched)
}

/// 前に写した置き場 (`dist/<bundle_id>/`) が、その `bundle_id` の manifest どおりの中身か。同梱元が
/// もう無い古い置き場の実行ファイルを使う前に確かめる。
pub fn check_copied_dir(dir: &Path, bundle_id: &str) -> Result<(), String> {
    let manifest_bytes =
        fs::read(dir.join(MANIFEST_FILE)).map_err(|error| format!("{}: {error}", dir.display()))?;
    if hex(&Sha256::digest(&manifest_bytes)).get(..16) != Some(bundle_id) {
        return Err(format!("{} is not the bundle {bundle_id}", dir.display()));
    }
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|error| format!("the bundle manifest is unreadable: {error}"))?;
    let mismatched = mismatched_files(dir, &manifest)?;
    if mismatched.is_empty() {
        Ok(())
    } else {
        Err(format!(
            "{} does not match its manifest: {}",
            dir.display(),
            mismatched.join(", ")
        ))
    }
}

/// `source` (アプリの resources の中の置き場) に `manifest.json` があれば、`dist_root/<bundle_id>/` へ
/// 写して返す。無ければ同梱物は無い。
pub fn install_bundle(source: &Path, dist_root: &Path) -> Result<Option<InstalledBundle>, String> {
    let manifest_bytes = match fs::read(source.join(MANIFEST_FILE)) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("failed to read the bundle manifest: {error}")),
    };
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|error| format!("the bundle manifest is unreadable: {error}"))?;
    if manifest.schema != SCHEMA {
        return Err(format!(
            "unsupported bundle manifest schema {}",
            manifest.schema
        ));
    }
    for file in &manifest.files {
        let plain = !file.name.is_empty()
            && file
                .name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
            && !file.name.starts_with('.');
        if !plain || FORBIDDEN_BUNDLE_FILES.contains(&file.name.as_str()) {
            return Err(format!(
                "the bundle manifest lists an unusable file name: {}",
                file.name
            ));
        }
    }
    let bundle_id = hex(&Sha256::digest(&manifest_bytes))[..16].to_owned();
    let dir = dist_root.join(&bundle_id);
    if !dir.join(MANIFEST_FILE).is_file() {
        copy_bundle(source, dist_root, &dir, &manifest, &manifest_bytes)?;
    }
    let verified = read_record(&dir);
    Ok(Some(InstalledBundle {
        bundle_id,
        dir,
        manifest,
        verified: Mutex::new(verified),
    }))
}

fn read_record(dir: &Path) -> HashMap<String, Stamp> {
    fs::read(dir.join(INSTALL_RECORD_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn copy_bundle(
    source: &Path,
    dist_root: &Path,
    dir: &Path,
    manifest: &Manifest,
    manifest_bytes: &[u8],
) -> Result<(), String> {
    let temp = stage_bundle(source, dist_root, manifest, manifest_bytes)?;
    let installed = match fs::rename(&temp, dir) {
        Ok(()) => Ok(()),
        // 別のアプリが同時に写し終えていれば、そちらを使う。
        Err(_) if dir.join(MANIFEST_FILE).is_file() => Ok(()),
        Err(error) => Err(format!("failed to move the bundle into place: {error}")),
    };
    let _ = fs::remove_dir_all(&temp);
    installed
}

/// `dist_root` の下の一時ディレクトリに全部写して確かめ、そのディレクトリを返す。
fn stage_bundle(
    source: &Path,
    dist_root: &Path,
    manifest: &Manifest,
    manifest_bytes: &[u8],
) -> Result<PathBuf, String> {
    let io_error = |what: &str, error: io::Error| format!("failed to {what}: {error}");
    fs::create_dir_all(dist_root).map_err(|error| io_error("create the tools directory", error))?;
    let unique = UNIX_EPOCH.elapsed().unwrap_or_default().as_nanos();
    let temp = dist_root.join(format!(".installing-{}-{unique}", std::process::id()));
    fs::create_dir(&temp).map_err(|error| io_error("create a staging directory", error))?;
    let staged = (|| {
        let mut record = HashMap::new();
        for file in &manifest.files {
            let file_name = executable_file_name(&file.name);
            let copied = temp.join(&file_name);
            fs::copy(source.join(&file_name), &copied)
                .map_err(|error| io_error(&format!("copy {file_name}"), error))?;
            let actual = sha256_file(&copied)
                .map_err(|error| io_error(&format!("hash {file_name}"), error))?;
            if actual != file.sha256 {
                return Err(format!("{file_name} does not match the bundle manifest"));
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&copied, fs::Permissions::from_mode(0o755))
                    .map_err(|error| io_error(&format!("mark {file_name} executable"), error))?;
            }
            let stamp =
                stamp(&copied).map_err(|error| io_error(&format!("inspect {file_name}"), error))?;
            record.insert(file.name.clone(), stamp);
        }
        for name in ATTACHED_FILES {
            let from = source.join(name);
            if from.is_file() {
                fs::copy(&from, temp.join(name))
                    .map_err(|error| io_error(&format!("copy {name}"), error))?;
            }
        }
        write_json_replace(&temp.join(INSTALL_RECORD_FILE), &record, true)
            .map_err(|error| io_error("record the installed files", error))?;
        // manifest は最後に置く。これがあることを「写し終えた」印にする。
        crate::files::write_replace(&temp.join(MANIFEST_FILE), manifest_bytes, true)
            .map_err(|error| io_error("write the bundle manifest", error))
    })();
    match staged {
        Ok(()) => Ok(temp),
        Err(error) => {
            let _ = fs::remove_dir_all(&temp);
            Err(error)
        }
    }
}

#[derive(Debug)]
pub struct LoadedDescribe {
    pub raw: Value,
    pub parsed: Describe,
}

/// 引数定義を、実行ファイルの sha256 とツールの名前を鍵にして覚える (同じ中身のファイルが別の名前で
/// 置かれていても、別のツールの定義を返さない)。
#[derive(Debug)]
pub struct DescribeCache {
    dir: PathBuf,
    memory: Mutex<HashMap<(String, String), Arc<LoadedDescribe>>>,
    hashes: Mutex<HashMap<PathBuf, (Stamp, String)>>,
}

impl DescribeCache {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            memory: Mutex::default(),
            hashes: Mutex::default(),
        }
    }

    /// `fresh` でなければ、大きさと更新時刻が前と同じとき、覚えている sha256 を返す。
    pub fn sha256(&self, program: &Path, fresh: bool) -> io::Result<String> {
        let current = stamp(program)?;
        let known = || {
            let hashes = self
                .hashes
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            hashes
                .get(program)
                .filter(|(known, _)| *known == current)
                .map(|(_, hash)| hash.clone())
        };
        if !fresh && let Some(hash) = known() {
            return Ok(hash);
        }
        let hash = sha256_file(program)?;
        self.hashes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(program.to_path_buf(), (current, hash.clone()));
        Ok(hash)
    }

    /// 使えない理由は文で返す (「この版は使えない」として一覧に出す)。
    pub fn load(
        &self,
        program: &Path,
        sha256: &str,
        expected_tool: &str,
    ) -> Result<Arc<LoadedDescribe>, String> {
        let mut memory = self
            .memory
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        // 名前は覚えのファイル名の一部になるので、ディレクトリをまたげる文字を通さない。
        let plain = !expected_tool.is_empty()
            && expected_tool
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'));
        if !plain {
            return Err(format!("unusable tool name: {expected_tool}"));
        }
        let key = (sha256.to_owned(), expected_tool.to_owned());
        if let Some(known) = memory.get(&key) {
            return Ok(Arc::clone(known));
        }
        let cached = self.dir.join(format!("{sha256}.{expected_tool}.json"));
        let from_disk = fs::read(&cached)
            .ok()
            .and_then(|bytes| check_describe(&bytes, expected_tool).ok());
        let loaded = match from_disk {
            Some(loaded) => loaded,
            None => {
                let bytes = ask_describe(program)?;
                let loaded = check_describe(&bytes, expected_tool)?;
                let _ = fs::create_dir_all(&self.dir);
                let _ = crate::files::write_replace(&cached, &bytes, false);
                loaded
            }
        };
        // 失敗は覚えない (一度の時間切れで、起動し直すまで使えなくなるのを避ける)。
        let loaded = Arc::new(loaded);
        memory.insert(key, Arc::clone(&loaded));
        Ok(loaded)
    }
}

fn ask_describe(program: &Path) -> Result<Vec<u8>, String> {
    let captured = run_captured(
        program,
        &["--describe-json".to_owned()],
        None,
        DESCRIBE_TIMEOUT,
        DESCRIBE_MAX_BYTES,
    )
    .map_err(|error| format!("failed to run --describe-json: {error}"))?;
    match captured.status {
        Some(status) if status.success() => Ok(captured.stdout),
        Some(status) => Err(format!("--describe-json failed ({status})")),
        None => Err("--describe-json timed out or printed too much".to_owned()),
    }
}

fn check_describe(bytes: &[u8], expected_tool: &str) -> Result<LoadedDescribe, String> {
    let raw: Value = serde_json::from_slice(bytes)
        .map_err(|error| format!("--describe-json did not print JSON: {error}"))?;
    let schema = raw.get("schema").and_then(Value::as_u64);
    if schema != Some(u64::from(DESCRIBE_SCHEMA)) {
        return Err(format!("unsupported argument definition schema {schema:?}"));
    }
    let parsed: Describe = serde_json::from_value(raw.clone())
        .map_err(|error| format!("the argument definition is unreadable: {error}"))?;
    if parsed.tool != expected_tool {
        return Err(format!(
            "the file is {} but describes itself as {}",
            expected_tool, parsed.tool
        ));
    }
    if !parsed.capabilities.runnable() {
        return Err("the tool lacks validate-only or job file support".to_owned());
    }
    Ok(LoadedDescribe { raw, parsed })
}

/// 外部のツール置き場にある、決まった名前の実行ファイル。
pub fn scan_external(dir: &Path) -> Vec<(&'static str, PathBuf)> {
    TOOL_NAMES
        .iter()
        .map(|name| (*name, dir.join(executable_file_name(name))))
        .filter(|(_, path)| path.is_file())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_hash_notices_a_change_that_keeps_size_and_time() {
        let dir = std::env::temp_dir().join(format!("ramu-tools-catalog-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let program = dir.join("tool");
        fs::write(&program, "first").unwrap();
        let modified = fs::metadata(&program).unwrap().modified().unwrap();
        let cache = DescribeCache::new(dir.join("cache"));
        let first = cache.sha256(&program, false).unwrap();

        fs::write(&program, "other").unwrap();
        File::options()
            .write(true)
            .open(&program)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        assert_eq!(cache.sha256(&program, false).unwrap(), first);
        let fresh = cache.sha256(&program, true).unwrap();
        assert_ne!(fresh, first);
        assert_eq!(cache.sha256(&program, false).unwrap(), fresh);

        let unusable = cache.load(&program, &fresh, "../escape").unwrap_err();
        assert!(unusable.contains("unusable tool name"));
        fs::remove_dir_all(dir).unwrap();
    }
}
