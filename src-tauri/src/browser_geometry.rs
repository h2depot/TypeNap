#[derive(Clone, Copy, serde::Deserialize)]
pub struct BrowserRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Clone, Copy, serde::Deserialize)]
pub struct BrowserPoint {
    x: f64,
    y: f64,
}

#[derive(Clone, Copy, serde::Deserialize)]
pub struct BrowserViewport {
    #[serde(flatten)]
    rect: BrowserRect,
    // Clockwise from top left, in parent CSS pixels.
    radii: [BrowserPoint; 4],
    // React paints the stationary frame; retain radii for input only.
    #[serde(default, rename = "reactFrame")]
    react_frame: bool,
}

#[derive(serde::Deserialize)]
pub struct BrowserOverlay {
    #[serde(flatten)]
    rect: BrowserRect,
    #[serde(default)]
    points: Vec<BrowserPoint>,
    #[serde(default)]
    round_radius: Option<BrowserPoint>,
}

#[cfg(any(target_os = "macos", test))]
impl BrowserRect {
    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.x + self.width && y >= self.y && y < self.y + self.height
    }
}

#[cfg(any(target_os = "macos", test))]
impl BrowserViewport {
    fn contains(&self, x: f64, y: f64) -> bool {
        if !self.rect.contains(x, y) { return false; }
        let dx = x - self.rect.x;
        let dy = y - self.rect.y;
        let w = self.rect.width;
        let h = self.rect.height;
        for (i, radius) in self.radii.iter().enumerate() {
            let rx = radius.x.min(w / 2.);
            let ry = radius.y.min(h / 2.);
            let left = i == 0 || i == 3;
            let top = i < 2;
            let cx = if left { rx } else { w - rx };
            let cy = if top { ry } else { h - ry };
            if rx > 0. && ry > 0.
                && (if left { dx < cx } else { dx > cx })
                && (if top { dy < cy } else { dy > cy })
            {
                return ((dx - cx) / rx).powi(2) + ((dy - cy) / ry).powi(2) <= 1.;
            }
        }
        true
    }
}

#[cfg(any(target_os = "macos", test))]
impl BrowserOverlay {
    fn contains(&self, x: f64, y: f64) -> bool {
        let rect = &self.rect;
        if !rect.contains(x, y) {
            return false;
        }
        if let Some(radius) = &self.round_radius {
            let rx = radius.x.min(rect.width / 2.);
            let ry = radius.y.min(rect.height / 2.);
            if rx == 0. || ry == 0. {
                return true;
            }
            let dx = x - rect.x;
            let dy = y - rect.y;
            let cx = dx.clamp(rx, rect.width - rx);
            let cy = dy.clamp(ry, rect.height - ry);
            return ((dx - cx) / rx).powi(2) + ((dy - cy) / ry).powi(2) <= 1.;
        }
        let Some(mut prev) = self.points.last() else {
            return true;
        };
        let mut inside = false;
        for next in &self.points {
            if (next.y > y) != (prev.y > y)
                && x < next.x + (y - next.y) * (prev.x - next.x) / (prev.y - next.y)
            {
                inside = !inside;
            }
            prev = next;
        }
        inside
    }
}
