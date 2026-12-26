import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { nextRow, Picker } from "./picker";

test("one column steps row by row and wraps at both ends", () => {
  expect(nextRow("ArrowDown", 0, 3, 1)).toBe(1);
  expect(nextRow("ArrowDown", 2, 3, 1)).toBe(0);
  expect(nextRow("ArrowUp", 0, 3, 1)).toBe(2);
  expect(nextRow("End", 0, 3, 1)).toBe(2);
  expect(nextRow("Home", 2, 3, 1)).toBe(0);
  expect(nextRow("a", 1, 3, 1)).toBeUndefined();
});

test("a grid moves by line up and down, staying in its column when it wraps", () => {
  expect(nextRow("ArrowRight", 6, 7, 3)).toBe(0);
  expect(nextRow("ArrowDown", 1, 7, 3)).toBe(4);
  expect(nextRow("ArrowDown", 4, 7, 3)).toBe(1);
  expect(nextRow("ArrowUp", 0, 7, 3)).toBe(6);
  expect(nextRow("ArrowUp", 2, 7, 3)).toBe(5);
});

const trigger = (props: { value: string; options: { value: string; name: string }[]; placeholder?: string }) =>
  /<button [^>]*>([\s\S]*?)<\/button>/.exec(renderToStaticMarkup(createElement(Picker, { label: "City", onSelect: () => {}, ...props })))!;

test("the trigger names the chosen option, or asks for one when nothing is chosen", () => {
  const options = [{ value: "1", name: "Lisbon" }];
  expect(trigger({ value: "1", options, placeholder: "Choose a city" })[0]).toContain('aria-label="City: Lisbon"');
  const empty = trigger({ value: "", options, placeholder: "Choose a city" });
  expect(empty[0]).toContain('aria-label="City: Choose a city"');
  expect(empty[1]).not.toContain("Lisbon");
});

test("a searched list's trigger names a choice the current matches do not include", () => {
  const html = renderToStaticMarkup(createElement(Picker, {
    label: "City", value: "9", options: [{ value: "9", name: "Porto" }], placeholder: "Choose a city", onSelect: () => {},
    search: { label: "Find city", empty: "No cities", find: () => [] },
  }));
  expect(html).toContain('aria-label="City: Porto"');
  expect(html).toContain('aria-haspopup="dialog"');
});

test("the field is named by its label and choice, and stays shut while a save runs", () => {
  const html = renderToStaticMarkup(createElement(Picker, {
    value: "de", label: "App language", hint: "Hint", options: [{ value: "de", name: "Deutsch" }], disabled: true, onSelect: () => {},
  }));
  const button = /<button [^>]*>/.exec(html)![0];
  expect(button).toContain('aria-label="App language: Deutsch"');
  expect(button).toContain('aria-disabled="true"');
  expect(button).not.toMatch(/popovertarget/i);
  expect(html).toContain(`<label for="${/ id="([^"]+)"/.exec(button)![1]}"`);
  expect(html).toContain(`<p id="${/aria-describedby="([^"]+)"/.exec(button)![1]}"`);
});
