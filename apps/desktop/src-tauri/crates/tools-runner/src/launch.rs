//! runner を、起動した側のプロセスが終わっても続くように起動する。

use std::io;
use std::path::Path;
use std::process::{Command, Stdio};

/// 起動した runner の PID を返す。標準入出力はどこにもつながない。
pub fn spawn_detached(runner: &Path, job_dir: &Path) -> io::Result<u32> {
    #[cfg(unix)]
    let (runner, job_dir) = (std::path::absolute(runner)?, std::path::absolute(job_dir)?);
    let mut command = Command::new(runner);
    #[cfg(unix)]
    command.current_dir(&job_dir);
    command
        .arg(job_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    imp::spawn(command)
}

#[cfg(unix)]
mod imp {
    use std::env;
    use std::io;
    use std::os::unix::process::CommandExt;
    use std::process::Command;

    fn remove_appimage_env(command: &mut Command) -> io::Result<()> {
        let Some(root) = env::var_os("APPDIR").filter(|value| !value.is_empty()) else {
            return Ok(());
        };
        for (key, value) in env::vars_os() {
            if matches!(
                key.to_str(),
                Some(
                    "APPDIR"
                        | "APPIMAGE"
                        | "ARGV0"
                        | "OWD"
                        | "GTK_THEME"
                        | "PYTHONDONTWRITEBYTECODE"
                )
            ) {
                command.env_remove(key);
                continue;
            }
            if !(env::split_paths(&value).any(|path| path.starts_with(&root))
                || key == "PATH" && value.is_empty())
            {
                continue;
            }
            let paths = env::split_paths(&value)
                .filter(|path| !path.starts_with(&root) && !path.as_os_str().is_empty());
            let cleaned = env::join_paths(paths).map_err(io::Error::other)?;
            if !cleaned.is_empty() {
                command.env(key, cleaned);
            } else if key == "PATH" {
                command.env(key, "/usr/local/bin:/usr/bin:/bin");
            } else {
                command.env_remove(key);
            }
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    fn fd_limit() -> io::Result<i32> {
        // macOS の hard limit は無限でも、プロセスごとのカーネル上限がある。
        let mut max = 0i32;
        let mut len = std::mem::size_of_val(&max);
        if unsafe {
            libc::sysctlbyname(
                c"kern.maxfilesperproc".as_ptr(),
                std::ptr::addr_of_mut!(max).cast(),
                &mut len,
                std::ptr::null_mut(),
                0,
            )
        } == -1
        {
            return Err(io::Error::last_os_error());
        }
        Ok(max)
    }

    #[cfg(not(target_os = "macos"))]
    fn fd_limit() -> io::Result<i32> {
        let mut limit = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        if unsafe { libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit) } == -1 {
            return Err(io::Error::last_os_error());
        }
        let max = if limit.rlim_max == libc::RLIM_INFINITY {
            limit.rlim_cur
        } else {
            limit.rlim_max
        };
        Ok(i32::try_from(max).unwrap_or(i32::MAX))
    }

    fn close_inherited_fds(limit: i32) {
        // Command が exec 失敗を親へ通知する fd は exec 成功まで残す。
        #[cfg(target_os = "linux")]
        if unsafe {
            libc::syscall(
                libc::SYS_close_range,
                3u32,
                u32::MAX,
                libc::CLOSE_RANGE_CLOEXEC,
            )
        } == 0
        {
            return;
        }
        for fd in 3..limit {
            let flags = unsafe { libc::fcntl(fd, libc::F_GETFD) };
            if flags >= 0 && flags & libc::FD_CLOEXEC == 0 {
                unsafe { libc::close(fd) };
            }
        }
    }

    pub fn spawn(mut command: Command) -> io::Result<u32> {
        remove_appimage_env(&mut command)?;
        let limit = fd_limit()?;
        // SAFETY: fork 後は setsid、close_range システムコール、fcntl、close だけを使う。
        unsafe {
            command.pre_exec(move || {
                if libc::setsid() == -1 {
                    return Err(io::Error::last_os_error());
                }
                close_inherited_fds(limit);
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
