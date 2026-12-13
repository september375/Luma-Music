const menu = document.querySelector(".mobile"),
  nav = document.querySelector("nav"),
  dialog = document.querySelector("dialog");
function toggle(open) {
  nav.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}
document.addEventListener("click", (e) => {
  toggle(menu.contains(e.target) && !nav.classList.contains("open"));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") toggle(false);
});
for (const name of ["desktop", "android"]) {
  const frame = document.querySelector("." + name);
  function show() {
    const picture = dialog.querySelector("img");
    picture.src = frame.firstElementChild.src;
    picture.alt = frame.firstElementChild.alt;
    dialog.querySelector("strong").textContent =
      name === "desktop" ? "Desktop · Home" : "Android · Now Playing";
    dialog.showModal();
  }
  frame.onclick = show;
  document.querySelector('[data-screen="' + name + '"]').onclick = show;
}
dialog.querySelector("button").onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close();
};

// The hero offers a one-click download when the platform is known.
// The navigation always provides access to the complete platform list.
const platform = navigator.userAgentData?.platform || navigator.userAgent;
const target = /Android/i.test(platform) ? "arm64"
  : /Win(dows|32|64)/i.test(platform) ? "win"
  : /Linux/i.test(platform) && !/CrOS|aarch64|armv[78]/i.test(navigator.userAgent) ? "linux" : null;
if (target) {
  const button = document.getElementById(target);
  button.classList.add("hot");
  const quick = document.getElementById("quick");
  quick.href = button.href;
  quick.setAttribute("download", "");
  quick.querySelector("svg").replaceWith(button.querySelector("svg").cloneNode(true));
  quick.querySelector("span").textContent = {
    arm64: "Get Android 64-bit", win: "Get Windows x64", linux: "Get Linux x64"
  }[target];
  const other = document.createElement("a");
  other.className = "others";
  other.href = "#get";
  other.textContent = "All downloads";
  quick.parentElement.after(other);
}
const repo = "https://github.com/september375/Luma-Music";
const api = "https://api.github.com/repos/september375/Luma-Music";
const el = (id) => document.getElementById(id);
const list = el("threads"),
  notice = el("notice"),
  search = el("question-search");
let questions = [],
  noReplies = false,
  loaded = false;
function add(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
async function request(path) {
  const res = await fetch(api + path, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw Error();
  return res.json();
}
function render() {
  const q = search.value.trim();
  const url = new URL(repo + "/issues/new");
  url.searchParams.set("title", "[Support] " + q);
  url.searchParams.set(
    "body",
    "Device and operating system:\n\nLuma version:\n\nWhat would you like help with?\n\nPlease remove private information before posting.",
  );
  el("ask").href = url;
  if (!loaded) return;
  list.replaceChildren();
  const matches = questions.filter(
    (t) =>
      (!noReplies || !t.comments) &&
      (t.title + " " + (t.body || "")).toLowerCase().includes(q.toLowerCase()),
  );
  notice.textContent = matches.length
    ? ""
    : !questions.length
      ? "No community questions yet. Ask the first one."
      : "No matching questions. Try another search or filter.";
  for (const t of matches) {
    const row = add(list, "details", "");
    const header = add(row, "summary", t.title.replace(/^\[support\]\s*/i, ""));
    add(
      header,
      "small",
      t.comments === 1 ? "1 reply" : t.comments + " replies",
    );
    add(row, "small", "@" + (t.user?.login || "user") + " · " + t.state);
    add(row, "p", t.body || "");
    const replies = add(row, "div", "");
    const link = add(row, "a", "Reply on GitHub ↗");
    link.href = repo + "/issues/" + t.number + "#new_comment_field";
    row.addEventListener("toggle", async () => {
      if (!row.open || !t.comments || replies.childNodes.length) return;
      replies.textContent = "Loading replies…";
      try {
        const comments = await request(
          "/issues/" + t.number + "/comments?per_page=100",
        );
        replies.replaceChildren();
        for (const c of comments) {
          add(replies, "small", "@" + (c.user?.login || "user"));
          add(replies, "p", c.body || "");
        }
        if (t.comments > comments.length)
          add(replies, "small", "Open GitHub for all replies.");
      } catch {
        replies.textContent = "Open GitHub to read replies.";
      }
    });
  }
}
async function refresh() {
  if (el("refresh").disabled) return;
  el("refresh").disabled = true;
  notice.textContent = "Loading questions…";
  try {
    const result = await request("/issues?state=all&sort=updated&per_page=100");
    questions = result.filter(
      (t) =>
        !t.pull_request &&
        Number.isInteger(t.number) &&
        (/^\[support\]/i.test(t.title) ||
          t.labels?.some((l) => l.name === "question")),
    );
    loaded = true;
    render();
  } catch {
    notice.textContent =
      "Couldn’t refresh questions. Browse them on GitHub or try again.";
  } finally {
    el("refresh").disabled = false;
  }
}
for (const id of ["all", "unanswered"])
  el(id).onclick = () => {
    noReplies = id === "unanswered";
    for (const tab of ["all", "unanswered"])
      el(tab).setAttribute("aria-pressed", String(tab === id));
    render();
  };
search.oninput = render;
el("refresh").onclick = refresh;
render();
const observer = new IntersectionObserver(
  (entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      observer.disconnect();
      refresh();
    }
  },
  { rootMargin: "250px" },
);
observer.observe(el("support"));
