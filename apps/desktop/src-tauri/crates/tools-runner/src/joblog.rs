//! ツールの出力のログ: 上限で 1 世代だけ回す書き込みと、読み出し位置を持つ読み込み。

use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::files::{RunnerState, STATE_FILE, STDERR_LOG, STDOUT_LOG, read_json};

pub const DEFAULT_LOG_MAX_BYTES: u64 = 32 * 1024 * 1024;
const MAX_READ_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LogStream {
    Stdout,
    Stderr,
}

impl LogStream {
    pub fn file_name(self) -> &'static str {
        match self {
            Self::Stdout => STDOUT_LOG,
            Self::Stderr => STDERR_LOG,
        }
    }
}

pub fn rotated_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".1");
    PathBuf::from(name)
}

/// 回す直前に、新しい世代の番号で呼ばれる。読む側が世代の変化を必ず先に知れるようにするため。
pub type OnRotate = Box<dyn FnMut(u64) + Send>;

pub struct RotatingLog {
    path: PathBuf,
    file: Option<File>,
    written: u64,
    max_bytes: u64,
    generation: u64,
    on_rotate: OnRotate,
}

impl RotatingLog {
    pub fn create(path: PathBuf, max_bytes: u64, on_rotate: OnRotate) -> Self {
        let file = File::create(&path).ok();
        Self {
            path,
            file,
            written: 0,
            max_bytes: max_bytes.max(1),
            generation: 0,
            on_rotate,
        }
    }

    /// 書けなくなっても呼び出し側を止めない (パイプを読み捨て続けられるようにする)。
    pub fn write(&mut self, bytes: &[u8]) {
        if self.file.is_some() && self.written >= self.max_bytes {
            self.rotate();
        }
        let Some(file) = self.file.as_mut() else {
            return;
        };
        match file.write_all(bytes) {
            Ok(()) => self.written += bytes.len() as u64,
            Err(_) => self.file = None,
        }
    }

    fn rotate(&mut self) {
        self.generation += 1;
        (self.on_rotate)(self.generation);
        self.file = None;
        self.written = 0;
        self.file = match fs::rename(&self.path, rotated_path(&self.path)) {
            Ok(()) => File::create(&self.path).ok(),
            Err(_) => fs::OpenOptions::new().append(true).open(&self.path).ok(),
        };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct LogCursor {
    pub generation: u64,
    pub offset: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogChunk {
    pub text: String,
    pub next_cursor: LogCursor,
    pub truncated: bool,
}

fn current_generation(job_dir: &Path, stream: LogStream) -> u64 {
    let generations = read_json::<RunnerState>(&job_dir.join(STATE_FILE))
        .map(|state| state.log_generations)
        .unwrap_or_default();
    match stream {
        LogStream::Stdout => generations.stdout,
        LogStream::Stderr => generations.stderr,
    }
}

/// `cursor` が無ければ末尾の `max_bytes` を返す。回されて読めなくなった分があれば
/// `truncated` を立てて今の世代の先頭から続ける。
pub fn read_log(
    job_dir: &Path,
    stream: LogStream,
    cursor: Option<LogCursor>,
    max_bytes: u64,
) -> LogChunk {
    let max_bytes = max_bytes.clamp(4, MAX_READ_BYTES);
    let mut chunk = None;
    for _ in 0..3 {
        let before = current_generation(job_dir, stream);
        let read = read_at(job_dir, stream, cursor, max_bytes, before);
        // 読んでいる間に回されていたら、古い番号で新しいファイルを読んだかもしれないので読み直す。
        let stable = current_generation(job_dir, stream) == before;
        chunk = Some(read);
        if stable {
            break;
        }
    }
    chunk.unwrap_or(LogChunk {
        text: String::new(),
        next_cursor: LogCursor {
            generation: 0,
            offset: 0,
        },
        truncated: false,
    })
}

fn read_at(
    job_dir: &Path,
    stream: LogStream,
    cursor: Option<LogCursor>,
    max_bytes: u64,
    current: u64,
) -> LogChunk {
    let path = job_dir.join(stream.file_name());
    let Some(cursor) = cursor else {
        let len = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
        let start = len.saturating_sub(max_bytes);
        let (bytes, _) = read_range(&path, start, max_bytes);
        let skipped = if start > 0 {
            leading_continuation_bytes(&bytes)
        } else {
            0
        };
        let kept = &bytes[skipped..];
        let kept = &kept[..kept.len() - incomplete_tail(kept)];
        return LogChunk {
            text: String::from_utf8_lossy(kept).into_owned(),
            next_cursor: LogCursor {
                generation: current,
                offset: start + (skipped + kept.len()) as u64,
            },
            truncated: false,
        };
    };

    if cursor.generation + 1 == current {
        let (bytes, reached_end) = read_range(&rotated_path(&path), cursor.offset, max_bytes);
        if !bytes.is_empty() {
            // 回した後のファイルはもう伸びないので、末尾の半端な並びも待たずに渡す。
            let keep = if reached_end {
                bytes.len()
            } else {
                bytes.len() - incomplete_tail(&bytes)
            };
            return LogChunk {
                text: String::from_utf8_lossy(&bytes[..keep]).into_owned(),
                next_cursor: LogCursor {
                    generation: cursor.generation,
                    offset: cursor.offset + keep as u64,
                },
                truncated: false,
            };
        }
    }
    let lost = cursor.generation != current && cursor.generation + 1 != current;
    let offset = if cursor.generation == current {
        cursor.offset
    } else {
        0
    };
    let (bytes, _) = read_range(&path, offset, max_bytes);
    let keep = bytes.len() - incomplete_tail(&bytes);
    LogChunk {
        text: String::from_utf8_lossy(&bytes[..keep]).into_owned(),
        next_cursor: LogCursor {
            generation: current,
            offset: offset + keep as u64,
        },
        truncated: lost,
    }
}

/// 読めた分と、ファイルの終わりまで読んだかを返す。
fn read_range(path: &Path, offset: u64, max_bytes: u64) -> (Vec<u8>, bool) {
    let read = || -> io::Result<(Vec<u8>, bool)> {
        let mut file = File::open(path)?;
        let len = file.metadata()?.len();
        if offset >= len {
            return Ok((Vec::new(), true));
        }
        file.seek(SeekFrom::Start(offset))?;
        let mut bytes = Vec::new();
        file.take(max_bytes).read_to_end(&mut bytes)?;
        let reached_end = offset + bytes.len() as u64 >= len;
        Ok((bytes, reached_end))
    };
    read().unwrap_or((Vec::new(), true))
}

fn leading_continuation_bytes(bytes: &[u8]) -> usize {
    bytes
        .iter()
        .take(3)
        .take_while(|&&byte| byte & 0xC0 == 0x80)
        .count()
}

/// 末尾にある、続きのバイトがまだ届いていない文字の長さ。
fn incomplete_tail(bytes: &[u8]) -> usize {
    for back in 1..=bytes.len().min(3) {
        let byte = bytes[bytes.len() - back];
        if byte & 0xC0 == 0x80 {
            continue;
        }
        let needed = match byte {
            0xC0..=0xDF => 2,
            0xE0..=0xEF => 3,
            0xF0..=0xF7 => 4,
            _ => 1,
        };
        return if needed > back { back } else { 0 };
    }
    0
}

pub fn log_size(job_dir: &Path, stream: LogStream) -> u64 {
    fs::metadata(job_dir.join(stream.file_name()))
        .map(|meta| meta.len())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use super::*;
    use crate::files::{LogGenerations, RunnerPhase, SCHEMA, write_json_replace};

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ramu-tools-log-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_state(dir: &Path, stdout: u64) {
        let state = RunnerState {
            schema: SCHEMA,
            phase: RunnerPhase::Running,
            runner_pid: 1,
            tool_pid: None,
            tool_started_at: None,
            tool_start_id: None,
            started_at: String::new(),
            updated_at: String::new(),
            stop: None,
            log_generations: LogGenerations { stdout, stderr: 0 },
        };
        write_json_replace(&dir.join(STATE_FILE), &state, false).unwrap();
    }

    #[test]
    fn rotates_once_over_the_limit_and_keeps_one_generation() {
        let dir = temp_dir("rotate");
        let seen = Arc::new(Mutex::new(Vec::new()));
        let record = Arc::clone(&seen);
        let mut log = RotatingLog::create(
            dir.join(STDOUT_LOG),
            10,
            Box::new(move |generation| record.lock().unwrap().push(generation)),
        );
        log.write(b"0123456789");
        log.write(b"abcde");
        log.write(b"fghijklmno");
        log.write(b"XYZ");
        assert_eq!(*seen.lock().unwrap(), [1, 2]);
        assert_eq!(fs::read(dir.join(STDOUT_LOG)).unwrap(), b"XYZ");
        assert_eq!(
            fs::read(dir.join("stdout.log.1")).unwrap(),
            b"abcdefghijklmno"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn write_keeps_accepting_after_the_file_is_lost() {
        let dir = temp_dir("lost");
        let mut log =
            RotatingLog::create(dir.join("missing").join(STDOUT_LOG), 10, Box::new(|_| {}));
        log.write(b"dropped");
        log.write(b"dropped");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn follows_the_current_file_from_a_cursor() {
        let dir = temp_dir("follow");
        fs::write(dir.join(STDOUT_LOG), "line 1\nline 2\n").unwrap();
        let first = read_log(&dir, LogStream::Stdout, None, 7);
        assert_eq!(first.text, "line 2\n");
        assert_eq!(
            first.next_cursor,
            LogCursor {
                generation: 0,
                offset: 14
            }
        );

        let empty = read_log(&dir, LogStream::Stdout, Some(first.next_cursor), 100);
        assert_eq!(
            (empty.text.as_str(), empty.next_cursor),
            ("", first.next_cursor)
        );

        fs::write(dir.join(STDOUT_LOG), "line 1\nline 2\nline 3\n").unwrap();
        let next = read_log(&dir, LogStream::Stdout, Some(first.next_cursor), 100);
        assert_eq!(next.text, "line 3\n");
        assert!(!next.truncated);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn does_not_split_a_character() {
        let dir = temp_dir("utf8");
        let text = "あいう";
        fs::write(dir.join(STDOUT_LOG), &text.as_bytes()[..7]).unwrap();
        let start = LogCursor {
            generation: 0,
            offset: 0,
        };
        let first = read_log(&dir, LogStream::Stdout, Some(start), 4);
        assert_eq!((first.text.as_str(), first.next_cursor.offset), ("あ", 3));
        let second = read_log(&dir, LogStream::Stdout, Some(first.next_cursor), 100);
        assert_eq!((second.text.as_str(), second.next_cursor.offset), ("い", 6));

        fs::write(dir.join(STDOUT_LOG), text).unwrap();
        let tail = read_log(&dir, LogStream::Stdout, None, 4);
        assert_eq!(tail.text, "う");

        fs::write(dir.join(STDOUT_LOG), [b'a', 0xFF, b'b']).unwrap();
        assert_eq!(
            read_log(&dir, LogStream::Stdout, Some(start), 100).text,
            "a\u{FFFD}b"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn continues_through_a_rotation_and_reports_lost_generations() {
        let dir = temp_dir("generations");
        fs::write(dir.join("stdout.log.1"), "old tail").unwrap();
        fs::write(dir.join(STDOUT_LOG), "new").unwrap();
        write_state(&dir, 3);

        let previous = read_log(
            &dir,
            LogStream::Stdout,
            Some(LogCursor {
                generation: 2,
                offset: 4,
            }),
            100,
        );
        assert_eq!(previous.text, "tail");
        assert_eq!(
            previous.next_cursor,
            LogCursor {
                generation: 2,
                offset: 8
            }
        );
        assert!(!previous.truncated);

        let moved = read_log(&dir, LogStream::Stdout, Some(previous.next_cursor), 100);
        assert_eq!(moved.text, "new");
        assert_eq!(
            moved.next_cursor,
            LogCursor {
                generation: 3,
                offset: 3
            }
        );
        assert!(!moved.truncated);

        let lost = read_log(
            &dir,
            LogStream::Stdout,
            Some(LogCursor {
                generation: 1,
                offset: 4,
            }),
            100,
        );
        assert_eq!(lost.text, "new");
        assert!(lost.truncated);
        assert_eq!(
            lost.next_cursor,
            LogCursor {
                generation: 3,
                offset: 3
            }
        );

        assert_eq!(
            read_log(&dir, LogStream::Stdout, None, 100)
                .next_cursor
                .generation,
            3
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
