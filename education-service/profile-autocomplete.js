(() => {
  "use strict";
  const ENDPOINT = "https://gbd-education-search-review.louisraphael235.workers.dev/search";
  const fields = [
    { id: "memberUniversity", category: "university", label: "University / college" },
    { id: "memberSecondarySchool", category: "secondary", label: "Secondary school" },
    { id: "memberPrimarySchool", category: "primary", label: "Primary school" }
  ];

  const style = document.createElement("style");
  style.textContent = `
    .gbd-education-suggestions{position:relative;z-index:30;margin:5px 0 10px;border:1px solid #DADDE1;border-radius:9px;background:#fff;box-shadow:0 5px 18px #00000012;overflow:hidden}
    .gbd-education-suggestions[hidden]{display:none}
    .gbd-education-suggestions button{display:block;width:100%;min-height:48px;padding:10px 12px;border:0;border-bottom:1px solid #E4E6EB;background:#fff;color:#1C1E21;text-align:left;font:inherit;cursor:pointer}
    .gbd-education-suggestions button:last-child{border-bottom:0}
    .gbd-education-suggestions button:focus,.gbd-education-suggestions button:hover{background:#F0F2F5;outline:none}
    .gbd-education-suggestions small{display:block;color:#65676B;font-size:12px}
    .gbd-education-search-note{margin:4px 0 8px;color:#65676B;font-size:12px}
  `;
  document.head.append(style);

  function locationText(item) {
    return [item.city, item.region, item.country].filter(Boolean).join(", ");
  }

  function attach(field) {
    const input = document.getElementById(field.id);
    if (!input || input.dataset.educationAutocomplete === "1") return;
    input.dataset.educationAutocomplete = "1";
    input.setAttribute("autocomplete", "off");
    input.setAttribute("aria-autocomplete", "list");

    const list = document.createElement("div");
    list.className = "gbd-education-suggestions";
    list.id = field.id + "Suggestions";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", field.label + " suggestions");
    list.hidden = true;
    input.insertAdjacentElement("afterend", list);
    input.setAttribute("aria-controls", list.id);

    let timer = null;
    let controller = null;
    let sequence = 0;

    function close() {
      list.hidden = true;
      list.replaceChildren();
      input.removeAttribute("aria-activedescendant");
    }

    function showMessage(message) {
      const note = document.createElement("div");
      note.className = "gbd-education-search-note";
      note.textContent = message;
      list.replaceChildren(note);
      list.hidden = false;
    }

    function showResults(items) {
      list.replaceChildren();
      if (!items.length) {
        showMessage("No indexed matches yet. You can still enter the school name manually.");
        return;
      }
      items.forEach((item, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.id = list.id + "-" + index;
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", "false");
        button.textContent = item.name || "Unnamed institution";
        const location = locationText(item);
        if (location) {
          const small = document.createElement("small");
          small.textContent = location;
          button.append(small);
        }
        button.addEventListener("mousedown", event => event.preventDefault());
        button.addEventListener("click", () => {
          input.value = item.name || "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          close();
          input.focus();
        });
        list.append(button);
      });
      list.hidden = false;
    }

    async function search(value) {
      const current = ++sequence;
      if (controller) controller.abort();
      controller = new AbortController();
      try {
        const url = new URL(ENDPOINT);
        url.searchParams.set("q", value);
        url.searchParams.set("category", field.category);
        url.searchParams.set("limit", "10");
        const response = await fetch(url.toString(), {
          method: "GET",
          headers: { "Accept": "application/json" },
          signal: controller.signal
        });
        const data = await response.json();
        if (current !== sequence) return;
        if (!response.ok || !data.ok) {
          showMessage("Suggestions are temporarily unavailable. You can enter the name manually.");
          return;
        }
        showResults(Array.isArray(data.results) ? data.results : []);
      } catch (error) {
        if (error.name !== "AbortError" && current === sequence) {
          showMessage("Suggestions are temporarily unavailable. You can enter the name manually.");
        }
      }
    }

    input.addEventListener("input", () => {
      clearTimeout(timer);
      const value = input.value.trim();
      if (value.length < 2) {
        sequence++;
        if (controller) controller.abort();
        close();
        return;
      }
      showMessage("Searching indexed institutions…");
      timer = setTimeout(() => search(value), 250);
    });

    input.addEventListener("keydown", event => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowDown" && !list.hidden) {
        const first = list.querySelector("button");
        if (first) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    list.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        close();
        input.focus();
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const buttons = [...list.querySelectorAll("button")];
        const index = buttons.indexOf(document.activeElement);
        const next = event.key === "ArrowDown"
          ? Math.min(index + 1, buttons.length - 1)
          : Math.max(index - 1, 0);
        if (buttons[next]) {
          event.preventDefault();
          buttons[next].focus();
        }
      }
    });

    document.addEventListener("click", event => {
      if (!list.contains(event.target) && event.target !== input) close();
    });
  }

  function init() {
    fields.forEach(attach);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();