// rshogi の `book_mine master slice` が、手で作った小さな元データから書いた切り出し。内容のハッシュは
// この文字列のバイト列に対するものなので、中身を書き換えない。
export const rshogiSliceText = `{
  "content_sha256": "718b866f8cff417d9370bb9be7d18afc3a093a255633c66c7d84560e3af35dea",
  "format": "rshogi-book-slice",
  "version": 1,
  "header": {
    "master": {
      "name": "fixture",
      "sha256": "a5bfe4dbad09ca90a7eadd5e2af1b7ce400c808d3ae00e52ad29e228e96579b0"
    },
    "trees": [],
    "conditions_sha256": "588f8098663809814f3a11ae7f07495ef010eac41a7270b7cfa891d0a8a1979d",
    "draw": {
      "black": -70,
      "white": 70
    },
    "start_sfen": "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
    "root_moves": [],
    "root_key": "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -",
    "rules": {
      "own": "w",
      "exit_at_least": null,
      "include_unexpanded_replies": true,
      "max_nodes": 2000
    },
    "written_at": "2026-12-01T14:21:16.493233800+00:00"
  },
  "sources": {
    "read": "read"
  },
  "conditions": {},
  "positions": {
    "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL b Bb": {
      "ply": 4,
      "rows_sha256": null,
      "moves": {}
    },
    "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B": {
      "ply": 4,
      "rows_sha256": "d818ded0ab6fe40c8246367e626ddeb73969477f82ce888bdebc3da9082ceda5",
      "moves": {
        "3a2b": {
          "line_rank": 0,
          "origin": "master",
          "value_black": 10,
          "raw_black": 10,
          "role": "main",
          "source": "read",
          "nodes": "1e8",
          "cond": "unknown",
          "value_kind": "single",
          "lineage": [],
          "tier": "wide",
          "since": "fixture",
          "note": "",
          "evals_black": [
            10
          ]
        }
      }
    },
    "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL w -": {
      "ply": 3,
      "rows_sha256": null,
      "moves": {}
    },
    "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b -": {
      "ply": 3,
      "rows_sha256": "3273264eb98d00fa4ac6abcf8e2b9000d7a84c6122434c0696ee8558edfc0548",
      "moves": {
        "2g2f": {
          "line_rank": 1,
          "origin": "master",
          "value_black": null,
          "raw_black": null,
          "role": "alt",
          "source": "read",
          "nodes": "1e8",
          "cond": "",
          "value_kind": "",
          "lineage": [],
          "tier": "wide",
          "since": "fixture",
          "note": "",
          "evals_black": []
        },
        "8h2b+": {
          "line_rank": 0,
          "origin": "master",
          "value_black": 10,
          "raw_black": 35,
          "role": "main",
          "source": "read",
          "nodes": "1e8",
          "cond": "unknown",
          "value_kind": "single",
          "lineage": [],
          "tier": "wide",
          "since": "fixture",
          "note": "",
          "evals_black": [
            35
          ]
        }
      }
    },
    "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w -": {
      "ply": 2,
      "rows_sha256": "4e3db0e871e66499176c965a254fd63f5d1dfc4d962b9664d04944efe2b79ea4",
      "moves": {
        "3c3d": {
          "line_rank": 0,
          "origin": "master",
          "value_black": 10,
          "raw_black": 25,
          "role": "main",
          "source": "read",
          "nodes": "1e8",
          "cond": "unknown",
          "value_kind": "single",
          "lineage": [],
          "tier": "wide",
          "since": "fixture",
          "note": "",
          "evals_black": [
            25
          ]
        },
        "8c8d": {
          "origin": "master",
          "value_black": 50,
          "raw_black": 40,
          "role": "alt",
          "source": "read",
          "nodes": "1e8",
          "cond": "unknown",
          "value_kind": "single",
          "lineage": [],
          "tier": "wide",
          "since": "fixture",
          "note": "",
          "evals_black": [
            40
          ]
        }
      }
    },
    "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w -": {
      "ply": 1,
      "rows_sha256": null,
      "moves": {}
    },
    "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -": {
      "ply": 1,
      "rows_sha256": "a6c2e61f20532726312de6de191737de87d671ab6aa4f6d82f115fc8fdff2223",
      "moves": {
        "2g2f": {
          "line_rank": 0,
          "origin": "master",
          "value_black": 20,
          "raw_black": 20,
          "role": "alt",
          "source": "read",
          "nodes": "1e8",
          "cond": "unknown",
          "value_kind": "single",
          "lineage": [],
          "tier": "wide",
          "since": "fixture",
          "note": "",
          "evals_black": [
            20
          ]
        },
        "7g7f": {
          "line_rank": 1,
          "origin": "master",
          "value_black": 10,
          "raw_black": 30,
          "role": "main",
          "source": "read",
          "nodes": "1e8",
          "cond": "unknown",
          "value_kind": "single",
          "lineage": [],
          "tier": "wide",
          "since": "fixture",
          "note": "",
          "evals_black": [
            30
          ]
        }
      }
    }
  },
  "exits": [
    {
      "key": "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -",
      "move": "2g2f",
      "path": [
        "2g2f"
      ],
      "value_black": 20,
      "value_kind": "single",
      "mover": "b",
      "reason": "unexpanded_reply"
    },
    {
      "key": "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b -",
      "move": "2g2f",
      "path": [
        "7g7f",
        "3c3d",
        "2g2f"
      ],
      "value_black": null,
      "value_kind": "",
      "mover": "b",
      "reason": "unexpanded_reply"
    },
    {
      "key": "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B",
      "move": "3a2b",
      "path": [
        "7g7f",
        "3c3d",
        "8h2b+",
        "3a2b"
      ],
      "value_black": 10,
      "value_kind": "single",
      "mover": "w",
      "reason": "own_leaf"
    }
  ],
  "errors": []
}
`;
