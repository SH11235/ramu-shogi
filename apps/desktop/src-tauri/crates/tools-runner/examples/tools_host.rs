//! RAMU_TOOLS_BUNDLE_DIR と RAMU_TOOLS_RUNNER を指定し、引数に検証用データディレクトリを渡す。
//! 標準入力に 1 行ずつ {"op":"list"}、{"op":"describe","tool":"gensfen"} などを送る。
use ramu_tools_runner::{
    error::ToolsError,
    host::{RevealTarget, StartArgs, ToolsHost},
};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::{env, io};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum Command {
    List,
    Describe {
        tool: String,
    },
    Validate {
        tool: String,
        values: Map<String, Value>,
        parent: Option<String>,
    },
    Start {
        tool: String,
        id: String,
        values: Map<String, Value>,
        parent: Option<String>,
        #[serde(default)]
        overwrites: Vec<String>,
        #[serde(default)]
        nnue_ids: Vec<String>,
    },
    Get {
        id: String,
    },
    Stop {
        id: String,
        mode: ramu_tools_runner::files::StopMode,
    },
    Restart {
        id: String,
    },
    Summary {
        id: String,
    },
    Artifact {
        id: String,
        path: String,
    },
    Directory {
        id: String,
    },
    Reserve {
        id: String,
    },
}

fn run(host: &ToolsHost, command: Command) -> Result<Value, ToolsError> {
    let resolve = |_: &str| Err("Only bundled engines are supported".to_owned());
    Ok(match command {
        Command::List => json!(host.list_tools(None)),
        Command::Describe { tool } => host
            .resolve_tool(&format!("bundled:{tool}"), None)?
            .describe
            .raw
            .clone(),
        Command::Validate {
            tool,
            values,
            parent,
        } => {
            let id = format!("bundled:{tool}");
            json!(if let Some(parent) = parent {
                host.validate_restart(&id, &values, &parent, None, &resolve)?
            } else {
                host.validate(&host.resolve_tool(&id, None)?, &values, &resolve)?
            })
        }
        Command::Start {
            tool,
            id,
            values,
            parent,
            overwrites,
            nnue_ids,
        } => json!(host.start_job(
            StartArgs {
                job_id: id,
                tool_id: format!("bundled:{tool}"),
                title: tool,
                values,
                parent_job_id: parent,
                confirmed_overwrites: overwrites,
                nnue_ids,
                saved_engine_options: None,
            },
            None,
            &resolve
        )?),
        Command::Get { id } => json!(host.get_job(&id)?),
        Command::Stop { id, mode } => {
            host.stop_job(&id, mode)?;
            Value::Null
        }
        Command::Restart { id } => json!(host.restart_plan(&id, None)?),
        Command::Summary { id } => json!(host.match_summary(&id, None)?),
        Command::Artifact { id, path } => {
            json!(host.reveal_path(&id, RevealTarget::Artifact, Some(&path))?)
        }
        Command::Directory { id } => json!(host.reveal_path(&id, RevealTarget::JobDir, None)?),
        Command::Reserve { id } => json!(host.reserve_nnue_change(&id)?.is_some()),
    })
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let Some(bundle) = env::var_os("RAMU_TOOLS_BUNDLE_DIR") else {
        return Ok(());
    };
    let runner = env::var_os("RAMU_TOOLS_RUNNER").ok_or("missing runner")?;
    let data = env::args_os().nth(1).ok_or("missing data directory")?;
    let host =
        ToolsHost::new(data.into(), Some(bundle.into())).with_runner_override(Some(runner.into()));
    for line in io::stdin().lines() {
        let reply = run(&host, serde_json::from_str(&line?)?);
        println!("{}", serde_json::to_string(&reply)?);
    }
    Ok(())
}
