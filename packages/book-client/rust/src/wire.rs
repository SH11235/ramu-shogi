//! JavaScript とやり取りする値の形。名前と意味は `packages/book-client/src/types.ts` が正本。

use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_core::types::{Color, Piece, PieceType, Square};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::failure::{BAD_REQUEST, Result};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Sente,
    Gote,
}

impl From<Color> for Side {
    fn from(color: Color) -> Self {
        match color {
            Color::Black => Self::Sente,
            Color::White => Self::Gote,
        }
    }
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookLine {
    pub start: String,
    pub start_ply: u32,
    pub moves: Vec<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Book,
    Added,
    Revised,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Move {
    pub usi: String,
    pub value: Option<i64>,
    pub loss: Option<i64>,
    pub depth: i32,
    pub origin: Origin,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<i64>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Position {
    pub sfen: String,
    pub turn: Side,
    pub known: bool,
    pub moves: Vec<Move>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct LinePosition {
    #[serde(flatten)]
    pub position: Position,
    pub ply: u32,
    #[serde(rename = "move")]
    pub mv: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum End {
    Stop,
    Limit,
    Repetition,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineResult {
    pub positions: Vec<LinePosition>,
    pub broken_at: Option<u32>,
    pub end: Option<End>,
}

#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
pub struct AheadRequest {
    pub line: BookLine,
    pub limit: Option<u32>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct AheadMove {
    pub usi: String,
    pub count: u32,
    /// 行き先は載っているが、使える手が無い。
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub empty: bool,
    pub replies: Vec<String>,
    pub end: End,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merge: Option<AheadMerge>,
}

/// 上に並ぶ手の先と、同じ局面になる所。
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct AheadMerge {
    pub usi: String,
    pub ply: u32,
    pub count: u32,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct ParentPosition {
    pub position: Position,
    #[serde(rename = "move")]
    pub mv: String,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct AddedStep {
    pub sfen: String,
    pub ply: u32,
    pub usi: String,
    pub value: Option<i64>,
    pub depth: i32,
    /// 読み込んだファイルに書かれていた採択回数。画面で足した手には無い。
    #[serde(default = "once")]
    pub count: u32,
}

const fn once() -> u32 {
    1
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Deserialize)]
pub struct Margins {
    pub sente: Option<u32>,
    pub gote: Option<u32>,
}

#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CutRequest {
    pub line: BookLine,
    pub ply: u32,
    pub margins: Margins,
    pub max_plies: Option<u32>,
    /// 足した手までの手順。この手は、条件に合わなくても先をたどる。
    #[serde(default)]
    pub through: Vec<BookLine>,
}

#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
#[serde(untagged)]
pub enum SimilarQuery {
    Position { sfen: String },
    Board { board: String },
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Difference {
    Moved {
        from: String,
        to: String,
        piece: String,
        found_piece: String,
    },
    Missing {
        square: String,
        piece: String,
    },
    Added {
        square: String,
        piece: String,
    },
    Replaced {
        square: String,
        piece: String,
        found_piece: String,
    },
    PawnsTraded {
        squares: [String; 2],
        traded: bool,
    },
    Hand {
        side: Side,
        piece: String,
        count: u32,
        found_count: u32,
    },
    Turn {
        found: Side,
    },
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct BestMove {
    pub usi: String,
    pub value: Option<i64>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct SimilarPosition {
    pub sfen: String,
    pub turn: Side,
    pub differences: Vec<Difference>,
    pub changes: usize,
    pub places: u32,
    pub squares: Vec<String>,
    pub best: Option<BestMove>,
}

/// 定跡の始まりから、ある局面までの手順。
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Route {
    pub line: BookLine,
    pub mirrored: bool,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct PlacedPosition {
    #[serde(flatten)]
    pub position: SimilarPosition,
    #[serde(flatten)]
    pub route: Route,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
pub struct Progress {
    pub done: u64,
    pub total: u64,
}

impl From<rshogi_book_file::error::Progress> for Progress {
    fn from(progress: rshogi_book_file::error::Progress) -> Self {
        Self {
            done: progress.done,
            total: progress.total,
        }
    }
}

/// JavaScript から受け取った JSON を読む。
pub fn parse<T: DeserializeOwned>(json: &str) -> Result<T> {
    serde_json::from_str(json).map_err(|_| BAD_REQUEST)
}

/// 受け取った局面を読む。鍵を作れない (玉が揃わない・駒が多すぎる) 局面は断る。
pub fn board_of(sfen: &str) -> Result<(Board, Key)> {
    let (board, _) = Board::from_sfen(sfen).map_err(|_| BAD_REQUEST)?;
    let key = board.key().map_err(|_| BAD_REQUEST)?;
    Ok((board, key))
}

/// 局面で指せる手だけを読む。
pub fn legal_move(board: &Board, usi: &str) -> Result<Option<BookMove>> {
    let mv = BookMove::from_usi(usi);
    let position = board.position().map_err(|_| BAD_REQUEST)?;
    Ok(mv.legal(&position).map(|_| mv))
}

/// 手番側から見た値と、プラスが先手良しの値を入れ替える。どちらの向きへも同じ計算になる。
pub fn turned(value: i64, turn: Color) -> i64 {
    if turn == Color::Black { value } else { -value }
}

/// ファイルの手数 (1 から) を、開始局面を 0 とする手数にする。先手番が偶数にならなければ使わない。
pub fn ply_of(recorded: u16, turn: Color) -> u32 {
    let first = u32::from(turn == Color::White);
    let ply = u32::from(recorded).checked_sub(1);
    ply.filter(|ply| ply % 2 == first).unwrap_or(first)
}

/// [`ply_of`] の逆。
pub fn recorded_ply(ply: u32) -> u16 {
    u16::try_from(ply.saturating_add(1)).unwrap_or(u16::MAX)
}

pub fn square_code(square: u8) -> String {
    Square::from_u8(square)
        .map(Square::to_usi)
        .unwrap_or_default()
}

/// 盤を 180 度回したときの升。
pub fn turned_square(square: &str) -> String {
    let square = Square::from_usi(square);
    square.map_or(String::new(), |square| square_code(80 - square.raw()))
}

/// SFEN の駒の字。大文字が先手、`+` は成り。
pub fn piece_code(piece: Piece) -> String {
    let promoted = piece.piece_type().is_promoted();
    let letter = match piece.piece_type().unpromote() {
        PieceType::Pawn => 'P',
        PieceType::Lance => 'L',
        PieceType::Knight => 'N',
        PieceType::Silver => 'S',
        PieceType::Bishop => 'B',
        PieceType::Rook => 'R',
        PieceType::Gold => 'G',
        _ => 'K',
    };
    let letter = if piece.color() == Color::Black {
        letter
    } else {
        letter.to_ascii_lowercase()
    };
    if promoted {
        format!("+{letter}")
    } else {
        letter.to_string()
    }
}

/// 開始局面と、そこから指せるところまでの局面。
pub struct Played {
    pub boards: Vec<Board>,
    pub moves: Vec<BookMove>,
    pub start_ply: u32,
}

impl Played {
    pub fn new(line: &BookLine) -> Result<Self> {
        let (mut board, _) = board_of(&line.start)?;
        let mut boards = vec![board];
        let mut moves = Vec::with_capacity(line.moves.len());
        for usi in &line.moves {
            let Some(mv) = legal_move(&board, usi)? else {
                break;
            };
            let Some(next) = board.play(mv) else {
                break;
            };
            board = next;
            boards.push(board);
            moves.push(mv);
        }
        Ok(Self {
            boards,
            moves,
            start_ply: line.start_ply,
        })
    }

    /// 手数が `ply` の局面の番号。
    pub fn index(&self, ply: u32) -> Option<usize> {
        let index = ply.checked_sub(self.start_ply)? as usize;
        (index < self.boards.len()).then_some(index)
    }
}

/// 同じ手か。`.ybb` では打つ手に成りの印が付いていることがあり、印は手の中身に関わらない。
pub fn is_same(a: BookMove, b: BookMove) -> bool {
    a == b || a.parts().is_some_and(|parts| b.parts() == Some(parts))
}

/// 反転した局面と同じになる鍵。向きも返す。
pub fn unified(key: &Key) -> Result<(Key, bool)> {
    let turned = key.flipped()?;
    let flipped = turned < *key;
    Ok((if flipped { turned } else { *key }, flipped))
}
