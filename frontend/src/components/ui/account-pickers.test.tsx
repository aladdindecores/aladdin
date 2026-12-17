import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { BirthdayPicker } from "./birthday-picker";
import { NationalityPicker } from "./nationality-picker";

/**
 * Both pickers draw their list through FloatingMenu, which PORTALS it out of the picker's own box. A `mousedown` handler on the
 * document that asks "is the press inside my box?" therefore saw every press on a day, a month, a year or a country as "outside":
 * it closed the list before the click landed, so the choice was lost. Outside presses are FloatingMenu's job alone.
 */
function Birthday({ onValue }: { onValue: (v: string) => void }) {
  const [value, setValue] = useState("");
  return <BirthdayPicker value={value} onChange={(v) => { setValue(v); onValue(v); }} max="2026-12-17" today="2026-12-17" locale="ar" />;
}
function Nationality({ onValue }: { onValue: (v: string) => void }) {
  const [value, setValue] = useState("");
  return <NationalityPicker id="n" value={value} onChange={(v) => { setValue(v); onValue(v); }} locale="en" placeholder="Search" />;
}

describe("birthday picker", () => {
  it("a press on the month chooser, then on a month, keeps the calendar open and lands (nothing closes it from outside)", () => {
    render(<Birthday onValue={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /DD \/ MM \/ YYYY/ }));
    const dialog = screen.getByRole("dialog");
    // a press inside the portaled calendar is not an outside press
    fireEvent.mouseDown(dialog);
    expect(screen.queryByRole("dialog")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /ديسمبر|December/ }));
    fireEvent.mouseDown(screen.getByRole("listbox", { name: /الشهر|Month/ }));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    fireEvent.click(screen.getAllByRole("option")[0] as HTMLElement);
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });

  it("picking a day gives its ISO date and closes the calendar; a press outside also closes it", () => {
    const seen: string[] = [];
    render(<Birthday onValue={(v) => seen.push(v)} />);
    fireEvent.click(screen.getByRole("button", { name: /DD \/ MM \/ YYYY/ }));
    fireEvent.mouseDown(screen.getByRole("dialog"));
    fireEvent.click(screen.getByRole("button", { name: "10" }));
    expect(seen).toEqual(["2026-12-10"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /10 \/ 12 \/ 2026/ }));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the Arabic weekday header is one letter each (a full name does not fit seven columns)", () => {
    render(<Birthday onValue={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /DD \/ MM \/ YYYY/ }));
    const header = screen.getByRole("dialog").querySelector(".grid.grid-cols-7");
    const headers = Array.from(header?.querySelectorAll("span") ?? []);
    expect(headers).toHaveLength(7);
    for (const h of headers) expect(h.textContent?.length).toBeLessThanOrEqual(2);
  });
});

describe("nationality picker", () => {
  it("a press on a country in the list chooses it (the list is not closed by the press first)", () => {
    const seen: string[] = [];
    render(<Nationality onValue={(v) => seen.push(v)} />);
    const box = screen.getByRole("combobox");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "egy" } });
    const option = screen.getByRole("option", { name: /Egypt/ });
    fireEvent.mouseDown(option);
    expect(screen.queryByRole("listbox")).not.toBeNull();
    fireEvent.click(option.querySelector("button") as HTMLElement);
    expect(seen).toEqual(["EG"]);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("a press outside closes the list and drops what was typed", () => {
    render(<Nationality onValue={() => {}} />);
    const box = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "egy" } });
    expect(screen.queryByRole("listbox")).not.toBeNull();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box.value).toBe("");
  });
});
