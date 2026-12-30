use super::{on_webview, CookieEntry, CookieKey, DeleteBatch, DeleteSelection};
use gtk::gio::Cancellable;
use tauri::Webview;
use webkit2gtk::{CookieManagerExt, WebViewExt, WebsiteDataManagerExt};
use wry::GtkCookieManagerExt;

pub(super) async fn read_or_delete(
    view: &Webview,
    selection: Option<DeleteSelection>,
) -> Result<Vec<CookieEntry>, String> {
    on_webview(view, move |platform, reply| {
        let Some(manager) = platform
            .inner()
            .website_data_manager()
            .and_then(|data| data.cookie_manager())
        else {
            let _ = reply.try_send(Err("Cookie store is unavailable".into()));
            return;
        };
        let delete_manager = manager.clone();
        manager.all_cookies(None::<&Cancellable>, move |result| {
            let cookies = match result {
                Ok(cookies) => cookies,
                Err(err) => {
                    let _ = reply.try_send(Err(err.to_string()));
                    return;
                }
            };
            let cookies = cookies.into_iter().map(|mut cookie| {
                let key = CookieKey {
                    domain: cookie
                        .domain()
                        .map(|value| value.to_string())
                        .unwrap_or_default(),
                    name: cookie
                        .name()
                        .map(|value| value.to_string())
                        .unwrap_or_default(),
                    path: cookie
                        .path()
                        .map(|value| value.to_string())
                        .unwrap_or_default(),
                };
                (key, cookie)
            });
            if let Some(selection) = selection {
                let targets = cookies
                    .filter_map(|(key, cookie)| selection.contains(&key).then_some(cookie))
                    .collect();
                DeleteBatch::run(targets, reply, |mut cookie, batch| {
                    delete_manager.delete_cookie(
                        &mut cookie,
                        None::<&Cancellable>,
                        move |result| {
                            batch.complete(result.is_ok());
                        },
                    );
                });
            } else {
                let entries = cookies
                    .map(|(key, mut cookie)| CookieEntry {
                        key,
                        expires_at: cookie.expires().map(|date| date.to_unix()),
                        secure: cookie.is_secure(),
                        http_only: cookie.is_http_only(),
                    })
                    .collect();
                let _ = reply.try_send(Ok(entries));
            }
        });
    })
    .await
}
