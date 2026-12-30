use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{header::CONTENT_TYPE, Client};
use std::time::Duration;
use url::Url;

const MAX_ICON_BYTES: usize = 32 * 1024;

pub(super) enum Icon {
    Inline(String),
    Remote(Url),
}

impl Icon {
    pub(super) fn from_page(page: &Url, href: Option<&str>) -> Option<Self> {
        let href = href.unwrap_or("/favicon.ico");
        if let Some(data) = href.strip_prefix("data:") {
            let (media, encoded) = data.split_once(";base64,")?;
            if encoded.len() > MAX_ICON_BYTES.div_ceil(3) * 4 {
                return None;
            }
            let bytes = STANDARD.decode(encoded).ok()?;
            return data_url(media, &bytes).map(Self::Inline);
        }

        let mut url = page.join(href).ok()?;
        // History has no access to the page's cookies and never fetches an icon
        // from a different origin, including through an HTTP redirect.
        if url.origin() != page.origin() || !url.username().is_empty() || url.password().is_some() {
            return None;
        }
        url.set_fragment(None);
        (url.as_str().len() <= 4096).then_some(Self::Remote(url))
    }
}

pub(super) fn client() -> reqwest::Result<Client> {
    Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(5))
        .build()
}

pub(super) async fn download(client: &Client, url: Url) -> Option<String> {
    let mut response = client.get(url).send().await.ok()?;
    if !response.status().is_success()
        || response
            .content_length()
            .is_some_and(|length| length > MAX_ICON_BYTES as u64)
    {
        return None;
    }
    let media = response
        .headers()
        .get(CONTENT_TYPE)?
        .to_str()
        .ok()?
        .split(';')
        .next()?
        .trim()
        .to_ascii_lowercase();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if chunk.len() > MAX_ICON_BYTES - bytes.len() {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    data_url(&media, &bytes)
}

fn data_url(media: &str, bytes: &[u8]) -> Option<String> {
    if bytes.is_empty()
        || bytes.len() > MAX_ICON_BYTES
        || !matches!(
            media,
            "image/png"
                | "image/jpeg"
                | "image/gif"
                | "image/webp"
                | "image/avif"
                | "image/svg+xml"
                | "image/x-icon"
                | "image/vnd.microsoft.icon"
        )
    {
        return None;
    }
    Some(format!("data:{media};base64,{}", STANDARD.encode(bytes)))
}
