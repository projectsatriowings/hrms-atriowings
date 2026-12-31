"use client";

import { useEffect } from "react";

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/**
 * Global keyboard shortcuts and form-field enhancements across the whole app:
 * - Enter on a checkbox toggles it instead of submitting the form.
 * - Enter on an input/select moves focus to the next field in the form; on the last field it advances/submits.
 * - Ctrl/Cmd + Enter inside any form triggers form submission (requestSubmit).
 * - Ctrl/Cmd + K (or `/` when not typing) focuses the active search input.
 */
export function KeyboardManager() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;

      // Ctrl/Cmd + K or `/` -> focus search input
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !isEditable(target))) {
        const search = document.querySelector<HTMLInputElement>(
          'input[type="search"]:not(:disabled), input[placeholder*="Search" i]:not(:disabled)',
        );
        if (search) {
          e.preventDefault();
          search.focus();
          search.select();
          return;
        }
      }

      // Ctrl/Cmd + Enter inside a form submits/advances it
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && target instanceof HTMLElement) {
        const form = target.closest("form");
        if (form) {
          e.preventDefault();
          const nextBtn = form.querySelector<HTMLButtonElement>('button[data-wizard-next="true"]');
          if (nextBtn) nextBtn.click();
          else form.requestSubmit();
        }
        return;
      }

      // Plain Enter inside a form: toggle checkbox, or move to next field, or advance/submit on last field
      if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && target instanceof HTMLElement) {
        if (target instanceof HTMLInputElement && target.type === "checkbox") {
          e.preventDefault();
          target.click();
          return;
        }
        if (
          (target instanceof HTMLInputElement && !["submit", "button", "reset"].includes(target.type)) ||
          target instanceof HTMLSelectElement
        ) {
          const form = target.closest("form");
          if (!form) return;
          const fields = Array.from(
            form.querySelectorAll<HTMLElement>(
              'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)',
            ),
          ).filter((el) => el.getClientRects().length > 0);
          const idx = fields.indexOf(target);
          if (idx !== -1 && idx < fields.length - 1) {
            e.preventDefault();
            e.stopPropagation();
            fields[idx + 1]!.focus();
            return;
          }
          const nextBtn = form.querySelector<HTMLButtonElement>('button[data-wizard-next="true"]');
          if (nextBtn) {
            e.preventDefault();
            e.stopPropagation();
            nextBtn.click();
          }
        }
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return null;
}
