// Always close an opened scene transaction, including partial layout failures.
// The caller runs all three stages in one UI task, without async round trips.
pub(super) fn apply<T>(
    begin: impl FnOnce() -> Result<(), String>,
    updates: impl IntoIterator<Item = T>,
    mut update: impl FnMut(T) -> Result<(), String>,
    end: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    begin()?;
    let result = updates.into_iter().try_for_each(&mut update);
    end()?;
    result
}

#[cfg(test)]
mod tests {
    use super::apply;
    use std::cell::RefCell;

    fn trace(failures: &[&str]) -> (Vec<&'static str>, Result<(), String>) {
        let calls = RefCell::new(Vec::new());
        let stage = |name| {
            calls.borrow_mut().push(name);
            if failures.contains(&name) {
                Err(format!("{name} failed"))
            } else {
                Ok(())
            }
        };
        let result = apply(
            || stage("begin"),
            ["a", "b"],
            |page| stage(page),
            || stage("commit"),
        );
        (calls.into_inner(), result)
    }

    #[test]
    fn all_pages_update_between_one_begin_and_commit() {
        let (calls, result) = trace(&[]);
        assert_eq!(result, Ok(()));
        assert_eq!(calls, ["begin", "a", "b", "commit"]);
    }

    #[test]
    fn a_failed_update_still_closes_the_transaction() {
        let (calls, result) = trace(&["a"]);
        assert_eq!(result, Err("a failed".into()));
        assert_eq!(calls, ["begin", "a", "commit"]);
    }

    #[test]
    fn a_failed_begin_does_not_apply_or_end_a_transaction() {
        let (calls, result) = trace(&["begin"]);
        assert_eq!(result, Err("begin failed".into()));
        assert_eq!(calls, ["begin"]);
    }

    #[test]
    fn commit_failure_is_reported_even_when_an_update_also_failed() {
        let (calls, result) = trace(&["a", "commit"]);
        assert_eq!(result, Err("commit failed".into()));
        assert_eq!(calls, ["begin", "a", "commit"]);
    }
}
