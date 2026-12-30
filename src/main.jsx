import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import '@fontsource/noto-color-emoji/emoji-400.css';

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Optional graph fonts must not block the first window paint.
document.getElementById("optional-fonts").media = "all";
