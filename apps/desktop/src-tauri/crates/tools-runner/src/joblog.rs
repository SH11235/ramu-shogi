//! ツールの出力のログ: 上限で 1 世代だけ回す書き込みと、読み出し位置を持つ読み込み。

use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::files::{RunnerState, STATE_FILE, STDERR_LOG, STDOUT_LOG, read_json, rename_with_retry};

pub const DEFAULT_LOG_MAX_BYTES: u64 = 32 * 1024 * 1024;
const MAX_READ_BYTES: u64 = 4 * 1024 * 1024;
const READ_ATTEMPTS: u32 = 5;
const READ_RETRY: std::time::Duration = std::time::Duration::from_millis(10);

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

/// 古いファイルを `.1` に移した後、新しいファイルを作る前に、新しい世代の番号で呼ばれる。番号を
/// 読む側に見える所へ残せたら `true` を返す。
pub type OnRotate = Box<dyn FnMut(u64) -> bool + Send>;

pub struct RotatingLog {
    path: PathBuf,
    file: Option<File>,
    written: u64,
    max_bytes: u64,
    generation: u64,
    on_rotate: OnRotate,
    /// 古いファイルを移し終えて、新しい世代の番号をまだ残せていない。
    moved: bool,
    /// 書けずに捨てた量 (書き込みの失敗・ファイルを開けない・回せずに上限を超えた分)。
    lost: u64,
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
            moved: false,
            lost: 0,
        }
    }

    /// 書けずに捨てた量。0 でなければ、ログに欠けがある。
    pub fn lost_bytes(&self) -> u64 {
        self.lost
    }

    /// 書けなくなっても呼び出し側を止めない (パイプを読み捨て続けられるようにする)。
    pub fn write(&mut self, bytes: &[u8]) {
        if self.moved || self.written >= self.max_bytes {
            self.rotate();
        }
        // 書けない・開けない原因 (容量不足・ほかのプログラムが開いていた等) は一時的かもしれないので、
        // 続きに足す形で開き直す。
        if self.file.is_none() && !self.moved {
            self.file = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&self.path)
                .ok();
        }
        // 回せないままでも、上限の 2 倍より先へは伸ばさない。
        let has_room = self.written < self.max_bytes.saturating_mul(2);
        let done = match self.file.as_mut() {
            Some(file) if has_room => write_prefix(file, bytes),
            _ => 0,
        };
        self.written += done as u64;
        if done < bytes.len() {
            self.lost += (bytes.len() - done) as u64;
            self.file = None;
        }
    }

    /// 順番は「移す → 世代の番号を残す → 新しいファイルを作る」。読む側は、今のファイルがある間は
    /// 番号とファイルが食い違っていないと分かる。途中で失敗したら世代を進めず、次の書き込みでやり直す。
    fn rotate(&mut self) {
        if !self.moved {
            self.file = None;
            if rename_with_retry(&self.path, &rotated_path(&self.path)).is_err() {
                return;
            }
            self.moved = true;
        }
        if !(self.on_rotate)(self.generation + 1) {
            return;
        }
        self.generation += 1;
        self.moved = false;
        self.written = 0;
        self.file = File::create(&self.path).ok();
    }
}

/// 先頭から書けるだけ書いて、書けた量を返す。`write_all` は途中で失敗したときに書けた量が分からない。
fn write_prefix(out: &mut impl Write, bytes: &[u8]) -> usize {
    let mut done = 0;
    while done < bytes.len() {
        match out.write(&bytes[done..]) {
            Ok(0) => break,
            Ok(count) => done += count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(_) => break,
        }
    }
    done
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
    for attempt in 0..READ_ATTEMPTS {
        if attempt > 0 {
            std::thread::sleep(READ_RETRY);
        }
        let before = current_generation(job_dir, stream);
        let (read, consistent) = read_at(job_dir, stream, cursor, max_bytes, before);
        // 読んでいる間に回されていたら、古い番号で新しいファイルを読んだかもしれないので読み直す。
        if consistent && current_generation(job_dir, stream) == before {
            return read;
        }
    }
    // 回している最中が続いたら、何も読まなかったことにして次の機会に任せる。
    LogChunk {
        text: String::new(),
        next_cursor: cursor.unwrap_or(LogCursor {
            generation: current_generation(job_dir, stream),
            offset: 0,
        }),
        truncated: false,
    }
}

fn read_at(
    job_dir: &Path,
    stream: LogStream,
    cursor: Option<LogCursor>,
    max_bytes: u64,
    current: u64,
) -> (LogChunk, bool) {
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
        let chunk = LogChunk {
            text: String::from_utf8_lossy(kept).into_owned(),
            next_cursor: LogCursor {
                generation: current,
                offset: start + (skipped + kept.len()) as u64,
            },
            truncated: false,
        };
        return (chunk, true);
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
            let chunk = LogChunk {
                text: String::from_utf8_lossy(&bytes[..keep]).into_owned(),
                next_cursor: LogCursor {
                    generation: cursor.generation,
                    offset: cursor.offset + keep as u64,
                },
                truncated: false,
            };
            // 今のファイルが無いのは回している最中で、`.1` がもう次の世代に置き換わっているかもしれない。
            return (chunk, path.exists());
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
    let chunk = LogChunk {
        text: String::from_utf8_lossy(&bytes[..keep]).into_owned(),
        next_cursor: LogCursor {
            generation: current,
            offset: offset + keep as u64,
        },
        truncated: lost,
    };
    (chunk, true)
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
            Box::new(move |generation| {
                record.lock().unwrap().push(generation);
                true
            }),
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
            RotatingLog::create(dir.join("missing").join(STDOUT_LOG), 10, Box::new(|_| true));
        log.write(b"dropped");
        log.write(b"dropped");
        assert_eq!(log.lost_bytes(), 14);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn write_reopens_the_file_after_a_temporary_failure_and_counts_the_gap() {
        let dir = temp_dir("reopen");
        let folder = dir.join("later");
        let path = folder.join(STDOUT_LOG);
        let mut log = RotatingLog::create(path.clone(), 100, Box::new(|_| true));
        log.write(b"lost ");
        // 書けなかった原因が解消したら、続きから書き直す。
        fs::create_dir_all(&folder).unwrap();
        log.write(b"kept");
        log.write(b" too");
        assert_eq!(fs::read(&path).unwrap(), b"kept too");
        assert_eq!(log.lost_bytes(), 5);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn write_prefix_counts_what_was_written_before_a_failure() {
        struct Steps(Vec<io::Result<usize>>);
        impl Write for Steps {
            fn write(&mut self, _: &[u8]) -> io::Result<usize> {
                self.0.remove(0)
            }
            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }
        let interrupted = || Err(io::ErrorKind::Interrupted.into());
        let full = || Err(io::ErrorKind::StorageFull.into());
        let written = |steps| write_prefix(&mut Steps(steps), b"0123456789");
        assert_eq!(written(vec![Ok(4), interrupted(), Ok(6)]), 10);
        assert_eq!(written(vec![Ok(4), full()]), 4);
        assert_eq!(written(vec![Ok(4), Ok(0)]), 4);
    }

    #[test]
    fn write_recovers_after_the_file_can_neither_be_rotated_nor_reopened_at_the_limit() {
        let dir = temp_dir("stuck");
        let path = dir.join(STDOUT_LOG);
        let mut log = RotatingLog::create(path.clone(), 4, Box::new(|_| true));
        let blocker = rotated_path(&path);
        fs::create_dir_all(blocker.join("in-the-way")).unwrap();
        log.write(b"aaaa");
        log.write(b"bbbb");
        let writable = fs::metadata(&path).unwrap().permissions();
        let mut locked = writable.clone();
        locked.set_readonly(true);
        fs::set_permissions(&path, locked).unwrap();
        log.write(b"lost");
        log.write(b"lost");
        assert_eq!(log.lost_bytes(), 8);

        fs::set_permissions(&path, writable).unwrap();
        fs::remove_dir_all(&blocker).unwrap();
        log.write(b"back");
        assert_eq!(fs::read(&path).unwrap(), b"back");
        assert_eq!(fs::read(&blocker).unwrap(), b"aaaabbbb");
        assert_eq!(log.lost_bytes(), 8);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn generation_advances_only_after_the_old_file_is_moved_and_the_number_is_recorded() {
        let dir = temp_dir("rotate-order");
        let path = dir.join(STDOUT_LOG);
        let accept = Arc::new(Mutex::new(false));
        let (answer, observed) = (Arc::clone(&accept), Arc::new(Mutex::new(Vec::new())));
        let (record, live) = (Arc::clone(&observed), path.clone());
        let mut log = RotatingLog::create(
            path.clone(),
            4,
            Box::new(move |generation| {
                record.lock().unwrap().push((generation, live.exists()));
                *answer.lock().unwrap()
            }),
        );
        log.write(b"aaaa");
        log.write(b"bb");
        log.write(b"cc");
        assert_eq!(
            *observed.lock().unwrap(),
            [(1, false), (1, false)],
            "asked again with the same number, while the current file is absent"
        );
        assert_eq!(fs::read(rotated_path(&path)).unwrap(), b"aaaa");
        assert!(!path.exists());

        *accept.lock().unwrap() = true;
        log.write(b"dd");
        assert_eq!(fs::read(&path).unwrap(), b"dd");
        assert_eq!(observed.lock().unwrap().last(), Some(&(1, false)));

        // 移せない間は世代を進めず、同じファイルに上限の 2 倍まで続ける。
        fs::remove_file(rotated_path(&path)).unwrap();
        fs::create_dir_all(rotated_path(&path).join("in-the-way")).unwrap();
        let asked = observed.lock().unwrap().len();
        for _ in 0..8 {
            log.write(b"eeee");
        }
        assert_eq!(observed.lock().unwrap().len(), asked);
        assert_eq!(fs::read(&path).unwrap(), b"ddeeeeeeee");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reader_takes_nothing_while_a_rotation_is_half_done() {
        let dir = temp_dir("half-rotated");
        fs::write(dir.join("stdout.log.1"), "newer generation").unwrap();
        write_state(&dir, 3);
        let cursor = LogCursor {
            generation: 2,
            offset: 0,
        };
        let waiting = read_log(&dir, LogStream::Stdout, Some(cursor), 100);
        assert_eq!((waiting.text.as_str(), waiting.next_cursor), ("", cursor));
        assert!(!waiting.truncated);

        fs::write(dir.join(STDOUT_LOG), "").unwrap();
        let settled = read_log(&dir, LogStream::Stdout, Some(cursor), 100);
        assert_eq!(settled.text, "newer generation");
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
