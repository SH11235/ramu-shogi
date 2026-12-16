use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

const RSHOGI_GIT_URL: &str = "https://github.com/SH11235/rshogi.git";

/// Cargo.lock に載った rshogi の git の commit を、重複を除いて集める。
fn rshogi_commits(lock_path: &Path) -> BTreeSet<String> {
    let lock = std::fs::read_to_string(lock_path)
        .unwrap_or_else(|error| panic!("{} を読めません: {error}", lock_path.display()));
    lock.lines()
        .filter_map(|line| line.strip_prefix("source = \"git+")?.strip_suffix('"'))
        .filter_map(|source| {
            let (url_and_query, commit) = source.rsplit_once('#')?;
            let url = url_and_query.split('?').next()?;
            (url == RSHOGI_GIT_URL).then(|| commit.to_owned())
        })
        .collect()
}

// desktop と Wasm (packages/rust-core) は別の workspace で rshogi の rev を別々に書くため、
// 片方だけ上げると盤面のルールや棋譜の扱いが食い違う。両方の Cargo.lock が同じ 1 つの commit を指すことを確かめる
fn check_rshogi_rev() {
    let manifest_dir = PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let locks = [
        manifest_dir.join("Cargo.lock"),
        manifest_dir.join("../../../packages/rust-core/Cargo.lock"),
    ];
    let commits_per_lock: Vec<BTreeSet<String>> = locks
        .iter()
        .map(|lock| {
            println!("cargo:rerun-if-changed={}", lock.display());
            rshogi_commits(lock)
        })
        .collect();
    let matches = commits_per_lock
        .iter()
        .all(|commits| commits.len() == 1 && *commits == commits_per_lock[0]);
    if !matches {
        panic!(
            "apps/desktop/src-tauri と packages/rust-core の Cargo.lock で rshogi の rev が 1 つに揃っていません: {commits_per_lock:?}。\
             両方の Cargo.toml の rev を同じ値にしてください"
        );
    }
}

const TOOLS_BUNDLE_DIR: &str = "tools-bundle";

// tauri.conf.json の resources が指す同梱物の置き場は git に入れないので、無ければ空で作る
// (指す先が無いと tauri-build が失敗する)。tauri-build は resources を target の下へ写すが、
// 元から消えたファイルを写しから消さない。開発の build が前の同梱物を拾わないよう、写しを先に消す。
fn prepare_tools_bundle() {
    let manifest_dir = PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let source = manifest_dir.join(TOOLS_BUNDLE_DIR);
    std::fs::create_dir_all(&source)
        .unwrap_or_else(|error| panic!("{} を作れません: {error}", source.display()));
    let out_dir = PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    // tauri-build と同じく、OUT_DIR の上の build ディレクトリの親を target の置き場とする。
    let copied = out_dir
        .ancestors()
        .find(|path| path.file_name() == Some(std::ffi::OsStr::new("build")))
        .and_then(Path::parent)
        .map(|target_dir| target_dir.join(TOOLS_BUNDLE_DIR));
    if let Some(copied) = copied
        && copied.exists()
    {
        std::fs::remove_dir_all(&copied)
            .unwrap_or_else(|error| panic!("{} を消せません: {error}", copied.display()));
    }
}

fn main() {
    check_rshogi_rev();
    prepare_tools_bundle();
    tauri_build::build()
}
