//! 短く終わるはずの呼び出し (`--describe-json`・`--validate-only`) を、時間と出力の上限つきで実行する。

use std::io::{self, Read};
use std::path::Path;
use std::process::{Command, ExitStatus, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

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
    #[cfg(windows)]
    {
        // 窓を持つアプリからコンソールのプログラムを呼ぶと、コンソールの窓が一瞬出る。
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::os::windows::process::CommandExt::creation_flags(&mut command, CREATE_NO_WINDOW);
    }
    let mut child = command.spawn()?;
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
    let mut status = loop {
        if let Some(status) = child.try_wait()? {
            break Some(status);
        }
        if let Some(receiver) = &stdout
            && let Ok(result) = receiver.try_recv()
        {
            let overflow = result.1;
            stdout_result = Some(result);
            if overflow {
                break None;
            }
        }
        if Instant::now() >= deadline {
            break None;
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    if status.is_none() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let receive = |receiver: Option<mpsc::Receiver<(Vec<u8>, bool)>>| {
        receiver.and_then(|receiver| receiver.recv_timeout(DRAIN_LIMIT).ok())
    };
    let (stdout_bytes, overflow) = stdout_result
        .or_else(|| receive(stdout))
        .unwrap_or((Vec::new(), true));
    if overflow {
        status = None;
    }
    let stderr_bytes = receive(stderr).map(|(bytes, _)| bytes).unwrap_or_default();
    Ok(Captured {
        status,
        stdout: stdout_bytes,
        stderr_tail: String::from_utf8_lossy(&stderr_bytes).trim().to_owned(),
    })
}
