import {
  alert,
  alertColour,
  badge,
  button,
  buttonSize,
  card,
  cardHeader,
  spinner,
} from "../appealUi";

// When one element has two classes that set the same property, the one later in Tailwind's
// stylesheet wins, whatever order they were written in. So each helper must give an element
// at most one unconditional class per property.
const PROPERTIES: Record<string, RegExp> = {
  "margin-top": /^m[ty]?-/,
  "margin-bottom": /^m[by]?-/,
  "padding-x": /^p[xlr]?-/,
  "padding-y": /^p[ytb]?-/,
  background: /^bg-\[/,
  "border colour": /^border-\[(#|rgba)/,
  "border radius": /^rounded-/,
  "font size": /^text-\[(\d|calc)/,
  "text colour": /^text-(\[#|\[rgba|\[color:|white|inherit)/,
  height: /^h-/,
  width: /^w-/,
};

function clashes(classes: string) {
  const plain = classes.split(/\s+/).filter((name) => !name.includes(":"));
  return Object.entries(PROPERTIES)
    .map(([property, pattern]) => [
      property,
      plain.filter((name) => pattern.test(name)),
    ])
    .filter(([, names]) => names.length > 1);
}

test.each([
  ["alert", alert("info")],
  ["alert with its own spacing", alert("danger", "mt-6 mb-0")],
  ["card", card()],
  ["warning card", card({ border: "warning" })],
  ["danger card", card({ border: "danger" })],
  ["light card", card({ light: true })],
  ["card header", cardHeader()],
  ["warning card header", cardHeader("warning")],
  ["danger card header", cardHeader("danger")],
  ["button", button("primary")],
  ["small button", button("success", buttonSize.small)],
  ["large button", button("primary", buttonSize.largeWide)],
  ["outline button", button("outline-light")],
  ["badge", badge("warning")],
  ["small spinner", spinner("small")],
  ["large spinner", spinner("large")],
])("%s sets each property once", (_, classes) => {
  expect(clashes(classes)).toEqual([]);
});

test("an alert's spacing replaces its default bottom margin", () => {
  expect(alert("info").split(" ")).toContain("mb-4");
  expect(alert("info", "mt-4 mb-0").split(" ")).not.toContain("mb-4");
});

test("an alert takes its tone's colour", () => {
  expect(alert("success").split(" ")).toContain(alertColour.success);
  expect(alert("danger").split(" ")).not.toContain(alertColour.success);
});
