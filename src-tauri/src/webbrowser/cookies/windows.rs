use super::{on_webview, CookieEntry, CookieKey, DeleteSelection};
use tauri::Webview;
use webview2_com::{
    take_pwstr, GetCookiesCompletedHandler,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Cookie, ICoreWebView2CookieList, ICoreWebView2CookieManager, ICoreWebView2_2,
    },
};
use windows::core::{Interface, PCWSTR, PWSTR};

fn key(cookie: &ICoreWebView2Cookie) -> windows::core::Result<CookieKey> {
    unsafe {
        let mut name = PWSTR::null();
        cookie.Name(&mut name)?;
        let name = take_pwstr(name);
        let mut domain = PWSTR::null();
        cookie.Domain(&mut domain)?;
        let domain = take_pwstr(domain);
        let mut path = PWSTR::null();
        cookie.Path(&mut path)?;
        Ok(CookieKey {
            // The leading dot distinguishes a domain cookie from a host-only cookie.
            name,
            domain,
            path: take_pwstr(path),
        })
    }
}

fn entry(cookie: &ICoreWebView2Cookie) -> windows::core::Result<CookieEntry> {
    unsafe {
        let mut secure = false.into();
        let mut http_only = false.into();
        let mut session = false.into();
        let mut expires = 0.0;
        cookie.IsSecure(&mut secure)?;
        cookie.IsHttpOnly(&mut http_only)?;
        cookie.IsSession(&mut session)?;
        cookie.Expires(&mut expires)?;
        Ok(CookieEntry {
            key: key(cookie)?,
            expires_at: (!session.as_bool() && expires > 0.0).then_some(expires as i64),
            secure: secure.as_bool(),
            http_only: http_only.as_bool(),
        })
    }
}

async fn get_cookies<T: Send + 'static>(
    view: &Webview,
    handle: impl FnOnce(ICoreWebView2CookieManager, Vec<ICoreWebView2Cookie>) -> windows::core::Result<T>
        + Send
        + 'static,
) -> Result<T, String> {
    on_webview(view, move |platform, reply| {
        let start = || unsafe {
            let manager = platform
                .controller()
                .CoreWebView2()?
                .cast::<ICoreWebView2_2>()?
                .CookieManager()?;
            let callback_manager = manager.clone();
            let completion = reply.clone();
            manager.GetCookies(
                PCWSTR::null(),
                &GetCookiesCompletedHandler::create(Box::new(move |status, cookies| {
                    let result = status.and_then(|()| handle(callback_manager, collect(cookies)?));
                    let _ = completion.try_send(result.map_err(|err| err.to_string()));
                    Ok(())
                })),
            )
        };
        if let Err(err) = start() {
            let _ = reply.try_send(Err(err.to_string()));
        }
    })
    .await
}

fn collect(
    list: Option<ICoreWebView2CookieList>,
) -> windows::core::Result<Vec<ICoreWebView2Cookie>> {
    let Some(list) = list else {
        return Ok(Vec::new());
    };
    unsafe {
        let mut count = 0;
        list.Count(&mut count)?;
        (0..count)
            .map(|index| list.GetValueAtIndex(index))
            .collect()
    }
}

pub(super) async fn read_or_delete(
    view: &Webview,
    selection: Option<DeleteSelection>,
) -> Result<Vec<CookieEntry>, String> {
    get_cookies(view, move |manager, cookies| {
        let Some(selection) = selection else {
            return cookies.iter().map(entry).collect();
        };
        if matches!(selection, DeleteSelection::All) {
            unsafe { manager.DeleteAllCookies()? };
        } else {
            for cookie in cookies {
                if selection.contains(&key(&cookie)?) {
                    unsafe { manager.DeleteCookie(&cookie)? };
                }
            }
        }
        Ok(Vec::new())
    })
    .await
}
