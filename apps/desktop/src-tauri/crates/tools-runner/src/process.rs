//! OS ごとのプロセスの扱い: 開始時刻での照合、ツールの起動、子孫の後始末。

use std::io;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

/// 自分から終わるのを待つ時間と、終わらせてから消えるのを待つ時間。
const SETTLE: Duration = Duration::from_secs(2);
const SETTLE_POLL: Duration = Duration::from_millis(50);

/// ツールとその子孫が引き継ぐ環境変数。親をたどれなくなった子孫を、この値で見分ける。
pub const MARKER_ENV: &str = "RAMU_TOOLS_JOB_MARKER";

/// プロセスの開始時刻を OS の単位のまま文字列にしたもの。生きていなければ `None`。
pub fn start_id(pid: u32) -> Option<String> {
    imp::start_id(pid)
}

pub fn is_alive_with(pid: u32, expected_start_id: &str) -> bool {
    start_id(pid).as_deref() == Some(expected_start_id)
}

/// `pid` が今も `expected_start_id` のプロセスなら終わらせて `true` を返す。もう別のプロセス
/// (か、いない) なら何もせず `false`。
pub fn kill_verified(pid: u32, expected_start_id: &str) -> io::Result<bool> {
    // Unix の kill は 0 と負の PID を「プロセスのまとまり全部」と読むので、1 個のプロセスを
    // 指さない値は渡さない。
    if pid <= 1 || i32::try_from(pid).is_err() {
        return Ok(false);
    }
    imp::kill_verified(pid, expected_start_id)
}

/// 子孫として見つけたプロセス。終わらせる直前に、開始時刻で同じものかを確かめ直す。
#[derive(Debug, Clone, PartialEq, Eq)]
struct Proc {
    pid: u32,
    start_id: String,
}

fn kill_procs(procs: &[Proc]) {
    for process in procs {
        let _ = kill_verified(process.pid, &process.start_id);
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Leftovers {
    /// 終わらせても残った子孫。
    pub pids: Vec<u32>,
    /// 子孫を調べられなかった理由。このとき `pids` が空でも、残っていないとは言えない。
    pub scan_error: Option<String>,
}

/// ツールとその子孫を 1 つのまとまりとして持つ。
pub struct Supervisor {
    inner: imp::Supervisor,
}

impl Supervisor {
    /// ツールを起動する前に呼ぶ (Windows の Job Object と Linux の subreaper はここで用意する)。
    /// 呼んだプロセス自身の設定を変えるので、runner のプロセスからだけ呼ぶ。
    pub fn new() -> io::Result<Self> {
        Ok(Self {
            inner: imp::Supervisor::new()?,
        })
    }

    /// 呼んだスレッドが終わるとツールも終わる OS があるので、runner の寿命と同じスレッドから呼ぶ。
    pub fn spawn(&mut self, command: &mut Command) -> io::Result<Child> {
        self.inner.spawn(command)
    }

    /// 子孫を後から探せない OS のために、今いる子孫を覚える。
    pub fn observe(&mut self) {
        self.inner.observe();
    }

    /// ツールの終了を受け取った後に呼ぶ。ここから先、ツールの PID は他のプロセスに使い回され得る。
    pub fn tool_exited(&mut self) {
        self.inner.tool_exited();
    }

    /// ツールと子孫をすぐ終わらせる。ツールの終了を受け取る前にだけ呼ぶ。
    pub fn kill_all(&mut self, tool: &mut Child) -> io::Result<()> {
        let killed = tool.kill();
        self.inner.kill_descendants();
        killed
    }

    /// ツールが終わった後に残った子孫を、`grace` なら少し待ってから終わらせる。
    pub fn reap_leftovers(&mut self, grace: bool) -> Leftovers {
        let mut scan_error = None;
        let mut remaining = |inner: &mut imp::Supervisor| match inner.descendants() {
            Ok(found) => found,
            Err(error) => {
                scan_error = Some(error.to_string());
                Vec::new()
            }
        };
        if grace {
            wait_until(SETTLE, || remaining(&mut self.inner).is_empty());
        }
        if !remaining(&mut self.inner).is_empty() {
            wait_until(SETTLE, || {
                let found = remaining(&mut self.inner);
                kill_procs(&found);
                self.inner.kill_descendants();
                found.is_empty()
            });
        }
        let pids = remaining(&mut self.inner)
            .into_iter()
            .map(|process| process.pid)
            .collect();
        Leftovers { pids, scan_error }
    }
}

/// 短く終わるはずの呼び出しを、それが起動した子ごと終わらせられるように起動する。
pub struct ProcessGroup {
    inner: imp::Group,
}

impl ProcessGroup {
    pub fn spawn(command: &mut Command) -> io::Result<(Self, Child)> {
        let (inner, child) = imp::Group::spawn(command)?;
        Ok((Self { inner }, child))
    }

    /// 終わっていれば `true`。終了の状態は受け取らないので、この後も `kill` を安全に呼べる。
    pub fn has_exited(&self, child: &mut Child) -> io::Result<bool> {
        self.inner.has_exited(child)
    }

    /// `child` の終了を受け取る (`wait`・`try_wait`) 前にだけ呼ぶ。
    pub fn kill(&self, child: &mut Child) {
        self.inner.kill(child);
    }
}

/// runner が落ちた後の後始末役。標準入力 (runner だけが書き口を持つパイプ) が閉じるまで待ち、
/// `marker` を環境変数に持つプロセスを終わらせる。対応しない OS では何もしない。
pub fn run_watchdog(marker: &str) {
    imp::run_watchdog(marker);
}

fn wait_until(limit: Duration, mut done: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + limit;
    loop {
        if done() {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(SETTLE_POLL);
    }
}

#[cfg(unix)]
fn new_marker() -> String {
    let nanos = std::time::UNIX_EPOCH
        .elapsed()
        .unwrap_or_default()
        .as_nanos();
    format!("{}-{nanos}", std::process::id())
}

#[cfg(unix)]
mod unix_group {
    use std::io;
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command};

    pub struct Group;

    impl Group {
        pub fn spawn(command: &mut Command) -> io::Result<(Self, Child)> {
            Ok((Self, command.process_group(0).spawn()?))
        }

        pub fn has_exited(&self, child: &mut Child) -> io::Result<bool> {
            // SAFETY: 全部の欄が整数か整数の集まりなので、0 で埋めた値は有効。
            let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
            // 終了を受け取らずに確かめる。受け取ると PID が空き、まとまりの番号が別のプロセスを指し得る。
            // SAFETY: 自分の子の PID と、書き込み先の `info` を渡す。
            let waited = unsafe {
                libc::waitid(
                    libc::P_PID,
                    child.id() as libc::id_t,
                    &mut info,
                    libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
                )
            };
            if waited != 0 {
                return Err(io::Error::last_os_error());
            }
            // SAFETY: waitid が成功した後の `si_pid` は、変化が無ければ 0、あれば子の PID。
            Ok(unsafe { info.si_pid() } != 0)
        }

        pub fn kill(&self, child: &mut Child) {
            if let Ok(group) = libc::pid_t::try_from(child.id())
                && group > 1
            {
                // SAFETY: 引数は整数だけ。負の値は、子を先頭にしたまとまり全部を指す。
                unsafe { libc::kill(-group, libc::SIGKILL) };
            }
        }
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use std::collections::HashMap;
    use std::fs;
    use std::io::{self, Read};
    use std::os::unix::process::CommandExt;
    use std::process::{Child, ChildStdin, Command, Stdio};
    use std::time::{Duration, Instant};

    use super::{MARKER_ENV, Proc};

    pub use super::unix_group::Group;

    const WATCHDOG_SWEEP: Duration = Duration::from_secs(5);

    struct Stat {
        ppid: u32,
        zombie: bool,
        start_ticks: String,
    }

    /// `/proc/<pid>/stat` の中身を読む。2 番目の欄 (実行ファイルの名前) は空白・括弧・UTF-8 でない
    /// 並びを含み得るので、最後の `)` の後ろだけを文字として扱う。
    pub(super) fn parse_stat(bytes: &[u8]) -> Option<(u32, bool, String)> {
        let close = bytes.iter().rposition(|&byte| byte == b')')?;
        let rest = std::str::from_utf8(bytes.get(close + 1..)?).ok()?;
        let fields: Vec<&str> = rest.split_ascii_whitespace().collect();
        Some((
            fields.get(1)?.parse().ok()?,
            *fields.first()? == "Z",
            (*fields.get(19)?).to_owned(),
        ))
    }

    fn read_stat(pid: u32) -> Option<Stat> {
        let (ppid, zombie, start_ticks) = parse_stat(&fs::read(format!("/proc/{pid}/stat")).ok()?)?;
        Some(Stat {
            ppid,
            zombie,
            start_ticks,
        })
    }

    fn boot_id() -> String {
        fs::read_to_string("/proc/sys/kernel/random/boot_id")
            .map(|text| text.trim().to_owned())
            .unwrap_or_default()
    }

    fn id_of(stat: &Stat) -> Option<String> {
        (!stat.zombie).then(|| format!("{}:{}", boot_id(), stat.start_ticks))
    }

    pub fn start_id(pid: u32) -> Option<String> {
        id_of(&read_stat(pid)?)
    }

    fn pids() -> io::Result<Vec<u32>> {
        let mut pids = Vec::new();
        for entry in fs::read_dir("/proc")? {
            if let Some(pid) = entry?
                .file_name()
                .to_str()
                .and_then(|name| name.parse().ok())
            {
                pids.push(pid);
            }
        }
        Ok(pids)
    }

    struct PidFd(libc::c_int);

    impl PidFd {
        /// 開いた時点でその PID を持つプロセスを、PID が使い回された後も指し続ける。
        fn open(pid: u32) -> io::Result<Self> {
            // SAFETY: 引数は整数だけで、メモリには触れない。
            let fd = unsafe { libc::syscall(libc::SYS_pidfd_open, pid as libc::pid_t, 0) };
            if fd < 0 {
                Err(io::Error::last_os_error())
            } else {
                Ok(Self(fd as libc::c_int))
            }
        }

        fn kill(&self) -> io::Result<()> {
            // SAFETY: 自分で開いた有効な pidfd を渡す。付加情報は渡さない (null)。
            let sent = unsafe {
                libc::syscall(
                    libc::SYS_pidfd_send_signal,
                    self.0,
                    libc::SIGKILL,
                    std::ptr::null::<libc::siginfo_t>(),
                    0,
                )
            };
            if sent == 0 {
                Ok(())
            } else {
                Err(io::Error::last_os_error())
            }
        }
    }

    impl Drop for PidFd {
        fn drop(&mut self) {
            // SAFETY: 自分で開いた有効な fd を 1 回だけ閉じる。
            unsafe { libc::close(self.0) };
        }
    }

    /// `still_target` が真のときだけ終わらせる。pidfd を開いてから確かめるので、確かめた相手と
    /// 終わらせる相手が食い違わない。
    fn kill_if(pid: u32, still_target: impl Fn() -> bool) -> io::Result<bool> {
        match PidFd::open(pid) {
            Ok(process) => {
                if !still_target() {
                    return Ok(false);
                }
                match process.kill() {
                    Ok(()) => Ok(true),
                    Err(error) if error.raw_os_error() == Some(libc::ESRCH) => Ok(false),
                    Err(error) => Err(error),
                }
            }
            Err(error) if error.raw_os_error() == Some(libc::ESRCH) => Ok(false),
            // pidfd の無い古い kernel では、確かめた直後に PID を指定して終わらせる。確認と終了の間に
            // PID が使い回される隙は、この経路でだけ残る。
            Err(error) if error.raw_os_error() == Some(libc::ENOSYS) => {
                if !still_target() {
                    return Ok(false);
                }
                // SAFETY: 引数は整数だけで、メモリには触れない。
                if unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) } == 0 {
                    Ok(true)
                } else {
                    Err(io::Error::last_os_error())
                }
            }
            Err(error) => Err(error),
        }
    }

    pub fn kill_verified(pid: u32, expected_start_id: &str) -> io::Result<bool> {
        kill_if(pid, || start_id(pid).as_deref() == Some(expected_start_id))
    }

    fn has_marker(pid: u32, needle: &[u8]) -> bool {
        fs::read(format!("/proc/{pid}/environ")).is_ok_and(|environ| {
            environ
                .split(|&byte| byte == 0)
                .any(|variable| variable == needle)
        })
    }

    pub fn run_watchdog(marker: &str) {
        let mut sink = Vec::new();
        let _ = io::stdin().lock().read_to_end(&mut sink);
        let needle = format!("{MARKER_ENV}={marker}").into_bytes();
        let me = std::process::id();
        let deadline = Instant::now() + WATCHDOG_SWEEP;
        loop {
            let mut found = false;
            for pid in pids().unwrap_or_default() {
                if pid != me && has_marker(pid, &needle) {
                    found = true;
                    let _ = kill_if(pid, || has_marker(pid, &needle));
                }
            }
            if !found || Instant::now() >= deadline {
                break;
            }
            std::thread::sleep(super::SETTLE_POLL);
        }
    }

    pub struct Supervisor {
        tool_pid: Option<u32>,
        marker: String,
        watchdog: Child,
        /// 閉じると (runner が落ちたときも) 後始末役が動き出す。
        _watchdog_trigger: Option<ChildStdin>,
    }

    impl Supervisor {
        pub fn new() -> io::Result<Self> {
            // SAFETY: 引数は整数だけで、メモリには触れない。
            if unsafe { libc::prctl(libc::PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) } != 0 {
                return Err(io::Error::last_os_error());
            }
            let marker = super::new_marker();
            // 「親が死んだら終わる」はツール本体にしか効かず、ツールが起動した子 (USI エンジン) は
            // runner が落ちると init に引き取られて残る。それを終わらせる役を、runner の外に置く。
            let mut command = Command::new(std::env::current_exe()?);
            command
                .args(["--watchdog", &marker])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            // SAFETY: fork の後に呼ぶのは async-signal-safe な setsid だけ。
            unsafe {
                command.pre_exec(|| {
                    // runner のまとまりに送られた合図で、一緒に終わらないようにする。
                    if libc::setsid() == -1 {
                        return Err(io::Error::last_os_error());
                    }
                    Ok(())
                });
            }
            let mut watchdog = command.spawn()?;
            let trigger = watchdog.stdin.take();
            Ok(Self {
                tool_pid: None,
                marker,
                watchdog,
                _watchdog_trigger: trigger,
            })
        }

        pub fn spawn(&mut self, command: &mut Command) -> io::Result<Child> {
            let runner = std::process::id();
            command.env(MARKER_ENV, &self.marker);
            // SAFETY: fork の後に呼ぶのは async-signal-safe な prctl・getppid・_exit だけ。
            unsafe {
                command.pre_exec(move || {
                    if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL, 0, 0, 0) != 0 {
                        return Err(io::Error::last_os_error());
                    }
                    // 設定より前に runner が終わっていると合図が届かないので、親を確かめ直す。
                    if libc::getppid() as u32 != runner {
                        libc::_exit(1);
                    }
                    Ok(())
                });
            }
            let child = command.spawn()?;
            self.tool_pid = Some(child.id());
            Ok(child)
        }

        pub fn observe(&mut self) {}

        pub fn tool_exited(&mut self) {}

        /// 自分にぶら下がったプロセスのうち、ツール本体・後始末役・終了済みのものを除いたもの。
        pub fn descendants(&mut self) -> io::Result<Vec<Proc>> {
            let mut children: HashMap<u32, Vec<(u32, String)>> = HashMap::new();
            let mut zombies = Vec::new();
            let me = std::process::id();
            let own = [self.tool_pid, Some(self.watchdog.id())];
            for pid in pids()? {
                let Some(stat) = read_stat(pid) else { continue };
                match id_of(&stat) {
                    Some(id) => children.entry(stat.ppid).or_default().push((pid, id)),
                    None if stat.ppid == me && !own.contains(&Some(pid)) => zombies.push(pid),
                    None => {}
                }
            }
            for pid in zombies {
                // SAFETY: 終了済みの自分の子を回収するだけで、状態の受け取り先は null。
                unsafe { libc::waitpid(pid as libc::pid_t, std::ptr::null_mut(), libc::WNOHANG) };
            }
            let mut found = Vec::new();
            let mut queue = vec![me];
            while let Some(parent) = queue.pop() {
                for (pid, id) in children.get(&parent).map(Vec::as_slice).unwrap_or_default() {
                    if parent == me && *pid == self.watchdog.id() {
                        continue;
                    }
                    if parent != me || Some(*pid) != self.tool_pid {
                        found.push(Proc {
                            pid: *pid,
                            start_id: id.clone(),
                        });
                    }
                    queue.push(*pid);
                }
            }
            found.sort_unstable_by_key(|process| process.pid);
            Ok(found)
        }

        pub fn kill_descendants(&mut self) {
            if let Ok(found) = self.descendants() {
                super::kill_procs(&found);
            }
        }
    }

    impl Drop for Supervisor {
        fn drop(&mut self) {
            self._watchdog_trigger = None;
            let _ = self.watchdog.wait();
        }
    }

    #[cfg(test)]
    mod tests {
        use super::parse_stat;

        #[test]
        fn stat_is_parsed_past_a_name_that_is_not_utf8() {
            let mut stat = b"4242 (odd \xe3\x81 ) name) S 17 4242 4242".to_vec();
            stat.extend_from_slice(b" 0 -1 4194560 100 0 0 0 1 2 0 0 20 0 1 0 987654 1000 10\n");
            assert_eq!(parse_stat(&stat), Some((17, false, "987654".to_owned())));
            let zombie = b"7 (\xff) Z 1 7 7 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 55 0 0";
            assert_eq!(parse_stat(zombie), Some((1, true, "55".to_owned())));
            assert_eq!(parse_stat(b"7 (truncated"), None);
        }
    }
}

#[cfg(all(unix, not(target_os = "linux")))]
mod imp {
    use std::collections::HashMap;
    use std::io;
    use std::process::{Child, Command};

    use super::{MARKER_ENV, Proc};

    pub use super::unix_group::Group;

    pub fn kill_verified(pid: u32, expected_start_id: &str) -> io::Result<bool> {
        // プロセスを指し続けるハンドルがこの OS には無いので、確かめた直後に PID で終わらせる。
        if start_id(pid).as_deref() != Some(expected_start_id) {
            return Ok(false);
        }
        // SAFETY: 引数は整数だけで、メモリには触れない。
        if unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) } == 0 {
            return Ok(true);
        }
        match io::Error::last_os_error() {
            error if error.raw_os_error() == Some(libc::ESRCH) => Ok(false),
            error => Err(error),
        }
    }

    pub fn run_watchdog(_marker: &str) {}

    #[cfg(target_os = "macos")]
    fn bsd_info(pid: u32) -> Option<libc::proc_bsdinfo> {
        // SAFETY: 全部の欄が整数か整数の配列なので、0 で埋めた値は有効。
        let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
        let size = std::mem::size_of::<libc::proc_bsdinfo>() as libc::c_int;
        // SAFETY: 書き込み先は `info` で、渡した大きさはその大きさ。
        let written = unsafe {
            libc::proc_pidinfo(
                pid as libc::c_int,
                libc::PROC_PIDTBSDINFO,
                0,
                (&raw mut info).cast(),
                size,
            )
        };
        (written == size).then_some(info)
    }

    #[cfg(target_os = "macos")]
    pub fn start_id(pid: u32) -> Option<String> {
        const ZOMBIE: u32 = 5;
        let info = bsd_info(pid)?;
        (info.pbi_status != ZOMBIE)
            .then(|| format!("{}.{:06}", info.pbi_start_tvsec, info.pbi_start_tvusec))
    }

    #[cfg(target_os = "macos")]
    fn parents() -> HashMap<u32, u32> {
        // SAFETY: バッファを渡さない呼び出しは、必要な数を返すだけ。
        let count = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
        if count <= 0 {
            return HashMap::new();
        }
        let mut pids = vec![0 as libc::pid_t; count as usize + 64];
        let bytes = (pids.len() * std::mem::size_of::<libc::pid_t>()) as libc::c_int;
        // SAFETY: 書き込み先は `pids` で、渡した大きさはその大きさ (バイト)。
        let filled = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
        pids.truncate(filled.max(0) as usize);
        pids.into_iter()
            .filter(|&pid| pid > 0)
            .filter_map(|pid| Some((pid as u32, bsd_info(pid as u32)?.pbi_ppid)))
            .collect()
    }

    #[cfg(not(target_os = "macos"))]
    pub fn start_id(pid: u32) -> Option<String> {
        // SAFETY: シグナル 0 は相手がいるかを確かめるだけ。
        (unsafe { libc::kill(pid as libc::pid_t, 0) } == 0).then(String::new)
    }

    #[cfg(not(target_os = "macos"))]
    fn parents() -> HashMap<u32, u32> {
        HashMap::new()
    }

    const MARKER_SCAN_INTERVAL: std::time::Duration = std::time::Duration::from_millis(500);

    /// 環境変数に目印を持つ、自分以外のプロセス。親が先に終わって木からたどれなくなった子孫も、
    /// 引き継いだ環境変数で見つけられる。
    #[cfg(target_os = "macos")]
    fn marked(marker: &str) -> Vec<u32> {
        let needle = format!("\0{MARKER_ENV}={marker}\0").into_bytes();
        let me = std::process::id();
        let mut buffer = vec![0u8; 1024 * 1024];
        parents()
            .into_keys()
            .filter(|&pid| pid != me)
            .filter(|&pid| {
                let mut name = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid as libc::c_int];
                let mut size = buffer.len();
                // SAFETY: 書き込み先は `buffer` で、`size` はその大きさ。書かれた大きさが `size` に返る。
                let ok = unsafe {
                    libc::sysctl(
                        name.as_mut_ptr(),
                        name.len() as libc::c_uint,
                        buffer.as_mut_ptr().cast(),
                        &mut size,
                        std::ptr::null_mut(),
                        0,
                    )
                } == 0;
                ok && buffer[..size.min(buffer.len())]
                    .windows(needle.len())
                    .any(|window| window == needle.as_slice())
            })
            .collect()
    }

    #[cfg(not(target_os = "macos"))]
    fn marked(_marker: &str) -> Vec<u32> {
        Vec::new()
    }

    /// 子の親と開始時刻。親が `parent` でない・終了済みなら `None`。
    #[cfg(target_os = "macos")]
    fn child_of(pid: u32, parent: u32) -> Option<String> {
        let info = bsd_info(pid)?;
        (info.pbi_ppid == parent).then(|| start_id(pid)).flatten()
    }

    #[cfg(not(target_os = "macos"))]
    fn child_of(_pid: u32, _parent: u32) -> Option<String> {
        None
    }

    /// 親が終わった子孫は後から探せないので、見つけた子孫を開始時刻と一緒に覚えておく。
    pub struct Supervisor {
        /// 終了を受け取るまでは、この PID が他のプロセスに使い回されることは無い。
        tool_pid: Option<u32>,
        known: HashMap<u32, String>,
        marker: String,
        marker_scanned: Option<std::time::Instant>,
    }

    impl Supervisor {
        pub fn new() -> io::Result<Self> {
            Ok(Self {
                tool_pid: None,
                known: HashMap::new(),
                marker: super::new_marker(),
                marker_scanned: None,
            })
        }

        pub fn spawn(&mut self, command: &mut Command) -> io::Result<Child> {
            let child = command.env(MARKER_ENV, &self.marker).spawn()?;
            self.tool_pid = Some(child.id());
            Ok(child)
        }

        pub fn tool_exited(&mut self) {
            self.tool_pid = None;
        }

        fn scan_marked(&mut self) {
            if self
                .marker_scanned
                .is_some_and(|at| at.elapsed() < MARKER_SCAN_INTERVAL)
            {
                return;
            }
            self.marker_scanned = Some(std::time::Instant::now());
            for pid in marked(&self.marker) {
                if Some(pid) != self.tool_pid
                    && !self.known.contains_key(&pid)
                    && let Some(id) = start_id(pid)
                {
                    self.known.insert(pid, id);
                }
            }
        }

        fn still_known(&self, pid: u32) -> bool {
            Some(pid) == self.tool_pid
                || self
                    .known
                    .get(&pid)
                    .is_some_and(|id| start_id(pid).as_deref() == Some(id.as_str()))
        }

        pub fn observe(&mut self) {
            let parents = parents();
            let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
            for (&pid, &parent) in &parents {
                children.entry(parent).or_default().push(pid);
            }
            // 覚えた PID が別のプロセスに使い回されていたら、その子を子孫に数えない。一覧を取った後に
            // 確かめるので、ここで残ったものは一覧の時点でも同じプロセスだった。
            self.known
                .retain(|&pid, id| start_id(pid).as_deref() == Some(id.as_str()));
            let mut queue: Vec<u32> = self.tool_pid.into_iter().collect();
            queue.extend(self.known.keys().copied());
            while let Some(parent) = queue.pop() {
                for &pid in children.get(&parent).map(Vec::as_slice).unwrap_or_default() {
                    if Some(pid) == self.tool_pid || self.known.contains_key(&pid) {
                        continue;
                    }
                    // 子を読んだ後にも親が同じプロセスなら、読んだ子は確かにその親の子。
                    if let Some(id) = child_of(pid, parent)
                        && self.still_known(parent)
                    {
                        self.known.insert(pid, id);
                        queue.push(pid);
                    }
                }
            }
        }

        pub fn descendants(&mut self) -> io::Result<Vec<Proc>> {
            self.observe();
            self.scan_marked();
            self.known
                .retain(|&pid, id| start_id(pid).as_deref() == Some(id.as_str()));
            let mut found: Vec<Proc> = self
                .known
                .iter()
                .map(|(&pid, id)| Proc {
                    pid,
                    start_id: id.clone(),
                })
                .collect();
            found.sort_unstable_by_key(|process| process.pid);
            Ok(found)
        }

        pub fn kill_descendants(&mut self) {
            if let Ok(found) = self.descendants() {
                super::kill_procs(&found);
            }
        }
    }
}

#[cfg(windows)]
mod imp {
    use std::io;
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::process::{Child, Command};

    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
    };
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_BASIC_PROCESS_ID_LIST, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JobObjectBasicProcessIdList, JobObjectExtendedLimitInformation, QueryInformationJobObject,
        SetInformationJobObject, TerminateJobObject,
    };
    use windows_sys::Win32::System::Threading::{
        CREATE_SUSPENDED, GetCurrentProcess, GetExitCodeProcess, GetProcessTimes, OpenProcess,
        OpenThread, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, ResumeThread,
        THREAD_SUSPEND_RESUME, TerminateProcess,
    };

    use super::Proc;

    const STILL_ACTIVE: u32 = 259;

    struct Handle(HANDLE);

    impl Drop for Handle {
        fn drop(&mut self) {
            // SAFETY: 自分で開いた有効なハンドルを 1 回だけ閉じる。
            unsafe { CloseHandle(self.0) };
        }
    }

    fn open_process(pid: u32, access: u32) -> Option<Handle> {
        // SAFETY: 引数は整数だけ。失敗は null で返る。
        let handle = unsafe { OpenProcess(access, 0, pid) };
        (!handle.is_null()).then_some(Handle(handle))
    }

    fn start_id_of(process: &Handle) -> Option<String> {
        let mut exit_code = 0u32;
        // SAFETY: 有効なハンドルと、書き込み先の `exit_code` を渡す。
        if unsafe { GetExitCodeProcess(process.0, &mut exit_code) } == 0
            || exit_code != STILL_ACTIVE
        {
            return None;
        }
        let empty = FILETIME {
            dwLowDateTime: 0,
            dwHighDateTime: 0,
        };
        let (mut created, mut exited, mut kernel, mut user) = (empty, empty, empty, empty);
        // SAFETY: 有効なハンドルと、書き込み先の 4 つの FILETIME を渡す。
        let ok = unsafe {
            GetProcessTimes(process.0, &mut created, &mut exited, &mut kernel, &mut user)
        };
        (ok != 0).then(|| {
            format!(
                "{:08x}{:08x}",
                created.dwHighDateTime, created.dwLowDateTime
            )
        })
    }

    pub fn start_id(pid: u32) -> Option<String> {
        start_id_of(&open_process(pid, PROCESS_QUERY_LIMITED_INFORMATION)?)
    }

    /// 開始時刻を確かめたハンドルでそのまま終わらせるので、確かめた相手と終わらせる相手が食い違わない。
    pub fn kill_verified(pid: u32, expected_start_id: &str) -> io::Result<bool> {
        let Some(process) =
            open_process(pid, PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE)
        else {
            return if start_id(pid).is_none() {
                Ok(false)
            } else {
                Err(io::Error::last_os_error())
            };
        };
        if start_id_of(&process).as_deref() != Some(expected_start_id) {
            return Ok(false);
        }
        // SAFETY: 終了の権限で開いた有効なハンドルを渡す。
        if unsafe { TerminateProcess(process.0, 1) } != 0 {
            Ok(true)
        } else {
            Err(io::Error::last_os_error())
        }
    }

    pub fn run_watchdog(_marker: &str) {}

    fn resume_threads(pid: u32) -> io::Result<()> {
        // SAFETY: 引数は整数だけ。失敗は INVALID_HANDLE_VALUE で返る。
        let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) };
        if snapshot == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let snapshot = Handle(snapshot);
        // SAFETY: 全部の欄が整数なので、0 で埋めた値は有効。
        let mut entry: THREADENTRY32 = unsafe { std::mem::zeroed() };
        entry.dwSize = std::mem::size_of::<THREADENTRY32>() as u32;
        let mut resumed = false;
        // SAFETY: 有効な snapshot と、dwSize を入れた書き込み先を渡す。
        let mut more = unsafe { Thread32First(snapshot.0, &mut entry) } != 0;
        while more {
            if entry.th32OwnerProcessID == pid {
                // SAFETY: 引数は整数だけ。失敗は null で返る。
                let thread = unsafe { OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID) };
                if !thread.is_null() {
                    let thread = Handle(thread);
                    // SAFETY: 再開の権限で開いた有効なハンドルを渡す。
                    resumed |= unsafe { ResumeThread(thread.0) } != u32::MAX;
                }
            }
            // SAFETY: 上と同じ。
            more = unsafe { Thread32Next(snapshot.0, &mut entry) } != 0;
        }
        if resumed {
            Ok(())
        } else {
            Err(io::Error::other("could not resume the tool's main thread"))
        }
    }

    fn kill_on_close_job() -> io::Result<Handle> {
        // SAFETY: 名前も属性も無い Job Object を作る。失敗は null で返る。
        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return Err(io::Error::last_os_error());
        }
        let job = Handle(job);
        // SAFETY: 全部の欄が整数なので、0 で埋めた値は有効。
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        // SAFETY: 有効な Job と、種類に合った構造体とその大きさを渡す。
        let ok = unsafe {
            SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(job)
    }

    /// 起動したプロセスとその子孫を入れる Job Object。閉じると中の全部が終わる。
    pub struct Group {
        job: Handle,
    }

    impl Group {
        fn new() -> io::Result<Self> {
            Ok(Self {
                job: kill_on_close_job()?,
            })
        }

        /// 止めたまま起動して Job に入れてから動かすので、ツールが Job の外で子を作る隙が無い。
        fn start(&self, command: &mut Command, flags: u32) -> io::Result<Child> {
            let mut child = command.creation_flags(CREATE_SUSPENDED | flags).spawn()?;
            // SAFETY: 有効な Job と、生きている子プロセスのハンドルを渡す。
            let assigned = unsafe { AssignProcessToJobObject(self.job.0, child.as_raw_handle()) };
            let started = if assigned == 0 {
                Err(io::Error::last_os_error())
            } else {
                resume_threads(child.id())
            };
            if let Err(error) = started {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error);
            }
            Ok(child)
        }

        pub fn spawn(command: &mut Command) -> io::Result<(Self, Child)> {
            // 窓を持つアプリからコンソールのプログラムを呼ぶと、コンソールの窓が一瞬出る。
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let group = Self::new()?;
            let child = group.start(command, CREATE_NO_WINDOW)?;
            Ok((group, child))
        }

        pub fn has_exited(&self, child: &mut Child) -> io::Result<bool> {
            Ok(child.try_wait()?.is_some())
        }

        pub fn kill(&self, _child: &mut Child) {
            self.terminate();
        }

        fn terminate(&self) {
            // SAFETY: 有効な Job を渡す。
            unsafe { TerminateJobObject(self.job.0, 1) };
        }

        fn members(&self) -> io::Result<Vec<Proc>> {
            const CAPACITY: usize = 4096;
            let header = std::mem::offset_of!(JOBOBJECT_BASIC_PROCESS_ID_LIST, ProcessIdList);
            let words = header.div_ceil(std::mem::size_of::<usize>()) + CAPACITY;
            let mut buffer = vec![0usize; words];
            // SAFETY: 有効な Job と、usize の境界に揃えた書き込み先とその大きさ (バイト) を渡す。
            let ok = unsafe {
                QueryInformationJobObject(
                    self.job.0,
                    JobObjectBasicProcessIdList,
                    buffer.as_mut_ptr().cast(),
                    (words * std::mem::size_of::<usize>()) as u32,
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 {
                return Err(io::Error::last_os_error());
            }
            let list = buffer.as_ptr().cast::<JOBOBJECT_BASIC_PROCESS_ID_LIST>();
            // SAFETY: OS が埋めた数は、渡したバッファに収まる PID の数。
            let pids = unsafe {
                let count = ((*list).NumberOfProcessIdsInList as usize).min(CAPACITY);
                std::slice::from_raw_parts(
                    (&raw const (*list).ProcessIdList).cast::<usize>(),
                    count,
                )
            };
            let mut found: Vec<Proc> = pids
                .iter()
                .filter_map(|&pid| {
                    let pid = pid as u32;
                    Some(Proc {
                        pid,
                        start_id: start_id(pid)?,
                    })
                })
                .collect();
            found.sort_unstable_by_key(|process| process.pid);
            Ok(found)
        }
    }

    pub struct Supervisor {
        group: Group,
    }

    impl Supervisor {
        pub fn new() -> io::Result<Self> {
            // runner 自身を「閉じたら全部終わる」Job に入れる。子は作られた時から親の Job に入るので、
            // ツールを自分の Job に入れる前に runner が落ちても、止まったままのツールが残らない。
            // ハンドルは runner が終わるまで閉じない (閉じると runner 自身が終わる)。入れ子の Job を
            // 作れない環境では、この備えだけを省く。
            if let Ok(own) = kill_on_close_job() {
                // SAFETY: 有効な Job と、自分自身を指す擬似ハンドルを渡す。
                if unsafe { AssignProcessToJobObject(own.0, GetCurrentProcess()) } != 0 {
                    std::mem::forget(own);
                }
            }
            Ok(Self {
                group: Group::new()?,
            })
        }

        pub fn spawn(&mut self, command: &mut Command) -> io::Result<Child> {
            self.group.start(command, 0)
        }

        pub fn observe(&mut self) {}

        pub fn tool_exited(&mut self) {}

        pub fn descendants(&mut self) -> io::Result<Vec<Proc>> {
            self.group.members()
        }

        pub fn kill_descendants(&mut self) {
            self.group.terminate();
        }
    }
}
