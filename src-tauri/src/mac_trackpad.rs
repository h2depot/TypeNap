// The content controller owns the handler; the handler never owns the controller.
use objc2::{
    define_class, msg_send,
    rc::Retained,
    runtime::{NSObject, ProtocolObject},
    DeclaredClass, MainThreadOnly,
};
use objc2_foundation::{ns_string, MainThreadMarker, NSObjectProtocol, NSString};
use objc2_web_kit::{
    WKScriptMessage, WKScriptMessageHandler, WKUserContentController, WKUserScript,
    WKUserScriptInjectionTime, WKWebView,
};
use tauri::{AppHandle, Webview};

struct State {
    app: AppHandle,
    label: String,
}
define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = State]
    struct NapTrackpad;
    unsafe impl NSObjectProtocol for NapTrackpad {}
    unsafe impl WKScriptMessageHandler for NapTrackpad {
        #[unsafe(method(userContentController:didReceiveScriptMessage:))]
        fn receive(&self, _controller: &WKUserContentController, message: &WKScriptMessage) {
            unsafe {
                if !message.frameInfo().isMainFrame() {
                    return;
                }
                let Ok(body) = message.body().downcast::<NSString>() else {
                    return;
                };
                let text = body.to_string();
                super::forward_trackpad(&self.ivars().app, &self.ivars().label, &text);
            }
        }
    }
);

pub async fn install(view: &Webview, app: AppHandle, label: String) -> Result<(), String> {
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    view.with_webview(move |platform| unsafe {
        let mtm = MainThreadMarker::new().expect("WebView callback on main thread");
        let webview = &*(platform.inner() as *const WKWebView);
        let controller = webview.configuration().userContentController();
        // Repeated installation replaces the handler. The script's document guard
        // prevents duplicate wheel listeners, including after navigation.
        controller.removeScriptMessageHandlerForName(ns_string!("napTrackpad"));
        let handler = mtm.alloc::<NapTrackpad>().set_ivars(State { app, label });
        let handler: Retained<NapTrackpad> = msg_send![super(handler), init];
        controller.addScriptMessageHandler_name(
            ProtocolObject::from_ref(&*handler),
            ns_string!("napTrackpad"),
        );
        let source = NSString::from_str(include_str!("trackpad.js"));
        let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(
            WKUserScript::alloc(mtm),
            &source,
            WKUserScriptInjectionTime::AtDocumentStart,
            true,
        );
        if !controller
            .userScripts()
            .iter()
            .any(|existing| existing.source().isEqualToString(&source))
        {
            controller.addUserScript(&script);
        }
        webview.setAllowsBackForwardNavigationGestures(false);
        webview.evaluateJavaScript_completionHandler(&source, None);
        let _ = tx.try_send(Ok::<(), String>(()));
    })
    .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or("Trackpad setup callback closed")?
}
