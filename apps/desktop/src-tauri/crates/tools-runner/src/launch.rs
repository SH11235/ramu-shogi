//! runner を、起動した側のプロセスが終わっても続くように起動する。

use std::io;
use std::path::Path;
use std::process::{Command, Stdio};

/// 起動した runner の PID を返す。標準入出力はどこにもつながない。
pub fn spawn_detached(runner: &Path, job_dir: &Path) -> io::Result<u32> {
    let mut command = Command::new(runner);
    command
        .arg(job_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    imp::spawn(command)
}

#[cfg(unix)]
mod imp {
    use std::io;
    use std::os::unix::process::CommandExt;
    use std::process::Command;

    pub fn spawn(mut command: Command) -> io::Result<u32> {
        // SAFETY: fork の後に呼ぶのは async-signal-safe な setsid だけ。
        unsafe {
            command.pre_exec(|| {
                // 端末やセッションの終わりの合図が届かないよう、別のセッションにする。
                if libc::setsid() == -1 {
                    return Err(io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let mut child = command.spawn()?;
        let pid = child.id();
        // 起動した側が生きている間に runner が終わると、回収するまでゾンビとして残る。
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(pid)
    }
}

#[cfg(windows)]
mod imp {
    use std::io;
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    use windows_sys::Win32::System::Threading::{
        CREATE_BREAKAWAY_FROM_JOB, CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW,
    };

    pub fn spawn(mut command: Command) -> io::Result<u32> {
        // コンソールの窓を出さず、Ctrl-C の合図も共有しない。runner が持つ見えないコンソールを
        // ツールとエンジンが引き継ぐので、それらの窓も出ない。
        let flags = CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW;
        // 起動した側が「閉じたら全部終わる」Job の中にいると runner も道連れになるので、まず Job から
        // 出して起動する。出ることを許さない Job の中では拒否されるので、そのときは中のまま起動する。
        let child = match command
            .creation_flags(flags | CREATE_BREAKAWAY_FROM_JOB)
            .spawn()
        {
            Ok(child) => child,
            Err(_) => command.creation_flags(flags).spawn()?,
        };
        Ok(child.id())
    }
}
