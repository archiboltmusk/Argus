use std::future::Future;
use std::time::Duration;

pub(crate) async fn run(
    app: &tauri::AppHandle,
    args: Vec<String>,
    timeout: Duration,
    label: &str,
) -> Result<crate::trailer::YtDlpOutput, String> {
    let output = crate::trailer::run_yt_dlp(app, args, timeout, label).await?;
    if !output.success {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = if stderr.trim().is_empty() {
            stdout.trim()
        } else {
            stderr.trim()
        };
        if detail.is_empty() {
            return Err(format!("yt-dlp {label} failed"));
        }
        return Err(format!("yt-dlp {label} failed: {detail}"));
    }
    Ok(output)
}

pub(crate) async fn run_validated<T, F, Fut>(
    app: &tauri::AppHandle,
    args: Vec<String>,
    timeout: Duration,
    label: &str,
    validator: F,
) -> Result<T, String>
where
    F: FnOnce(crate::trailer::YtDlpOutput) -> Fut,
    Fut: Future<Output = Result<T, String>>,
{
    let output = run(app, args, timeout, label).await?;
    validator(output).await
}
