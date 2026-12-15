//! 短く終わるはずの呼び出し (`--describe-json`・`--validate-only`) を、時間と出力の上限つきで実行する。

use std::io::{self, Read};
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use crate::process::ProcessGroup;

const STDERR_KEEP: usize = 8 * 1024;
const DRAIN_LIMIT: Duration = Duration::from_secs(2);

#[derive(Debug)]
pub struct Captured {
    /// 時間切れか出力の上限で打ち切ったときは `None`。
    pub status: Option<ExitStatus>,
    pub stdout: Vec<u8>,
    pub stderr_tail: String,
}

fn collect(
    mut pipe: impl Read + Send + 'static,
    limit: usize,
    keep_tail: bool,
) -> mpsc::Receiver<(Vec<u8>, bool)> {
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let mut kept = Vec::new();
        let mut overflow = false;
        let mut buffer = [0u8; 16 * 1024];
        while let Ok(read) = pipe.read(&mut buffer) {
            if read == 0 {
                break;
            }
            kept.extend_from_slice(&buffer[..read]);
            if kept.len() > limit {
                overflow = true;
                if !keep_tail {
                    break;
                }
                kept.drain(..kept.len() - limit);
            }
        }
        let _ = sender.send((kept, overflow));
    });
    receiver
}

pub fn run_captured(
    program: &Path,
    args: &[String],
    cwd: Option<&Path>,
    timeout: Duration,
    max_stdout: usize,
) -> io::Result<Captured> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(cwd) = cwd {
        command.current_dir(cwd);
    }
    let (group, mut child) = ProcessGroup::spawn(&mut command)?;
    let stdout = child
        .stdout
        .take()
        .map(|pipe| collect(pipe, max_stdout, false));
    let stderr = child
        .stderr
        .take()
        .map(|pipe| collect(pipe, STDERR_KEEP, true));

    let deadline = Instant::now() + timeout;
    let mut stdout_result = None;
    let exited = loop {
        // 終わったかを確かめられない相手は、時間切れと同じに扱って終わらせる。
        match group.has_exited(&mut child) {
            Ok(true) => break true,
            Ok(false) => {}
            Err(_) => break false,
        }
        if let Some(receiver) = &stdout
            && let Ok(result) = receiver.try_recv()
        {
            let overflow = result.1;
            stdout_result = Some(result);
            if overflow {
                break false;
            }
        }
        if Instant::now() >= deadline {
            break false;
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    let receive = |receiver: &Option<mpsc::Receiver<(Vec<u8>, bool)>>, limit: Duration| {
        receiver
            .as_ref()
            .and_then(|receiver| receiver.recv_timeout(limit).ok())
    };
    // 自分で終わったなら、出力の残りを読み切ってから片付ける。読み切れないのは、起動された子が
    // パイプを握っているときで、その子ごと終わらせれば読む側も終わる。
    let limit = if exited { DRAIN_LIMIT } else { Duration::ZERO };
    stdout_result = stdout_result.or_else(|| receive(&stdout, limit));
    let mut stderr_result = receive(&stderr, limit);
    group.kill(&mut child);
    let status = wait_within(&mut child, DRAIN_LIMIT);
    stdout_result = stdout_result.or_else(|| receive(&stdout, DRAIN_LIMIT));
    stderr_result = stderr_result.or_else(|| receive(&stderr, DRAIN_LIMIT));

    let (stdout_bytes, overflow) = stdout_result.unwrap_or((Vec::new(), true));
    let stderr_bytes = stderr_result.map(|(bytes, _)| bytes).unwrap_or_default();
    Ok(Captured {
        status: status.filter(|_| exited && !overflow),
        stdout: stdout_bytes,
        stderr_tail: String::from_utf8_lossy(&stderr_bytes).trim().to_owned(),
    })
}

fn wait_within(child: &mut Child, limit: Duration) -> Option<ExitStatus> {
    let deadline = Instant::now() + limit;
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            return Some(status);
        }
        if Instant::now() >= deadline {
            return None;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}
