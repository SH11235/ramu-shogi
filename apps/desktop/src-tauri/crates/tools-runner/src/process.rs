//! OS ごとのプロセスの扱い: 開始時刻での照合、ツールの起動、子孫の後始末。

use std::io;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

/// 自分から終わるのを待つ時間と、終わらせてから消えるのを待つ時間。
const SETTLE: Duration = Duration::from_secs(2);
const SETTLE_POLL: Duration = Duration::from_millis(50);

/// プロセスの開始時刻を OS の単位のまま文字列にしたもの。生きていなければ `None`。
pub fn start_id(pid: u32) -> Option<String> {
    imp::start_id(pid)
}

pub fn is_alive_with(pid: u32, expected_start_id: &str) -> bool {
    start_id(pid).as_deref() == Some(expected_start_id)
}

pub fn kill_pid(pid: u32) {
    // Unix の kill は 0 と負の PID を「プロセスのまとまり全部」と読むので、1 個のプロセスを
    // 指さない値は渡さない。
    if pid > 1 && i32::try_from(pid).is_ok() {
        imp::kill_pid(pid);
    }
}

/// ツールとその子孫を 1 つのまとまりとして持つ。
pub struct Supervisor {
    inner: imp::Supervisor,
}

impl Supervisor {
    /// ツールを起動する前に呼ぶ (Windows の Job Object と Linux の subreaper はここで用意する)。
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

    /// ツールと子孫をすぐ終わらせる。
    pub fn kill_all(&mut self, tool: &mut Child) {
        let _ = tool.kill();
        self.inner.kill_descendants();
    }

    /// ツールが終わった後に残った子孫を、`grace` だけ待ってから終わらせる。それでも残った PID を返す。
    pub fn reap_leftovers(&mut self, grace: bool) -> Vec<u32> {
        if grace {
            wait_until(SETTLE, || self.inner.descendants().is_empty());
        }
        if self.inner.descendants().is_empty() {
            return Vec::new();
        }
        self.inner.kill_descendants();
        wait_until(SETTLE, || {
            let remaining = self.inner.descendants();
            if !remaining.is_empty() {
                self.inner.kill_descendants();
            }
            remaining.is_empty()
        });
        self.inner.descendants()
    }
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

#[cfg(target_os = "linux")]
mod imp {
    use std::collections::HashMap;
    use std::fs;
    use std::io;
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command};

    struct Stat {
        ppid: u32,
        zombie: bool,
        start_ticks: String,
    }

    fn read_stat(pid: u32) -> Option<Stat> {
        let text = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        // 2 番目の欄 (実行ファイルの名前) は空白や括弧を含み得るので、最後の `)` の後ろから数える。
        let rest = text.get(text.rfind(')')? + 1..)?;
        let fields: Vec<&str> = rest.split_ascii_whitespace().collect();
        Some(Stat {
            zombie: *fields.first()? == "Z",
            ppid: fields.get(1)?.parse().ok()?,
            start_ticks: (*fields.get(19)?).to_owned(),
        })
    }

    fn boot_id() -> String {
        fs::read_to_string("/proc/sys/kernel/random/boot_id")
            .map(|text| text.trim().to_owned())
            .unwrap_or_default()
    }

    pub fn start_id(pid: u32) -> Option<String> {
        let stat = read_stat(pid)?;
        (!stat.zombie).then(|| format!("{}:{}", boot_id(), stat.start_ticks))
    }

    pub fn kill_pid(pid: u32) {
        // SAFETY: 引数は整数だけで、メモリには触れない。
        unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) };
    }

    pub struct Supervisor {
        tool_pid: Option<u32>,
    }

    impl Supervisor {
        pub fn new() -> io::Result<Self> {
            // SAFETY: 引数は整数だけで、メモリには触れない。
            if unsafe { libc::prctl(libc::PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) } != 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(Self { tool_pid: None })
        }

        pub fn spawn(&mut self, command: &mut Command) -> io::Result<Child> {
            let runner = std::process::id();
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

        /// 自分にぶら下がったプロセスのうち、ツール本体と終了済みのものを除いたもの。
        pub fn descendants(&mut self) -> Vec<u32> {
            let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
            let mut zombies = Vec::new();
            let me = std::process::id();
            if let Ok(entries) = fs::read_dir("/proc") {
                for entry in entries.flatten() {
                    let Some(pid) = entry
                        .file_name()
                        .to_str()
                        .and_then(|name| name.parse().ok())
                    else {
                        continue;
                    };
                    let Some(stat) = read_stat(pid) else { continue };
                    if stat.zombie {
                        if stat.ppid == me && Some(pid) != self.tool_pid {
                            zombies.push(pid);
                        }
                        continue;
                    }
                    children.entry(stat.ppid).or_default().push(pid);
                }
            }
            for pid in zombies {
                // SAFETY: 終了済みの自分の子を回収するだけで、状態の受け取り先は null。
                unsafe { libc::waitpid(pid as libc::pid_t, std::ptr::null_mut(), libc::WNOHANG) };
            }
            let mut found = Vec::new();
            let mut queue = vec![me];
            while let Some(parent) = queue.pop() {
                for &pid in children.get(&parent).map(Vec::as_slice).unwrap_or_default() {
                    if Some(pid) != self.tool_pid || parent != me {
                        found.push(pid);
                    }
                    queue.push(pid);
                }
            }
            found.sort_unstable();
            found
        }

        pub fn kill_descendants(&mut self) {
            for pid in self.descendants() {
                super::kill_pid(pid);
            }
        }
    }
}

#[cfg(all(unix, not(target_os = "linux")))]
mod imp {
    use std::collections::HashMap;
    use std::io;
    use std::process::{Child, Command};

    pub fn kill_pid(pid: u32) {
        // SAFETY: 引数は整数だけで、メモリには触れない。
        unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) };
    }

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

    const MARKER_ENV: &str = "RAMU_TOOLS_RUNNER";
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

    /// 親が終わった子孫は後から探せないので、見つけた子孫を開始時刻と一緒に覚えておく。
    pub struct Supervisor {
        tool_pid: Option<u32>,
        known: HashMap<u32, String>,
        marker: String,
        marker_scanned: Option<std::time::Instant>,
    }

    impl Supervisor {
        pub fn new() -> io::Result<Self> {
            let nanos = std::time::UNIX_EPOCH
                .elapsed()
                .unwrap_or_default()
                .as_nanos();
            Ok(Self {
                tool_pid: None,
                known: HashMap::new(),
                marker: format!("{}-{nanos}", std::process::id()),
                marker_scanned: None,
            })
        }

        pub fn spawn(&mut self, command: &mut Command) -> io::Result<Child> {
            let child = command.env(MARKER_ENV, &self.marker).spawn()?;
            self.tool_pid = Some(child.id());
            Ok(child)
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

        pub fn observe(&mut self) {
            let Some(tool) = self.tool_pid else { return };
            let parents = parents();
            let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
            for (&pid, &parent) in &parents {
                children.entry(parent).or_default().push(pid);
            }
            let mut queue: Vec<u32> = vec![tool];
            queue.extend(self.known.keys().copied());
            while let Some(parent) = queue.pop() {
                for &pid in children.get(&parent).map(Vec::as_slice).unwrap_or_default() {
                    if pid != tool
                        && !self.known.contains_key(&pid)
                        && let Some(id) = start_id(pid)
                    {
                        self.known.insert(pid, id);
                        queue.push(pid);
                    }
                }
            }
        }

        pub fn descendants(&mut self) -> Vec<u32> {
            self.observe();
            self.scan_marked();
            self.known
                .retain(|&pid, id| start_id(pid).as_deref() == Some(id.as_str()));
            let mut found: Vec<u32> = self.known.keys().copied().collect();
            found.sort_unstable();
            found
        }

        pub fn kill_descendants(&mut self) {
            for pid in self.descendants() {
                super::kill_pid(pid);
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
        CREATE_SUSPENDED, GetExitCodeProcess, GetProcessTimes, OpenProcess, OpenThread,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, ResumeThread, THREAD_SUSPEND_RESUME,
        TerminateProcess,
    };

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

    pub fn start_id(pid: u32) -> Option<String> {
        let process = open_process(pid, PROCESS_QUERY_LIMITED_INFORMATION)?;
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

    pub fn kill_pid(pid: u32) {
        if let Some(process) = open_process(pid, PROCESS_TERMINATE) {
            // SAFETY: 終了の権限で開いた有効なハンドルを渡す。
            unsafe { TerminateProcess(process.0, 1) };
        }
    }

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

    pub struct Supervisor {
        job: Handle,
    }

    impl Supervisor {
        pub fn new() -> io::Result<Self> {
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
            Ok(Self { job })
        }

        /// 止めたまま起動して Job に入れてから動かすので、ツールが Job の外で子を作る隙が無い。
        pub fn spawn(&mut self, command: &mut Command) -> io::Result<Child> {
            let mut child = command.creation_flags(CREATE_SUSPENDED).spawn()?;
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

        pub fn observe(&mut self) {}

        pub fn descendants(&mut self) -> Vec<u32> {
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
                return Vec::new();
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
            let mut found: Vec<u32> = pids
                .iter()
                .map(|&pid| pid as u32)
                .filter(|&pid| start_id(pid).is_some())
                .collect();
            found.sort_unstable();
            found
        }

        pub fn kill_descendants(&mut self) {
            // SAFETY: 有効な Job を渡す。
            unsafe { TerminateJobObject(self.job.0, 1) };
        }
    }
}
