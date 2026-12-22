// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/** How long to wait for a page that loads its heading with its data. */
const HEADING_WAIT_MS = 8000;

const pageHeading = () => document.querySelector<HTMLElement>("#vs-main h1");

/** Moves focus to the page's main heading; false while the page has none yet. */
export function focusPageHeading(preventScroll = false): boolean {
  const heading = pageHeading();
  if (!heading) return false;
  heading.tabIndex = -1;
  heading.focus({ preventScroll });
  return true;
}

/**
 * What a full page load does by itself, for pages changed inside the app:
 * - the browser tab carries the page's main heading, the line above it, then the site name;
 * - after a move to another page, focus goes to that heading, so a screen
 *   reader reads it out and Tab continues from the new page;
 * - a field the browser refuses on submit is marked invalid until corrected.
 * Render once per portal, inside the router and next to the routes.
 */
export function PageAccess({ siteName }: { siteName: string }) {
  usePageTitle(siteName);
  useFocusOnNavigation();
  useInvalidMarks();
  return null;
}

function usePageTitle(siteName: string) {
  useEffect(() => {
    // Headings change with the page, its data and the language.
    const update = () => {
      const heading = pageHeading();
      // The line above some headings tells alike pages apart (an application's number).
      const above = heading?.closest(".vs-page-heading")?.querySelector(".vs-eyebrow");
      const title = [heading, above].map((e) => e?.textContent?.trim()).concat(siteName).filter(Boolean).join(" · ");
      if (document.title !== title) document.title = title;
    };
    update();
    const watch = new MutationObserver(update);
    watch.observe(document.getElementById("root") ?? document.body, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, [siteName]);
}

function useFocusOnNavigation() {
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  const last = useRef(pathname);

  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    // A redirect while the site first opens is not a move the person made.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;

    const back = navigation === "POP"; // Back and Forward keep their scroll position
    if (!back) window.scrollTo({ top: 0, behavior: "instant" });
    const before = document.activeElement;

    const focusHeading = () => {
      if (!pageHeading()) return false;
      // Never take focus from someone who has already moved on, or from a dialog.
      const now = document.activeElement;
      if (now && now !== document.body && now !== before) return true;
      return focusPageHeading(back);
    };
    if (focusHeading()) return;

    const watch = new MutationObserver(() => {
      if (focusHeading()) stop();
    });
    const timer = window.setTimeout(() => stop(), HEADING_WAIT_MS);
    const stop = () => {
      watch.disconnect();
      window.clearTimeout(timer);
    };
    watch.observe(document.getElementById("root") ?? document.body, { subtree: true, childList: true });
    return stop;
  }, [pathname, navigation]);
}

function useInvalidMarks() {
  useEffect(() => {
    const onInvalid = (e: Event) => {
      const field = e.target as HTMLElement;
      // Fields that manage their own mark are left alone.
      if (field.hasAttribute("aria-invalid")) return;
      field.setAttribute("aria-invalid", "true");
      field.dataset.nativeInvalid = "";
    };
    const onEdit = (e: Event) => {
      const field = e.target as HTMLInputElement;
      if (field.dataset?.nativeInvalid === undefined || !field.validity?.valid) return;
      field.removeAttribute("aria-invalid");
      delete field.dataset.nativeInvalid;
    };
    // "invalid" does not bubble, so listen on the way down.
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onEdit, true);
    document.addEventListener("change", onEdit, true);
    return () => {
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onEdit, true);
      document.removeEventListener("change", onEdit, true);
    };
  }, []);
}
