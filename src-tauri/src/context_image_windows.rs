use crate::webbrowser::downloads::{report_download_error, StagedDownload};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{fs, path::Path};
use tauri::{AppHandle, Webview};
use url::Url;
use webview2_com::{
    take_pwstr, CallDevToolsProtocolMethodCompletedHandler,
    Microsoft::Web::WebView2::Win32::ICoreWebView2ContextMenuRequestedEventArgs,
};
use windows::core::{HSTRING, PWSTR};

pub(super) struct Image {
    source: String,
    frame: String,
}

impl Image {
    pub(super) unsafe fn from_menu(
        args: &ICoreWebView2ContextMenuRequestedEventArgs,
    ) -> windows::core::Result<Self> {
        let target = args.ContextMenuTarget()?;
        let mut source = PWSTR::null();
        target.SourceUri(&mut source)?;
        let source = take_pwstr(source);
        let mut frame = PWSTR::null();
        target.FrameUri(&mut frame)?;
        Ok(Self {
            source,
            frame: take_pwstr(frame),
        })
    }
}

async fn call(view: &Webview, method: &'static str, params: Value) -> Result<Value, String> {
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    view.with_webview(move |platform| {
        let callback_tx = tx.clone();
        let result = unsafe {
            platform.controller().CoreWebView2().and_then(|core| {
                core.CallDevToolsProtocolMethod(
                    &HSTRING::from(method),
                    &HSTRING::from(params.to_string()),
                    &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                        move |result, response| {
                            let response =
                                result.map_err(|error| error.to_string()).and_then(|()| {
                                    serde_json::from_str(&response)
                                        .map_err(|error| error.to_string())
                                });
                            let _ = callback_tx.try_send(response);
                            Ok(())
                        },
                    )),
                )
            })
        };
        if let Err(error) = result {
            let _ = tx.try_send(Err(error.to_string()));
        }
    })
    .map_err(|error| error.to_string())?;
    rx.recv()
        .await
        .ok_or_else(|| "Browser image request closed".to_string())?
}

fn without_fragment(url: &str) -> &str {
    url.split('#').next().unwrap_or_default()
}

fn image_frame<'a>(tree: &'a Value, image: &Image) -> Option<&'a Value> {
    let frame = &tree["frame"];
    if frame["url"].as_str().map(without_fragment) == Some(without_fragment(&image.frame)) {
        return Some(tree);
    }
    tree["childFrames"]
        .as_array()?
        .iter()
        .find_map(|child| image_frame(child, image))
}

async fn read_image(
    view: &Webview,
    image: &Image,
    source: &Url,
) -> Result<(String, Vec<u8>), String> {
    if source.scheme() == "data" {
        let (metadata, body) = source
            .as_str()
            .strip_prefix("data:")
            .map(without_fragment)
            .unwrap_or_default()
            .split_once(',')
            .ok_or("Invalid image data URL")?;
        let mime = metadata.split(';').next().unwrap_or_default();
        let bytes = urlencoding::decode_binary(body.as_bytes());
        return Ok((
            mime.into(),
            if metadata.ends_with(";base64") {
                decode_base64(&bytes)?
            } else {
                bytes.into_owned()
            },
        ));
    }

    // Use the bytes from WebView2's resource cache, including cross-origin images
    // already loaded by the browser with the page's credentials.
    let tree = call(view, "Page.getResourceTree", json!({})).await?;
    let frame =
        image_frame(&tree["frameTree"], image).ok_or("The image frame is no longer available")?;
    let frame_id = frame["frame"]["id"]
        .as_str()
        .ok_or("Browser did not return a frame ID")?;
    if source.scheme() == "blob" {
        return read_blob(view, frame_id, source).await;
    }
    if !matches!(source.scheme(), "http" | "https") {
        return Err("Unsupported image URL".into());
    }
    let uri = without_fragment(source.as_str());
    let mime = if uri == without_fragment(&image.frame) {
        frame["frame"]["mimeType"].as_str().unwrap_or_default()
    } else {
        frame["resources"]
            .as_array()
            .and_then(|items| {
                items.iter().find_map(|item| {
                    (item["url"].as_str().map(without_fragment) == Some(uri))
                        .then(|| item["mimeType"].as_str())
                        .flatten()
                })
            })
            .unwrap_or_default()
    };
    let cached = call(
        view,
        "Page.getResourceContent",
        json!({"frameId": frame_id, "url": uri}),
    )
    .await;
    if let Ok(result) = cached {
        if result["content"]
            .as_str()
            .is_some_and(|content| !content.is_empty())
        {
            return Ok((mime.into(), response_bytes(&result, "content")?));
        }
    }
    read_network_image(view, frame_id, uri).await
}

async fn read_network_image(
    view: &Webview,
    frame: &str,
    uri: &str,
) -> Result<(String, Vec<u8>), String> {
    let result = call(
        view,
        "Network.loadNetworkResource",
        json!({"frameId": frame, "url": uri,
        "options": {"disableCache": false, "includeCredentials": true}}),
    )
    .await?;
    let resource = &result["resource"];
    let stream = resource["stream"]
        .as_str()
        .ok_or("Browser could not load the image")?;
    let result = async {
        if resource["success"] != true
            || resource["httpStatusCode"]
                .as_f64()
                .is_some_and(|status| status >= 400.0)
        {
            return Err("Image request did not succeed".into());
        }
        let mime = resource["headers"]
            .as_object()
            .and_then(|headers| {
                headers
                    .iter()
                    .find(|(name, _)| name.eq_ignore_ascii_case("content-type"))
            })
            .and_then(|(_, mime)| mime.as_str())
            .unwrap_or_default();
        if !mime.is_empty()
            && !mime.to_ascii_lowercase().starts_with("image/")
            && !mime.starts_with("application/octet-stream")
        {
            return Err("The server did not return an image".into());
        }
        let mut bytes = Vec::new();
        loop {
            let chunk = call(view, "IO.read", json!({"handle": stream, "size": 65536})).await?;
            bytes.extend(response_bytes(&chunk, "data")?);
            if chunk["eof"] == true {
                return Ok((mime.into(), bytes));
            }
        }
    }
    .await;
    let _ = call(view, "IO.close", json!({"handle": stream})).await;
    result
}

fn response_bytes(result: &Value, field: &str) -> Result<Vec<u8>, String> {
    let content = result[field]
        .as_str()
        .ok_or("Browser did not return image content")?;
    if result["base64Encoded"] == true {
        decode_base64(content.as_bytes())
    } else {
        Ok(content.as_bytes().to_vec())
    }
}

async fn read_blob(view: &Webview, frame: &str, source: &Url) -> Result<(String, Vec<u8>), String> {
    let world = call(
        view,
        "Page.createIsolatedWorld",
        json!({"frameId": frame, "worldName": "TypeNapImageSave"}),
    )
    .await?;
    let context = world["executionContextId"]
        .as_i64()
        .ok_or("Browser did not return an image context")?;
    let url = serde_json::to_string(source.as_str()).map_err(|error| error.to_string())?;
    let expression = format!(
        r#"(async () => {{
        const response = await fetch({url});
        if (!response.ok) throw new Error('Image is unavailable');
        const blob = await response.blob();
        return new Promise((resolve, reject) => {{
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        }});
    }})()"#
    );
    let value = call(
        view,
        "Runtime.evaluate",
        json!({"contextId": context, "expression": expression,
        "awaitPromise": true, "returnByValue": true}),
    )
    .await?;
    let data = value["result"]["value"]
        .as_str()
        .ok_or("Browser could not read the image blob")?;
    let (header, content) = data
        .strip_prefix("data:")
        .and_then(|data| data.split_once(";base64,"))
        .ok_or("Browser returned invalid image data")?;
    Ok((header.into(), decode_base64(content.as_bytes())?))
}

fn decode_base64(bytes: &[u8]) -> Result<Vec<u8>, String> {
    // Data URLs can contain padding-free Base64 and ASCII whitespace.
    let bytes: Vec<_> = bytes
        .iter()
        .copied()
        .filter(|byte| !byte.is_ascii_whitespace())
        .collect();
    STANDARD
        .decode(&bytes)
        .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(&bytes))
        .map_err(|error| error.to_string())
}

fn image_name(source: &Url, mime: &str) -> String {
    let name = source
        .path_segments()
        .and_then(|mut segments| segments.next_back())
        .and_then(|segment| urlencoding::decode(segment).ok())
        .filter(|name| !name.is_empty());
    let name = name.as_deref().unwrap_or("image");
    let extension = match mime.split(';').next().unwrap_or_default() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/svg+xml" => "svg",
        "image/avif" => "avif",
        "image/bmp" => "bmp",
        "image/x-icon" | "image/vnd.microsoft.icon" => "ico",
        "image/tiff" => "tiff",
        _ => return name.into(),
    };
    let path = Path::new(name);
    if path
        .extension()
        .and_then(|part| part.to_str())
        .is_some_and(|ext| {
            ext.eq_ignore_ascii_case(extension)
                || (extension == "jpg" && ext.eq_ignore_ascii_case("jpeg"))
        })
    {
        name.into()
    } else {
        let stem = path
            .file_stem()
            .and_then(|part| part.to_str())
            .unwrap_or("image");
        format!("{stem}.{extension}")
    }
}

pub(super) async fn save(view: Webview, app: AppHandle, image: Image) {
    let result: Result<(), String> = async {
        let source = Url::parse(&image.source).map_err(|error| error.to_string())?;
        let (mime, bytes) = read_image(&view, &image, &source).await?;
        if bytes.is_empty() {
            return Err("Browser returned an empty image".into());
        }
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let name = image_name(&source, &mime);
            let download = StagedDownload::for_request(&app, Path::new(&name))
                .map_err(|error| error.to_string())?;
            fs::write(&download.path, bytes).map_err(|error| error.to_string())?;
            download.complete(&app);
            Ok(())
        })
        .await
        .map_err(|error| error.to_string())?
    }
    .await;
    if let Err(error) = result {
        report_download_error(&app, &error);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_clicked_frame_and_names_the_image_from_its_media_type() {
        let tree = json!({
            "frame": {"id": "main", "url": "https://example.com/"},
            "childFrames": [{"frame": {"id": "child", "url": "https://example.com/frame"}}]
        });
        let image = Image {
            source: "https://example.com/cover%20art?size=2".into(),
            frame: "https://example.com/frame#where".into(),
        };
        assert_eq!(image_frame(&tree, &image).unwrap()["frame"]["id"], "child");
        assert_eq!(
            image_name(&Url::parse(&image.source).unwrap(), "image/png"),
            "cover art.png"
        );
        let inline = Url::parse("data:image/webp;base64,YQ").unwrap();
        assert_eq!(image_name(&inline, "image/webp"), "image.webp");
        assert_eq!(decode_base64(b"YQ").unwrap(), b"a");
    }
}
