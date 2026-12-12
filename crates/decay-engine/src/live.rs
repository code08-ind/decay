//! Open tabs and windows with how far along they are (the Library's Overview, "Open
//! now"): how many active hours each has gone unused, what protects it, and what happens
//! next at how many hours. It reads the same policy decisions sweeps use, so the times
//! shown are the times things happen. Read-only: nothing is aged, marked or saved here.

use decay_core::policy::{close_allowed, evaluate, tab_archive_hours};
use decay_core::{Decision, FormInput, ItemState, ProtectedBy, Signals};
use decay_store::Item;

use crate::engine::Engine;
use crate::sweep::{excluded, target};

/// What happens to an open item next.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NextStep {
    /// Shown as stale (nothing is done to it yet).
    Stale,
    /// A window is minimised.
    Hide,
    /// A tab is closed and kept in the archive.
    Archive,
    /// A hidden folder window is closed and kept in the archive (Pro).
    Close,
}

/// One open tab or window.
#[derive(Debug, Clone, PartialEq)]
pub struct LiveAge {
    pub item: Item,
    /// Kept as it is right now, and why (then there's no next step).
    pub protected: Option<ProtectedBy>,
    /// The next step and the active hours at which it happens; at or below the item's
    /// age, it happens at the next sweep. `None`: protected, or nothing more will happen
    /// (a minimised window Decay doesn't close).
    pub next: Option<(NextStep, f64)>,
}

impl Engine {
    /// Every open tab of the connected browsers and every tracked app window (not those
    /// mid-archive), with its age and next step. Sorted: the soonest next step first,
    /// protected and finished items last, oldest first among equals.
    pub fn live_ages(&self, now: i64) -> Vec<LiveAge> {
        let policy = &self.policy;
        let ctx = policy.ctx(now, self.config.pro);
        let mut out = Vec::new();

        for conn in self.conns.values() {
            let Some(a) = Self::live_adapter(conn, now) else { continue };
            for tab in a.tabs.values() {
                let Some(item) = tab
                    .item
                    .as_ref()
                    .filter(|i| matches!(i.state, ItemState::Active | ItemState::Stale))
                else {
                    continue;
                };
                if excluded(item, policy) {
                    continue;
                }
                let form_input = a.form_input(tab, now);
                let signals = Signals {
                    in_use: tab.info.active,
                    audible: tab.info.audible,
                    form_input,
                    save_state: item.save_state,
                };
                let (protected, next) = match evaluate(&target(item), &signals, &ctx) {
                    Decision::Protect { by, .. } => (Some(by), None),
                    Decision::Keep { threshold, .. } => {
                        (None, Some((NextStep::Stale, threshold.stale)))
                    }
                    Decision::Stale { threshold, .. } => {
                        let at = tab_archive_hours(threshold, item.url.as_deref(), form_input);
                        (None, Some((NextStep::Archive, at)))
                    }
                    // Tabs are never hidden; archiving is due now.
                    Decision::Hide { .. } | Decision::Archive { .. } => {
                        (None, Some((NextStep::Archive, hours(item))))
                    }
                };
                out.push(LiveAge { item: item.clone(), protected, next });
            }
        }

        if self.wants_windows() {
            let front = self.fresh_platform(now).and_then(|p| p.frontmost.as_ref()).map(|f| f.pid);
            for t in self.app_windows.tracked.values() {
                let item = &t.item;
                if !matches!(item.state, ItemState::Active | ItemState::Stale | ItemState::Hidden) {
                    continue;
                }
                let signals = Signals {
                    in_use: t.focused && front == Some(t.pid) && !t.minimized,
                    audible: false,
                    form_input: FormInput::NotApplicable,
                    save_state: item.save_state,
                };
                let policy_target = target(item);
                let closable = close_allowed(&policy_target, &ctx);
                let decision = evaluate(&policy_target, &signals, &ctx);
                let (protected, next) = match decision {
                    Decision::Protect { by, .. } => (Some(by), None),
                    Decision::Keep { threshold, .. } => {
                        (None, Some((NextStep::Stale, threshold.stale)))
                    }
                    Decision::Stale { threshold, .. } => {
                        (None, Some((NextStep::Hide, threshold.hidden)))
                    }
                    Decision::Hide { threshold, kept_by, .. } => {
                        if item.state != ItemState::Hidden {
                            (None, Some((NextStep::Hide, hours(item))))
                        } else if let Some(by) = kept_by {
                            // Past the archive threshold but its document isn't saved.
                            (Some(by), None)
                        } else if closable {
                            (None, Some((NextStep::Close, threshold.archive)))
                        } else {
                            (None, None) // stays minimised
                        }
                    }
                    Decision::Archive { .. } => {
                        // Closed only once it's hidden: minimised first.
                        let step = if item.state == ItemState::Hidden {
                            NextStep::Close
                        } else {
                            NextStep::Hide
                        };
                        (None, Some((step, hours(item))))
                    }
                };
                out.push(LiveAge { item: item.clone(), protected, next });
            }
        }

        out.sort_by(|x, y| {
            let remaining = |l: &LiveAge| l.next.map(|(_, at)| (at - hours(&l.item)).max(0.0));
            match (remaining(x), remaining(y)) {
                (Some(a), Some(b)) => a.total_cmp(&b),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => std::cmp::Ordering::Equal,
            }
            .then_with(|| y.item.active_age_s.cmp(&x.item.active_age_s))
            .then_with(|| x.item.id.cmp(&y.item.id))
        });
        out
    }
}

#[allow(clippy::cast_precision_loss, reason = "ages are far below 2^52 s")]
fn hours(item: &Item) -> f64 {
    item.active_age_s as f64 / 3600.0
}
