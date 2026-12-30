use super::{on_webview, CookieEntry, CookieKey, DeleteBatch, DeleteSelection};
use block2::RcBlock;
use objc2_foundation::{NSArray, NSHTTPCookie};
use objc2_web_kit::WKWebView;
use std::ptr::NonNull;
use tauri::Webview;

pub(super) async fn read_or_delete(
    view: &Webview,
    selection: Option<DeleteSelection>,
) -> Result<Vec<CookieEntry>, String> {
    on_webview(view, move |platform, reply| unsafe {
        // The Tauri platform handle points to a WKWebView subclass on its UI thread.
        let webview = &*platform.inner().cast::<WKWebView>();
        let store = webview.configuration().websiteDataStore().httpCookieStore();
        let delete_store = store.clone();
        store.getAllCookies(&RcBlock::new(
            move |cookies: NonNull<NSArray<NSHTTPCookie>>| {
                let cookies = cookies.as_ref().to_vec().into_iter().map(|cookie| {
                    let key = CookieKey {
                        domain: cookie.domain().to_string(),
                        name: cookie.name().to_string(),
                        path: cookie.path().to_string(),
                    };
                    (key, cookie)
                });
                if let Some(selection) = &selection {
                    let targets = cookies
                        .filter_map(|(key, cookie)| selection.contains(&key).then_some(cookie))
                        .collect();
                    DeleteBatch::run(targets, reply.clone(), |cookie, batch| {
                        delete_store.deleteCookie_completionHandler(
                            &cookie,
                            Some(&RcBlock::new(move || batch.complete(true))),
                        );
                    });
                } else {
                    let entries = cookies
                        .map(|(key, cookie)| CookieEntry {
                            key,
                            expires_at: cookie
                                .expiresDate()
                                .map(|date| date.timeIntervalSince1970() as i64),
                            secure: cookie.isSecure(),
                            http_only: cookie.isHTTPOnly(),
                        })
                        .collect();
                    let _ = reply.try_send(Ok(entries));
                }
            },
        ));
    })
    .await
}
