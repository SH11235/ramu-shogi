#!/usr/bin/env bash
set -euo pipefail

MODE=${1:-}

if [[ "$MODE" != "stg" && "$MODE" != "prod" ]]; then
  echo "Usage: $0 <stg|prod>" >&2
  exit 1
fi

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$REPO_ROOT"

if [[ "$MODE" == "prod" && "${GITHUB_ACTIONS:-}" != "true" ]]; then
  if [[ -n "$(git status --porcelain --untracked-files=all -- apps/web packages tooling scripts pnpm-lock.yaml package.json)" || "${ALLOW_LOCAL_RSHOGI:-}" == "1" ]]; then
    echo "本番の版を記録するには、配信対象がコミットどおりの作業ツリーを使用してください。" >&2
    exit 1
  fi
fi

RUST_LOCKFILE="packages/rust-core/Cargo.lock"
RUST_CARGO_CONFIG="packages/rust-core/.cargo/config.toml"

# 開発用の .cargo/config.toml (gitignore 対象) が rshogi-core をローカル checkout へ
# [patch.crates-io] で差し替えていると、Cargo.lock の版ではなく手元の rshogi の作業状態が
# そのまま配信される。意図して使う場合だけ ALLOW_LOCAL_RSHOGI=1 で許可する。
if [[ -f "$RUST_CARGO_CONFIG" ]] && grep -q '^\[patch' "$RUST_CARGO_CONFIG"; then
  if [[ "${ALLOW_LOCAL_RSHOGI:-}" != "1" ]]; then
    echo "$RUST_CARGO_CONFIG に [patch] があり、rshogi-core がローカルの checkout に差し替わります。" >&2
    echo "Cargo.lock の版で deploy するには [patch] を外してください (意図して使う場合は ALLOW_LOCAL_RSHOGI=1)。" >&2
    exit 1
  fi
  echo "WARNING: ALLOW_LOCAL_RSHOGI=1 のため、ローカルの rshogi checkout でビルドします。" >&2
fi

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

lockfile_hash_before=$(sha256_of "$RUST_LOCKFILE")

# Vite 共通 env
export VITE_BASE_PATH="/"
# X-Client header 用のクライアント種識別子 (rshogi#564)。stg / prod で同値。
# 未設定でも build 自体は通るが、viewer API のログで client_kind=unknown 扱いになるため明示しておく。
export VITE_CLIENT_KIND="ramu-shogi-web"

# stg / prod で分岐: NNUE manifest URL も viewer API base URL も環境別に設定する。
if [[ "$MODE" == "stg" ]]; then
  SITE_URL="https://stg.ramu-shogi.sh11235.com"
  export VITE_NNUE_MANIFEST_URL="https://stg.ramu-shogi.sh11235.com/nnue/manifest.json"
  export VITE_RSHOGI_API_BASE="https://stg.rshogi-csa-server.sh11235.com/api/v1"
else
  SITE_URL="https://ramu-shogi.sh11235.com"
  export VITE_NNUE_MANIFEST_URL="https://ramu-shogi.sh11235.com/nnue/manifest.json"
  export VITE_RSHOGI_API_BASE="https://rshogi-csa-server.sh11235.com/api/v1"
fi

# defense-in-depth: 空チェック (export 後でも 0 文字なら fail)
for v in VITE_BASE_PATH VITE_NNUE_MANIFEST_URL VITE_RSHOGI_API_BASE; do
  if [[ -z "${!v:-}" ]]; then
    echo "$v is required" >&2
    exit 1
  fi
done

# 1. engine-wasm 以外の web 依存パッケージをビルド
pnpm --filter "web^..." --filter '!@shogi/engine-wasm' build

# 2. WASM production ビルド（WASM + TypeScript、1回のみ）
pnpm --filter @shogi/engine-wasm build:production

# 3. Web のみビルド
pnpm --filter web build

# ビルド中に cargo が lockfile を書き換えた場合 (依存の解決し直しやローカル差し替え)、
# 配信物は commit 済みの依存と一致しない。
if [[ "$(sha256_of "$RUST_LOCKFILE")" != "$lockfile_hash_before" ]]; then
  echo "ビルド中に $RUST_LOCKFILE が変更されました。commit 済みの依存と異なるため deploy を中止します。" >&2
  exit 1
fi

# 4. Storybook（画面の状態ごとの一覧）は staging にだけ載せる。本番の配信物には入れない。
if [[ "$MODE" == "stg" ]]; then
  pnpm --filter @shogi/ui build-storybook
  cp -R packages/ui/storybook-static apps/web/dist/storybook
elif [[ -e apps/web/dist/storybook ]]; then
  echo "apps/web/dist/storybook があります。Storybook は本番に出さないため deploy を中止します。" >&2
  exit 1
fi

if [[ "$MODE" == "prod" ]]; then
  printf '{"app":"ramu-shogi","sha":"%s"}\n' "$(git rev-parse HEAD)" > apps/web/dist/ramu-release.json
  if ! grep -Fxq '/ramu-release.json' apps/web/dist/_headers; then
    printf '\n/ramu-release.json\n  Cache-Control: no-store\n' >> apps/web/dist/_headers
  fi
fi

# 5. デプロイ (wrangler は apps/web の devDependency の版を使う)
if [[ "$MODE" == "stg" ]]; then
  (cd apps/web && pnpm exec wrangler deploy --env stg)
else
  (cd apps/web && pnpm exec wrangler deploy)
fi

# 6. 配信確認: トップページと、ビルドした全 WASM (single / threaded) が配信されていること
status=$(curl -s -o /dev/null -w '%{http_code}' -A 'Mozilla/5.0' "$SITE_URL/")
if [[ "$status" != "200" ]]; then
  echo "$SITE_URL/ が HTTP $status を返しました。" >&2
  exit 1
fi
if [[ "$MODE" == "stg" ]]; then
  # 無いパスにも Web アプリの index.html が 200 で返るので、中身で確かめる。iframe.html はビルドごとに
  # 名前の変わる bundle を読み込むので、今回のビルドが配信されたかまで見分けられる。
  served_storybook=$(mktemp)
  expected_hash=$(sha256_of apps/web/dist/storybook/iframe.html)
  served_hash=""
  # 配信側は `.html` 付きの URL を拡張子なしの URL へ 307 で転送するので、転送を追う。
  for attempt in 1 2 3 4 5 6; do
    served_hash=""
    if response=$(curl -sSL --max-time 15 -A 'Mozilla/5.0' -o "$served_storybook" \
      -w '%{http_code} %{url_effective}' "$SITE_URL/storybook/iframe.html"); then
      served_hash=$(sha256_of "$served_storybook")
      if [[ "$response" == "200 "* && "$served_hash" == "$expected_hash" ]]; then
        break
      fi
    fi
    echo "Storybook 配信確認 $attempt/6: 応答=$response 期待=$expected_hash 配信=$served_hash" >&2
    served_hash=""
    if [[ "$attempt" != 6 ]]; then sleep 5; fi
  done
  rm -f "$served_storybook"
  if [[ -z "$expected_hash" || "$served_hash" != "$expected_hash" ]]; then
    echo "$SITE_URL/storybook/ に、ビルドした Storybook が配信されていません。" >&2
    exit 1
  fi
fi

shopt -s nullglob
wasm_files=(apps/web/dist/assets/*.wasm)
if [[ ${#wasm_files[@]} -eq 0 ]]; then
  echo "apps/web/dist/assets に WASM がありません。" >&2
  exit 1
fi

served=$(mktemp)
trap 'rm -f "$served"' EXIT
for f in "${wasm_files[@]}"; do
  url="$SITE_URL/assets/$(basename "$f")"
  # custom domain への反映直後は古い版が返る場合があるため、数回まで待つ。
  matched=0
  for _ in 1 2 3 4 5 6; do
    if curl -sf -A 'Mozilla/5.0' -o "$served" "$url" && [[ "$(sha256_of "$served")" == "$(sha256_of "$f")" ]]; then
      matched=1
      break
    fi
    sleep 10
  done
  if [[ "$matched" != "1" ]]; then
    echo "$url の内容がビルドした WASM と一致しません。" >&2
    exit 1
  fi
  echo "verified: $url"
done

if [[ "$MODE" == "prod" && "${GITHUB_ACTIONS:-}" != "true" ]]; then
  CANDIDATE=$(git rev-parse HEAD) python3 scripts/verify-web-release.py --check-live
fi
