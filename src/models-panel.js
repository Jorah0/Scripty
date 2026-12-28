/* The Models panel: Workbench's own page, shown inside this tool. The same file in every tool;
   the original is integrations/panel/models-panel.js in the Workbench repository, so change it there.
   Any element with data-models opens it: <button data-models="train">Models</button>. The value is a part of the page.
   The tool's own Content-Security-Policy needs: frame-src http://127.0.0.1:8790 */
(() => {
  "use strict";
  if (typeof location === "undefined") return;  // read by a check, not by a browser
  const HOME = "http://127.0.0.1:8790";
  const PORTS = [7777, 8741, 8742, 8765, 8780, 8787, 11480, 38765];  // Workbench lets only these show it; the same list is in its page.py
  const LOCAL = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
  const HERE = LOCAL && PORTS.includes(+location.port);
  const SHELL = !HERE && (LOCAL || !/^https?:$/.test(location.protocol) || !!window.chrome?.webview);  // a desktop window with its own kind of address
  let dialog, frame, note, out, ready, again;

  const make = (tag, style, props) => { const e = Object.assign(document.createElement(tag), props); Object.assign(e.style, style); return e; };

  function build() {
    dialog = make("dialog", {width: "min(76rem, 96vw)", height: "92vh", maxWidth: "none", maxHeight: "none", padding: "0", border: "1px solid #51635e", borderRadius: "8px",
      overflow: "hidden", background: "#e6ebe7", color: "#14221f", font: "1rem/1.5 'Segoe UI', sans-serif"});
    dialog.setAttribute("aria-label", "Models");
    const bar = make("div", {display: "flex", gap: "1rem", alignItems: "center", height: "3rem", padding: "0 1rem", background: "#14524a", color: "#fff"});
    out = make("a", {color: "#fff", marginLeft: "auto"}, {href: HOME, target: "_blank", rel: "noopener", textContent: "Open in the browser"});
    const close = make("button", {font: "inherit", color: "#14221f", background: "#f8faf8", border: "0", borderRadius: "3px", padding: ".3rem .9rem", cursor: "pointer"}, {type: "button", textContent: "Close"});
    close.onclick = () => dialog.close();
    bar.append(make("strong", {}, {textContent: "Models"}), out, close);
    note = make("p", {margin: "0", padding: "1.5rem", maxWidth: "65ch"});
    note.setAttribute("role", "status");
    frame = make("iframe", {border: "0", width: "100%", height: "calc(100% - 3rem)", display: "none"}, {title: "Workbench"});
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox");  // it can't take the tool's own page elsewhere
    dialog.append(bar, note, frame);
    dialog.onclose = () => { clearInterval(again); frame.src = "about:blank"; };
    document.body.append(dialog);
    addEventListener("message", e => {
      if (e.source !== frame.contentWindow || e.origin !== HOME) return;
      if (e.data === "workbench-close") return dialog.close();  // Escape, pressed inside the frame
      if (e.data !== "workbench-ready") return;
      ready = true;
      clearInterval(again);
      note.style.display = "none";
      frame.style.display = "block";
    });
  }

  window.openModels = (part = "train") => {
    if (!dialog) build();
    if (dialog.open) return;
    ready = false;
    frame.style.display = "none";
    note.style.display = "block";
    note.textContent = HERE ? "Looking for Workbench…"
      : SHELL ? "Workbench trains models on your own data and opens the other model tools. It opens in your browser: press “Open in the browser” above. If nothing is there, start Workbench in Denwright, or by itself with “server.py page” in its folder."
      : "Models are made on the PC this tool runs on. Open the tool there to use this.";
    out.href = `${HOME}/#${encodeURIComponent(part)}`;
    out.style.display = HERE || SHELL ? "" : "none";
    dialog.showModal();
    if (!HERE) return;
    const look = () => { frame.src = `${HOME}/?${Date.now()}#${encodeURIComponent(part)}`; };
    look();
    // It answers by itself once it is up. Asked again every 3 seconds, so starting it is enough.
    again = setInterval(() => {
      if (ready) return;
      note.textContent = "Workbench isn't running. It trains models on your own data and opens the other model tools. Start it in Denwright, or by itself with “server.py page” in its folder. This opens as soon as it runs.";
      look();
    }, 3000);
  };

  addEventListener("click", e => {
    const by = e.target.closest?.("[data-models]");
    if (!by) return;
    e.preventDefault();
    window.openModels(by.dataset.models || "train");
  });
})();
