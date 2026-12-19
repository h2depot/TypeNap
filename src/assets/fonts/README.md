# TypeNap fonts

Nunito Sans is used for Latin text, with M PLUS 1p for Japanese. Both use the actual 800 (ExtraBold) font face; synthetic bold is disabled in App.css.

Downloaded from Google Fonts on 2026-09-30:
https://fonts.googleapis.com/css2?family=M+PLUS+1p:wght@800&family=Nunito+Sans:wght@800&display=swap

The font files are bundled locally, so runtime network access is not required. Each family is distributed under the accompanying SIL Open Font License.

Navigation and the shared emoji dialog use Google's Noto Color Emoji, bundled
through `@fontsource/noto-color-emoji`. The font uses SIL Open Font License 1.1;
see `NotoColorEmoji-OFL.txt`. Emoji selection stores Unicode text, not image URLs.

Import `@fontsource/noto-color-emoji/emoji-400.css` (the complete emoji face).
The default `400.css` split faces load successfully but paint blank glyphs in
Windows Chrome and WebView2 with the installed package. The workspace browser
test checks painted pixels and color, including ZWJ, skin tone and flag sequences,
because `document.fonts.check()` alone does not detect this failure.
