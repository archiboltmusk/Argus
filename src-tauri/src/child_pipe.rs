use tokio::process::{Child, ChildStdin, Command};

pub fn take_stdin(child: &mut Child) -> Option<ChildStdin> {
    child.stdin.take()
}

pub async fn wait_with_output(child: Child) -> std::io::Result<std::process::Output> {
    child.wait_with_output().await
}

pub async fn output(command: &mut Command) -> std::io::Result<std::process::Output> {
    command.output().await
}
