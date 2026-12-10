use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

const RSHOGI_SOURCE_PREFIX: &str = "git+https://github.com/SH11235/rshogi.git";

/// Cargo.lock に載った rshogi の git の commit をすべて集める。
fn rshogi_commits(lock_path: &Path) -> BTreeSet<String> {
    let lock = std::fs::read_to_string(lock_path)
        .unwrap_or_else(|error| panic!("{} を読めません: {error}", lock_path.display()));
    lock.lines()
        .filter_map(|line| line.strip_prefix("source = \"")?.strip_suffix('"'))
        .filter(|source| source.starts_with(RSHOGI_SOURCE_PREFIX))
        .map(|source| {
            source
                .rsplit_once('#')
                .map_or(source, |(_, commit)| commit)
                .to_owned()
        })
        .collect()
}

// desktop と Wasm (packages/rust-core) は別の workspace で rshogi の rev を別々に書くため、
// 片方だけ上げると盤面のルールや棋譜の扱いが食い違う。両方の Cargo.lock が同じ commit を指すことを確かめる
fn check_rshogi_rev() {
    let manifest_dir = PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let locks = [
        manifest_dir.join("Cargo.lock"),
        manifest_dir.join("../../../packages/rust-core/Cargo.lock"),
    ];
    let mut commits = BTreeSet::new();
    for lock in &locks {
        println!("cargo:rerun-if-changed={}", lock.display());
        commits.extend(rshogi_commits(lock));
    }
    if commits.len() != 1 {
        panic!(
            "apps/desktop/src-tauri と packages/rust-core の Cargo.lock で rshogi の rev が揃っていません: {commits:?}。\
             両方の Cargo.toml の rev を同じ値にしてください"
        );
    }
}

fn main() {
    check_rshogi_rev();
    tauri_build::build()
}
