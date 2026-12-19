// Keep application commands separate from WebKit's positive per-request IDs.
use block2::RcBlock;
use objc2::{rc::Retained, sel, MainThreadOnly, Message};
use objc2_app_kit::{NSAlert, NSModalResponseOK, NSPrintInfo, NSSavePanel};
use objc2_foundation::{
    NSArray, NSData, NSDataWritingOptions, NSError, NSObjectProtocol, NSString,
};
use objc2_web_kit::WKWebView;
use serde_json::{json, Value};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    AppHandle, Manager,
};

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Output {
    Archive,
    Print,
    Pdf,
}

const ITEMS: [(Output, i32, &str, &str, Option<&str>, &str); 3] = [
    (
        Output::Archive,
        -1,
        "nap.archive",
        "ページを保存…",
        Some("Cmd+S"),
        "⌘S",
    ),
    (Output::Print, -2, "nap.print", "印刷…", Some("Cmd+P"), "⌘P"),
    (Output::Pdf, -3, "nap.pdf", "PDFとして保存…", None, ""),
];

pub(crate) fn append(rows: &mut Vec<Value>) {
    if !rows.is_empty() {
        rows.push(json!({"label":"", "isSeparator":true}));
    }
    for (_, id, _, label, _, shortcut) in ITEMS {
        rows.push(json!({"label":label, "commandId":id, "shortcut":shortcut, "pageOutput":true}));
    }
}

pub(crate) fn command(id: i32) -> Option<Output> {
    ITEMS.iter().find(|item| item.1 == id).map(|item| item.0)
}

pub(crate) fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    for entry in menu.items()? {
        if let Some(file) = entry.as_submenu() {
            if file.text()? != "File" {
                continue;
            }
            for (index, (_, _, id, label, accelerator, _)) in ITEMS.into_iter().enumerate() {
                file.insert(
                    &MenuItem::with_id(app, id, label, true, accelerator)?,
                    index,
                )?;
            }
            file.insert(&PredefinedMenuItem::separator(app)?, ITEMS.len())?;
            break;
        }
    }
    Ok(menu)
}

pub(crate) fn menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    let Some(&(output, ..)) = ITEMS.iter().find(|item| item.2 == event.id().as_ref()) else {
        return;
    };
    // This demo owns a single browser child. Never export the React shell.
    if let Some((_, child)) = app
        .webviews()
        .into_iter()
        .find(|(label, _)| label.starts_with("browser-"))
    {
        if let Err(error) = child.with_webview(move |platform| {
            // Tauri supplies a live WKWebView on the main thread for this callback.
            let view = unsafe { &*platform.inner().cast::<WKWebView>() };
            run(view, output);
        }) {
            eprintln!("Page output failed: {error}");
        }
    }
}

fn filename(title: &str, extension: &str) -> String {
    let clean: String = title
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | ':' | '\\') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let mut stem = clean.trim_matches(|c: char| c.is_whitespace() || c == '.');
    while stem.len() > 180 {
        stem = &stem[..stem.char_indices().next_back().unwrap().0];
    }
    format!(
        "{}.{extension}",
        if stem.is_empty() { "ページ" } else { stem }
    )
}

fn alert(view: &WKWebView, message: &str) {
    let panel = NSAlert::new(view.mtm());
    panel.setMessageText(&NSString::from_str(message));
    panel.runModal();
}

fn save(view: &WKWebView, data: Retained<NSData>, name: &str, extension: &'static str) {
    let Some(window) = view.window() else { return };
    if window.attachedSheet().is_some() || view.isHidden() {
        return;
    }
    let panel = NSSavePanel::savePanel(view.mtm());
    panel.setCanCreateDirectories(true);
    panel.setAllowsOtherFileTypes(false);
    panel.setExtensionHidden(false);
    // Keep compatibility with older macOS deployment targets.
    #[allow(deprecated)]
    panel.setAllowedFileTypes(Some(&NSArray::from_slice(&[&*NSString::from_str(
        extension,
    )])));
    panel.setNameFieldStringValue(&NSString::from_str(name));
    let dialog = panel.clone();
    let view = view.retain();
    let done = RcBlock::new(move |response| {
        if response != NSModalResponseOK {
            return;
        }
        let Some(url) = dialog.URL() else { return };
        if !url
            .pathExtension()
            .is_some_and(|ext| ext.to_string().eq_ignore_ascii_case(extension))
        {
            alert(&view, "保存形式と拡張子が一致しません。");
            return;
        }
        if let Err(error) = data.writeToURL_options_error(&url, NSDataWritingOptions::Atomic) {
            alert(
                &view,
                &format!("保存できませんでした。\n{}", error.localizedDescription()),
            );
        }
    });
    panel.beginSheetModalForWindow_completionHandler(&window, &done);
}

pub(crate) fn run(view: &WKWebView, output: Output) {
    let Some(window) = view.window() else { return };
    if view.isHidden() || window.attachedSheet().is_some() {
        return;
    }
    let selector = match output {
        Output::Print => sel!(printOperationWithPrintInfo:),
        Output::Archive => sel!(createWebArchiveDataWithCompletionHandler:),
        Output::Pdf => sel!(createPDFWithConfiguration:completionHandler:),
    };
    if !view.respondsToSelector(selector) {
        alert(view, "この機能には macOS 11 以降が必要です。");
        return;
    }
    // WebKit operations are invoked on main, after checking selector availability.
    if output == Output::Print {
        unsafe {
            let operation = view.printOperationWithPrintInfo(&NSPrintInfo::sharedPrintInfo());
            operation.setShowsPrintPanel(true);
            operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                &window,
                None,
                None,
                std::ptr::null_mut(),
            );
        }
        return;
    }
    let extension = if output == Output::Pdf {
        "pdf"
    } else {
        "webarchive"
    };
    let title = unsafe { view.title() }
        .map(|s| s.to_string())
        .unwrap_or_default();
    let name = filename(&title, extension);
    let child = view.retain();
    let done = RcBlock::new(move |data: *mut NSData, error: *mut NSError| {
        // WebKit owns both callback arguments. Retain the bytes for the save sheet.
        if let Some(err) = unsafe { error.as_ref() } {
            alert(
                &child,
                &format!(
                    "ページを変換できませんでした。\n{}",
                    err.localizedDescription()
                ),
            );
        } else if let Some(bytes) = unsafe { data.as_ref() }.filter(|d| d.len() > 0) {
            save(&child, bytes.retain(), &name, extension);
        } else {
            alert(&child, "保存できるデータがありません。");
        }
    });
    unsafe {
        match output {
            Output::Archive => view.createWebArchiveDataWithCompletionHandler(&done),
            Output::Pdf => view.createPDFWithConfiguration_completionHandler(None, &done),
            Output::Print => unreachable!(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_commands_are_distinct_from_native_commands() {
        let mut rows = vec![json!({"label": "コピー", "commandId": 1})];
        append(&mut rows);
        assert_eq!(rows.len(), 5);
        assert_eq!(rows[1]["isSeparator"], true);
        assert_eq!(command(1), None);
        assert_eq!(command(-4), None);
        for (row, expected) in rows[2..]
            .iter()
            .zip([Output::Archive, Output::Print, Output::Pdf])
        {
            assert_eq!(
                command(row["commandId"].as_i64().unwrap() as i32),
                Some(expected)
            );
            assert_eq!(row["pageOutput"], true);
        }
        let mut empty = vec![];
        append(&mut empty);
        assert_eq!(empty.len(), 3);
    }

    #[test]
    fn page_titles_produce_safe_filenames() {
        assert_eq!(filename(" . ", "pdf"), "ページ.pdf");
        assert_eq!(
            filename("書類/見本:1", "webarchive"),
            "書類_見本_1.webarchive"
        );
        assert!(filename(&"🐑".repeat(300), "pdf").len() <= 184);
    }
}
