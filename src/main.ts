import { startApp } from "./ui/app";

// A link to the screen you are already on still redraws it.
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest?.("a[href^='#/']");
  if (a && a.getAttribute("href") === (location.hash || "#/")) { e.preventDefault(); window.dispatchEvent(new HashChangeEvent("hashchange")); }
});
startApp();
