import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ErrorPage } from "./error-page";

const show = (error: unknown) =>
  renderToStaticMarkup(createElement(ErrorPage, { error, retry: () => undefined }));

describe("ErrorPage", () => {
  it("gives the code, and never the message, which can hold anything", () => {
    const html = show(Object.assign(new Error("balance 1234.56 for TD Visa"), { digest: "98765" }));
    expect(html).toContain("98765");
    expect(html).not.toContain("1234.56");
    expect(html).not.toContain("TD Visa");
  });

  it("copes with anything that can be thrown", () => {
    for (const thrown of [null, undefined, "text", 3, new Error("no code")])
      expect(show(thrown)).not.toContain("give this code");
  });
});
