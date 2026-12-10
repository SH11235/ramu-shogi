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

fn main() {
    check_rshogi_rev();
    tauri_build::build()
}
