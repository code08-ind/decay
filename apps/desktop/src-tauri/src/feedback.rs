//! In-app feedback (Settings → Feedback, Help → Send Feedback…): what people write is
//! posted to the Worker's `/feedback` (services/license-webhook/src/feedback.ts), which
//! emails the support inbox and files it next to the crash reports in Sentry. No GitHub
//! account needed (the old way was a prefilled GitHub issue).
//!
//! Diagnostics are opt-in (on by default in the form, shown before sending): the app and
//! OS versions, the mode, how many browsers and tabs are connected, the language. Never
//! addresses, titles, sites, rules or ids.

#![allow(clippy::needless_pass_by_value, reason = "Tauri commands take their arguments by value")]

use std::time::Duration;

use serde::Deserialize;
use serde_json::{Map, Value, json};
use tauri::{AppHandle, Manager as _};

use crate::commands::Res;
use crate::core::{AppError, Core};
use crate::i18n::{t, tf};

/// The Worker's feedback route.
pub const FEEDBACK_URL: &str =
    "https://decay-license-webhook.decay-license-webhook.workers.dev/feedback";

/// What the form sends.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackInput {
    /// `bug`, `idea`, `praise` or `other`.
    pub kind: String,
    pub message: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub include_diagnostics: bool,
    /// How long the form was open (the Worker drops instant posts as spam).
    #[serde(default)]
    pub elapsed_ms: u64,
}

/// The facts diagnostics may carry.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Facts {
    pub app_version: String,
    pub os: String,
    pub mode: Option<String>,
    pub browsers: Option<u32>,
    pub tabs: Option<u32>,
    pub locale: String,
}

/// The JSON body for the Worker.
pub fn payload(input: &FeedbackInput, facts: &Facts) -> Value {
    let mut body = Map::new();
    body.insert("kind".into(), json!(input.kind));
    body.insert("message".into(), json!(input.message));
    let email = input.email.as_deref().map(str::trim).filter(|e| !e.is_empty());
    if let Some(email) = email {
        body.insert("email".into(), json!(email));
    }
    body.insert("elapsedMs".into(), json!(input.elapsed_ms));
    body.insert("website".into(), json!(""));
    // The version always goes (it says which build the words are about); the rest only
    // when allowed.
    let mut diag = Map::new();
    diag.insert("appVersion".into(), json!(facts.app_version));
    if input.include_diagnostics {
        diag.insert("os".into(), json!(facts.os));
        diag.insert("locale".into(), json!(facts.locale));
        if let Some(mode) = &facts.mode {
            diag.insert("mode".into(), json!(mode));
        }
        if let Some(n) = facts.browsers {
            diag.insert("browsers".into(), json!(n.to_string()));
        }
        if let Some(n) = facts.tabs {
            diag.insert("tabs".into(), json!(n.to_string()));
        }
    }
    body.insert("diagnostics".into(), Value::Object(diag));
    Value::Object(body)
}

fn facts(app: &AppHandle) -> Facts {
    let status = app.state::<Core>().status();
    Facts {
        app_version: crate::help::app_version(app),
        os: crate::diagnostics::os_version(),
        mode: status
            .as_ref()
            .and_then(|s| serde_json::to_value(s.mode).ok())
            .and_then(|v| v.as_str().map(str::to_owned)),
        browsers: status.as_ref().and_then(|s| u32::try_from(s.browsers.len()).ok()),
        tabs: status.as_ref().map(|s| s.live_tabs),
        locale: crate::i18n::locale(),
    }
}

fn endpoint() -> String {
    // Debug builds only: a local Worker (`wrangler dev`).
    std::env::var("DECAY_FEEDBACK_URL")
        .ok()
        .filter(|_| cfg!(debug_assertions))
        .unwrap_or_else(|| FEEDBACK_URL.to_owned())
}

/// The Worker's error text (`{ error }`), else a generic one with the status.
fn refusal(status: u16, body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_owned))
        .unwrap_or_else(|| tf("feedback.failedStatus", &[("status", u64::from(status).into())]))
}

#[tauri::command]
pub async fn send_feedback(app: AppHandle, input: FeedbackInput) -> Res<()> {
    let body = payload(&input, &facts(&app));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| AppError::new("INTERNAL", e.to_string()))?;
    let res = client
        .post(endpoint())
        .header("X-Decay-Client", format!("app/{}", crate::help::app_version(&app)))
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            tracing::warn!("feedback not sent: {e}");
            AppError::new("NETWORK", t("feedback.offline"))
        })?;
    let status = res.status();
    if status.is_success() {
        tracing::info!("feedback sent");
        return Ok(());
    }
    let text = res.text().await.unwrap_or_default();
    tracing::warn!(status = status.as_u16(), "feedback refused");
    Err(AppError::new("FEEDBACK_REFUSED", refusal(status.as_u16(), &text)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(diag: bool) -> FeedbackInput {
        FeedbackInput {
            kind: "bug".into(),
            message: "Tabs show 0".into(),
            email: Some("  ".into()),
            include_diagnostics: diag,
            elapsed_ms: 9000,
        }
    }

    fn facts() -> Facts {
        Facts {
            app_version: "0.1.7".into(),
            os: "macOS 26.1".into(),
            mode: Some("shadow".into()),
            browsers: Some(1),
            tabs: Some(42),
            locale: "en".into(),
        }
    }

    #[test]
    fn diagnostics_only_when_allowed_and_the_version_always() {
        let without = payload(&input(false), &facts());
        assert_eq!(without["diagnostics"], json!({ "appVersion": "0.1.7" }));
        assert!(without.get("email").is_none(), "a blank email isn't sent");
        let with = payload(&input(true), &facts());
        assert_eq!(with["diagnostics"]["tabs"], "42");
        assert_eq!(with["diagnostics"]["os"], "macOS 26.1");
        assert_eq!(with["kind"], "bug");
        assert_eq!(with["website"], "");
    }

    #[test]
    fn the_workers_reason_is_shown() {
        assert_eq!(
            refusal(400, r#"{"error":"Please write a little more."}"#),
            "Please write a little more."
        );
        assert!(refusal(500, "oops").contains("500"));
    }
}
