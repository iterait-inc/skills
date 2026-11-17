// Mimics the LinkedIn controls the script drives and reports what LinkedIn would receive.
const record = (data) => {
  const request = new XMLHttpRequest();
  request.open("POST", "/__record", false);
  request.send(JSON.stringify({ profile: location.pathname, ...data }));
};
const $ = (id) => document.getElementById(id);
const on = (id, handler) => $(id)?.addEventListener("click", handler);
const noteBox = () => $("invite").querySelector("textarea");

on("more", () => { $("menu").hidden = false; });
on("connect", () => { $("invite").hidden = false; });
on("add-note", () => {
  $("add-note").hidden = true;
  $("send-bare").hidden = true;
  noteBox().hidden = false;
  $("send-invite").hidden = false;
});
on("send-bare", () => { record({ type: "connect", note: null }); $("invite").hidden = true; });
on("send-invite", () => { record({ type: "connect", note: noteBox().value }); $("invite").hidden = true; });
on("send-stuck", () => record({ type: "connect", note: null }));
on("message", () => { $("overlay").hidden = false; });
on("close-overlay", () => { $("overlay").hidden = true; });
on("decoy", () => record({ type: "decoy" }));

const sendMessage = () => {
  record({ type: "message", text: $("box").innerText });
  if ("navigateAfterSend" in document.body.dataset) return location.assign("/feed/");
  $("box").textContent = "";
};
$("composer")?.addEventListener("submit", (event) => { event.preventDefault(); sendMessage(); });
$("box")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});
