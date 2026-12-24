//! Development wheel diagnostics are saved in the TypeNap project root.
//! Release builds require an explicit TYPENAP_WHEEL_TRACE output file path.
//! No wheel-path file I/O: flush when a native browser is hidden/navigated/closed.
use std::{cell::RefCell, fmt, fs::OpenOptions, io::Write, path::PathBuf, time::Instant};

const LIMIT: usize = 50_000;

fn trace_path() -> Option<PathBuf> {
  #[cfg(debug_assertions)]
  {
    // WRY is vendored at <project>/vendor/wry. Keep diagnostics visible next
    // to the project, regardless of the launcher working directory or old env.
    Some(PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent()?.parent()?.join("typenap-wheel.tsv"))
  }
  #[cfg(not(debug_assertions))]
  {
    std::env::var_os("TYPENAP_WHEEL_TRACE").filter(|p| !p.is_empty()).map(PathBuf::from)
  }
}
struct Trace {
  path: PathBuf,
  start: Instant,
  sequence: u64,
  rows: Vec<String>,
  omitted: usize,
}

thread_local! {
  static TRACE: RefCell<Option<Trace>> = RefCell::new(
    trace_path().map(|path| Trace {
      path, start: Instant::now(), sequence: 0,
      rows: Vec::with_capacity(4096), omitted: 0,
    })
  );
}

impl Trace {
  fn record(&mut self, id: u64, stage: &str, details: fmt::Arguments<'_>) {
    if self.rows.len() < LIMIT {
      self.rows.push(format!(
        "{}\t{}\t{id}\t{stage}\t{details}\n",
        std::process::id(),
        self.start.elapsed().as_micros()
      ));
    } else {
      self.omitted += 1;
    }
  }
}

pub(super) fn raw(hwnd: usize, message: u32, wparam: usize, message_time: i32) -> u64 {
  TRACE.with(|slot| {
    let mut slot = slot.borrow_mut();
    let Some(trace) = slot.as_mut() else { return 0 };
    trace.sequence += 1;
    let id = trace.sequence;
    let word = ((wparam >> 16) & 0xffff) as u16;
    trace.record(id, "raw", format_args!(
      "hwnd={hwnd:#x} msg={message:#x} wparam={wparam:#x} high_word={word:#06x} delta={} ctrl={} message_ms={message_time}",
      word as i16, wparam & 8 != 0,
    ));
    id
  })
}

pub(super) fn event(id: u64, stage: &str, details: fmt::Arguments<'_>) {
  if id == 0 {
    return;
  }
  TRACE.with(|slot| {
    if let Some(trace) = slot.borrow_mut().as_mut() {
      trace.record(id, stage, details);
    }
  });
}

pub(super) fn direct(stage: &str, details: fmt::Arguments<'_>) -> u64 {
  TRACE.with(|slot| {
    let mut slot = slot.borrow_mut();
    let Some(trace) = slot.as_mut() else { return 0 };
    trace.sequence += 1;
    let id = trace.sequence;
    trace.record(id, stage, details);
    id
  })
}

pub(super) fn flush() {
  let _ = TRACE.try_with(|slot| {
    let mut slot = slot.borrow_mut();
    let Some(trace) = slot.as_mut() else { return };
    if trace.rows.is_empty() && trace.omitted == 0 {
      return;
    }
    let result = (|| -> std::io::Result<()> {
      let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&trace.path)?;
      if file.metadata()?.len() == 0 {
        writeln!(file, "pid\tt_us\twheel_id\tstage\tdetails")?;
      }
      for row in &trace.rows {
        file.write_all(row.as_bytes())?;
      }
      if trace.omitted != 0 {
        writeln!(
          file,
          "# omitted_rows={} (capture buffer full)",
          trace.omitted
        )?;
      }
      file.flush()
    })();
    match result {
      Ok(()) => {
        trace.rows.clear();
        trace.omitted = 0;
      }
      Err(error) => eprintln!(
        "Wheel trace save failed ({}): {error}",
        trace.path.display()
      ),
    }
  });
}
